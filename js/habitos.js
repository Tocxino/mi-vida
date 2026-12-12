import { api } from '../api.js';
import {
  AREAS, esc, toast, today, addDays, addMonths, weekStart, monthStart, monthEnd,
  minDate, maxDate, fechaLarga, fechaCorta, nombreMes, cap, fmt
} from '../utils.js';

const FREQ = { diario: 'Diarios', semanal: 'Semanales', mensual: 'Mensuales' };
const FREQ_LABEL = { diario: 'Diario', semanal: 'Semanal', mensual: 'Mensual' };
const PERIODO = { diario: 'día', semanal: 'semana', mensual: 'mes' };

const S = {
  habitos: [],
  reg: new Map(),        // 'yyyy-MM-dd|habito_id' -> valor
  first: new Map(),      // habito_id -> primera fecha con registro
  last: new Map(),       // habito_id -> última fecha con registro
  fecha: today(),
  tab: 'hoy',
  vista: 'semana',
  offset: 0,
  editing: null,
  loaded: false
};
let root;
const timers = {};

/* ---------- Datos ---------- */
const key = (f, id) => `${f}|${id}`;
const val = (f, id) => S.reg.get(key(f, id)) || 0;
const byOrden = (a, b) => a.orden - b.orden;

async function load() {
  const data = await api('habitos.data', { desde: addDays(today(), -400), hasta: today() });
  S.habitos = data.habitos.map(normHabito);
  S.reg = new Map();
  S.first = new Map();
  S.last = new Map();
  data.registros.forEach(r => {
    const l = S.last.get(r.habito_id);
    if (!l || r.fecha > l) S.last.set(r.habito_id, r.fecha);
    S.reg.set(key(r.fecha, r.habito_id), Number(r.valor) || 0);
    const f = S.first.get(r.habito_id);
    if (!f || r.fecha < f) S.first.set(r.habito_id, r.fecha);
  });
  S.loaded = true;
}

function normHabito(h) {
  return {
    ...h,
    meta: Number(h.meta) || 1,
    orden: Number(h.orden) || 0,
    unidad: h.unidad || 'veces',
    activo: h.activo === true || String(h.activo).toLowerCase() === 'true'
  };
}

/* ---------- Cálculos ---------- */
const pStart = (f, q) => (q === 'diario' ? f : q === 'semanal' ? weekStart(f) : monthStart(f));
const pEnd = (f, q) => (q === 'diario' ? f : q === 'semanal' ? addDays(weekStart(f), 6) : monthEnd(f));
const pPrev = (f, q) => (q === 'diario' ? addDays(f, -1) : q === 'semanal' ? addDays(weekStart(f), -7) : addMonths(f, -1));

function sumRange(id, a, b) {
  let s = 0;
  for (let d = a; d <= b; d = addDays(d, 1)) s += val(d, id);
  return s;
}

function progress(h, f) {
  const sum = sumRange(h.id, pStart(f, h.frecuencia), pEnd(f, h.frecuencia));
  return { sum, pct: Math.min(1, sum / h.meta), done: sum >= h.meta };
}

function inicio(h) {
  const c = String(h.creado || '').slice(0, 10) || today();
  const f = S.first.get(h.id);
  return f ? minDate(c, f) : c;
}

function racha(h) {
  const desde = inicio(h);
  let f = today();
  if (!progress(h, f).done) f = pPrev(f, h.frecuencia); // el periodo actual aún no rompe la racha
  let n = 0;
  for (let i = 0; i < 400; i++) {
    if (pEnd(f, h.frecuencia) < desde || !progress(h, f).done) break;
    n++;
    f = pPrev(f, h.frecuencia);
  }
  return n;
}

/** Cumplimiento promedio (0–1) de un hábito entre a y b. Los periodos en curso solo cuentan si ya se cumplieron. */
function tasa(h, a, b) {
  const hoy = today();
  let fin = minDate(b, hoy);
  // Un hábito archivado deja de contar después de su último registro
  if (!h.activo) fin = minDate(fin, S.last.get(h.id) || '0000-00-00');
  let f = pStart(maxDate(a, inicio(h)), h.frecuencia);
  if (h.frecuencia === 'mensual') f = pStart(a, 'mensual');
  const pcts = [];
  while (f <= fin) {
    const p = progress(h, f);
    const enCurso = pEnd(f, h.frecuencia) >= hoy;
    if (!(enCurso && !p.done) && pEnd(f, h.frecuencia) >= inicio(h)) pcts.push(p.pct);
    f = addDays(pEnd(f, h.frecuencia), 1);
  }
  if (h.activo && h.frecuencia === 'mensual' && !pcts.length && a <= hoy) return progress(h, minDate(fin, hoy)).pct;
  return pcts.length ? pcts.reduce((x, y) => x + y, 0) / pcts.length : null;
}

/* ---------- Guardado ---------- */
function setValue(id, v) {
  const f = S.fecha;
  v = Math.max(0, Number(v) || 0);
  if (v) S.reg.set(key(f, id), v); else S.reg.delete(key(f, id));
  if (v && (!S.first.get(id) || f < S.first.get(id))) S.first.set(id, f);
  if (v && (!S.last.get(id) || f > S.last.get(id))) S.last.set(id, f);
  draw();

  const k = key(f, id);
  clearTimeout(timers[k]);
  timers[k] = setTimeout(async () => {
    delete timers[k];
    try {
      await api('habitos.registrar', { fecha: f, habito_id: id, valor: val(f, id) });
    } catch (e) {
      toast('No se guardó: ' + e.message, 'error');
      await load();
      draw();
    }
  }, 500);
}

/* ---------- Render ---------- */
export async function render(container) {
  root = container;
  if (!S.loaded) await load();
  draw();
}

function draw() {
  const tabs = { hoy: 'Hoy', resumen: 'Resumen', gestionar: 'Gestionar' };
  root.innerHTML = `
    <div class="tabs">${Object.entries(tabs).map(([k, v]) =>
      `<button class="tab ${S.tab === k ? 'active' : ''}" data-tab="${k}">${v}</button>`).join('')}</div>
    <div id="hab-body"></div>`;
  root.querySelectorAll('[data-tab]').forEach(b => (b.onclick = () => { S.tab = b.dataset.tab; draw(); }));
  const body = root.querySelector('#hab-body');
  if (S.tab === 'hoy') drawHoy(body);
  else if (S.tab === 'resumen') drawResumen(body);
  else drawGestionar(body);
}

/* ----- Hoy ----- */
function drawHoy(el) {
  const activos = S.habitos.filter(h => h.activo).sort(byOrden);
  if (!activos.length) {
    el.innerHTML = `<div class="empty"><div class="big">🎯</div><p>Aún no tienes hábitos.</p>
      <button class="btn primary" id="go-add">Crear mi primer hábito</button></div>`;
    el.querySelector('#go-add').onclick = () => { S.tab = 'gestionar'; draw(); };
    return;
  }
  const esHoy = S.fecha === today();
  const diarios = activos.filter(h => h.frecuencia === 'diario');
  const hechos = diarios.filter(h => progress(h, S.fecha).done).length;

  el.innerHTML = `
    <div class="daynav">
      <button class="icon-btn" data-d="-1" aria-label="Día anterior">‹</button>
      <div class="daynav-label">
        <strong>${esHoy ? 'Hoy' : esc(cap(fechaLarga(S.fecha)))}</strong>
        <span class="muted">${esHoy ? esc(fechaLarga(S.fecha)) : '<button class="link" id="to-today">Volver a hoy</button>'}</span>
      </div>
      <button class="icon-btn" data-d="1" aria-label="Día siguiente" ${esHoy ? 'disabled' : ''}>›</button>
    </div>
    ${diarios.length ? `
      <div class="summary card">
        <div class="ring" style="--p:${hechos / diarios.length}"><span>${Math.round(hechos / diarios.length * 100)}%</span></div>
        <div><strong>${hechos} de ${diarios.length}</strong><div class="muted">hábitos diarios cumplidos</div></div>
      </div>` : ''}
    ${Object.keys(FREQ).map(q => {
      const list = activos.filter(h => h.frecuencia === q);
      return list.length ? `<h3 class="group">${FREQ[q]}</h3><div class="list">${list.map(card).join('')}</div>` : '';
    }).join('')}`;

  el.querySelectorAll('[data-d]').forEach(b => (b.onclick = () => {
    const n = addDays(S.fecha, Number(b.dataset.d));
    if (n <= today()) { S.fecha = n; draw(); }
  }));
  el.querySelector('#to-today')?.addEventListener('click', () => { S.fecha = today(); draw(); });
  el.querySelectorAll('[data-toggle]').forEach(b => (b.onclick = () =>
    setValue(b.dataset.toggle, val(S.fecha, b.dataset.toggle) > 0 ? 0 : 1)));
  el.querySelectorAll('[data-step]').forEach(b => (b.onclick = () =>
    setValue(b.dataset.id, val(S.fecha, b.dataset.id) + Number(b.dataset.step))));
  el.querySelectorAll('[data-num]').forEach(i => (i.onchange = () => setValue(i.dataset.num, i.value)));
}

function card(h) {
  const p = progress(h, S.fecha);
  const v = val(S.fecha, h.id);
  const r = racha(h);
  const periodo = { diario: '', semanal: ' esta semana', mensual: ' este mes' }[h.frecuencia];
  let ctrl;
  if (h.unidad === 'veces' && !(h.frecuencia === 'diario' && h.meta > 1)) {
    ctrl = `<button class="check ${v > 0 ? 'on' : ''}" data-toggle="${h.id}" aria-label="Marcar ${esc(h.nombre)}">✓</button>`;
  } else if (h.unidad === 'veces') {
    ctrl = `<div class="stepper"><button data-step="-1" data-id="${h.id}" ${v ? '' : 'disabled'}>−</button>
      <span>${v}</span><button data-step="1" data-id="${h.id}">+</button></div>`;
  } else {
    ctrl = `<input class="num" type="number" min="0" step="any" inputmode="decimal"
      value="${v || ''}" placeholder="0" data-num="${h.id}" aria-label="${esc(h.unidad)}">`;
  }
  return `
    <div class="habit ${p.done ? 'done' : ''}" style="--c:${AREAS[h.area] || '#888'}">
      <div class="habit-main">
        <div class="habit-name">${esc(h.nombre)}</div>
        <div class="habit-meta">
          <span class="tag">${esc(h.area)}</span>
          <span>${fmt(p.sum)}/${fmt(h.meta)} ${esc(h.unidad)}${periodo}</span>
          ${r ? `<span class="streak">🔥 ${r} ${PERIODO[h.frecuencia]}${r > 1 ? (h.frecuencia === 'mensual' ? 'es' : 's') : ''}</span>` : ''}
        </div>
        <div class="bar"><span style="width:${p.pct * 100}%"></span></div>
      </div>
      ${ctrl}
    </div>`;
}

/* ----- Resumen ----- */
function rango() {
  const hoy = today();
  if (S.vista === 'semana') {
    const a = addDays(weekStart(hoy), S.offset * 7);
    return { a, b: addDays(a, 6), label: `${fechaCorta(a)} – ${fechaCorta(addDays(a, 6))}` };
  }
  const a = monthStart(addMonths(hoy, S.offset));
  return { a, b: monthEnd(a), label: cap(nombreMes(a)) };
}

function drawResumen(el) {
  const { a, b, label } = rango();
  const lista = S.habitos.filter(h => h.activo || S.first.has(h.id)).sort(byOrden);
  const filas = lista.map(h => ({ h, t: tasa(h, a, b) })).filter(f => f.h.activo || f.t !== null);

  const areas = Object.keys(AREAS).map(area => {
    const ts = filas.filter(f => f.h.area === area && f.t !== null).map(f => f.t);
    return { area, t: ts.length ? ts.reduce((x, y) => x + y, 0) / ts.length : null };
  });

  el.innerHTML = `
    <div class="toolbar">
      <div class="seg">
        <button class="${S.vista === 'semana' ? 'active' : ''}" data-v="semana">Semana</button>
        <button class="${S.vista === 'mes' ? 'active' : ''}" data-v="mes">Mes</button>
      </div>
      <div class="period">
        <button class="icon-btn" data-o="-1">‹</button>
        <span>${esc(label)}</span>
        <button class="icon-btn" data-o="1" ${S.offset >= 0 ? 'disabled' : ''}>›</button>
      </div>
    </div>

    <div class="card">
      <h3 class="card-title">Por área de vida</h3>
      <div class="areas">${areas.map(x => `
        <div class="area-row" style="--c:${AREAS[x.area]}">
          <span class="area-name">${x.area}</span>
          <div class="bar"><span style="width:${(x.t ?? 0) * 100}%"></span></div>
          <span class="area-val">${x.t === null ? '—' : Math.round(x.t * 100) + '%'}</span>
        </div>`).join('')}
      </div>
      <p class="hint">Esto alimentará la telaraña junto con Metas, Social, Dinero y Diario.</p>
    </div>

    <div class="card">
      <h3 class="card-title">Por hábito</h3>
      ${filas.length ? filas.map(({ h, t }) => `
        <div class="res-row" style="--c:${AREAS[h.area] || '#888'}">
          <div class="res-head">
            <span>${esc(h.nombre)} <span class="muted">· ${FREQ_LABEL[h.frecuencia]}</span></span>
            <strong>${t === null ? '—' : Math.round(t * 100) + '%'}</strong>
          </div>
          ${S.vista === 'mes' && h.frecuencia === 'diario' ? dots(h, a, b) : `<div class="bar"><span style="width:${(t ?? 0) * 100}%"></span></div>`}
        </div>`).join('') : '<p class="muted">Sin datos en este periodo.</p>'}
    </div>`;

  el.querySelectorAll('[data-v]').forEach(btn => (btn.onclick = () => { S.vista = btn.dataset.v; S.offset = 0; draw(); }));
  el.querySelectorAll('[data-o]').forEach(btn => (btn.onclick = () => {
    S.offset = Math.min(0, S.offset + Number(btn.dataset.o)); draw();
  }));
}

function dots(h, a, b) {
  const hoy = today();
  const out = [];
  for (let d = a; d <= b; d = addDays(d, 1)) {
    const v = val(d, h.id);
    const cls = d > hoy ? 'future' : v >= h.meta ? 'full' : v > 0 ? 'part' : '';
    out.push(`<span class="dot ${cls}" title="${fechaCorta(d)}: ${fmt(v)} ${esc(h.unidad)}"></span>`);
  }
  return `<div class="dots">${out.join('')}</div>`;
}

/* ----- Gestionar ----- */
function drawGestionar(el) {
  const e = S.editing ? S.habitos.find(h => h.id === S.editing) : null;
  const activos = S.habitos.filter(h => h.activo).sort(byOrden);
  const archivados = S.habitos.filter(h => !h.activo).sort(byOrden);

  el.innerHTML = `
    <form class="card form" id="hab-form">
      <h3 class="card-title">${e ? 'Editar hábito' : 'Nuevo hábito'}</h3>
      <label>Nombre
        <input name="nombre" required maxlength="80" value="${esc(e?.nombre || '')}" placeholder="Ej. Leer, Gimnasio, Meditar">
      </label>
      <div class="row">
        <label>Área
          <select name="area">${Object.keys(AREAS).map(a =>
            `<option ${e?.area === a ? 'selected' : ''}>${a}</option>`).join('')}</select>
        </label>
        <label>Frecuencia
          <select name="frecuencia">${Object.entries(FREQ_LABEL).map(([k, v]) =>
            `<option value="${k}" ${e?.frecuencia === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
        </label>
      </div>
      <div class="row">
        <label>Meta por periodo
          <input name="meta" type="number" min="0.01" step="any" required value="${e?.meta ?? 1}">
        </label>
        <label>Unidad
          <input name="unidad" maxlength="20" value="${esc(e?.unidad || 'veces')}" placeholder="veces, minutos, páginas…">
        </label>
      </div>
      <p class="hint">Ejemplos: <b>Gimnasio</b> · Físico · Semanal · 4 veces &nbsp;|&nbsp; <b>Leer</b> · Mente · Diario · 20 páginas &nbsp;|&nbsp; <b>Agua</b> · Físico · Diario · 8 veces</p>
      <div class="form-actions">
        ${e ? '<button type="button" class="btn ghost" id="cancel">Cancelar</button>' : ''}
        <button class="btn primary" type="submit">${e ? 'Guardar cambios' : 'Agregar hábito'}</button>
      </div>
    </form>

    <h3 class="group">Activos (${activos.length})</h3>
    <div class="list">${activos.map(rowGestion).join('') || '<p class="muted">Ninguno todavía.</p>'}</div>
    ${archivados.length ? `<h3 class="group">Archivados</h3><div class="list">${archivados.map(rowGestion).join('')}</div>` : ''}`;

  const form = el.querySelector('#hab-form');
  form.onsubmit = async ev => {
    ev.preventDefault();
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    const data = Object.fromEntries(new FormData(form));
    if (e) data.id = e.id;
    try {
      const saved = normHabito(await api('habitos.save', data));
      const i = S.habitos.findIndex(h => h.id === saved.id);
      if (i >= 0) S.habitos[i] = saved; else S.habitos.push(saved);
      toast(e ? 'Hábito actualizado' : 'Hábito agregado', 'ok');
      S.editing = null;
      draw();
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  };
  el.querySelector('#cancel')?.addEventListener('click', () => { S.editing = null; draw(); });
  el.querySelectorAll('[data-edit]').forEach(b => (b.onclick = () => {
    S.editing = b.dataset.edit; draw(); window.scrollTo({ top: 0, behavior: 'smooth' });
  }));
  el.querySelectorAll('[data-arch]').forEach(b => (b.onclick = async () => {
    const h = S.habitos.find(x => x.id === b.dataset.arch);
    b.disabled = true;
    try {
      const saved = normHabito(await api('habitos.archivar', { id: h.id, activo: !h.activo }));
      Object.assign(h, saved);
      toast(h.activo ? 'Hábito reactivado' : 'Hábito archivado', 'ok');
      draw();
    } catch (err) {
      toast(err.message, 'error');
      b.disabled = false;
    }
  }));
}

function rowGestion(h) {
  return `
    <div class="habit compact ${h.activo ? '' : 'archived'}" style="--c:${AREAS[h.area] || '#888'}">
      <div class="habit-main">
        <div class="habit-name">${esc(h.nombre)}</div>
        <div class="habit-meta"><span class="tag">${esc(h.area)}</span>
          <span>${fmt(h.meta)} ${esc(h.unidad)} / ${PERIODO[h.frecuencia]}</span></div>
      </div>
      <div class="row-actions">
        ${h.activo ? `<button class="btn small ghost" data-edit="${h.id}">Editar</button>` : ''}
        <button class="btn small ghost" data-arch="${h.id}">${h.activo ? 'Archivar' : 'Reactivar'}</button>
      </div>
    </div>`;
}

