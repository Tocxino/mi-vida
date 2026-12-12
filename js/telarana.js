import { api } from '../api.js';
import { guardar, borrar } from '../lib/tabla.js';
import { preparar, telarana, rangoPeriodo, AREAS } from '../lib/metricas.js';
import { radarSVG } from '../lib/radar.js';
import {
  AREAS as COLORES, esc, toast, today, addMonths, monthStart, monthEnd, fechaCorta, fechaLarga, nombreMes, cap, parse
} from '../utils.js';

const S = { raw: null, ctx: null, tab: 'telarana', vista: 'mes', offset: 0, comparar: true, metaEdit: null };
let root;

export async function render(container) {
  root = container;
  S.raw = await api('todo.data');   // siempre fresco: lee lo que capturaste en los demás módulos
  S.ctx = preparar(S.raw);
  draw();
}

function recalcular() { S.ctx = preparar(S.raw); draw(); }

function draw() {
  const tabs = { telarana: 'Telaraña', metas: 'Metas', social: 'Social', espiritual: 'Espiritual' };
  root.innerHTML = `
    <div class="tabs scroll">${Object.entries(tabs).map(([k, v]) =>
      `<button class="tab ${S.tab === k ? 'active' : ''}" data-tab="${k}">${v}</button>`).join('')}</div>
    <div id="t-body"></div>`;
  root.querySelectorAll('[data-tab]').forEach(b => (b.onclick = () => { S.tab = b.dataset.tab; draw(); }));
  const body = root.querySelector('#t-body');
  ({ telarana: drawTelarana, metas: drawMetas, social: drawSocial, espiritual: drawEspiritual })[S.tab](body);
}

/* ----- Telaraña ----- */
function etiqueta(tipo, a, b) {
  return tipo === 'semana' ? `${fechaCorta(a)} – ${fechaCorta(b)}` : cap(nombreMes(a));
}

function drawTelarana(el) {
  const { a, b } = rangoPeriodo(S.vista, S.offset);
  const prev = rangoPeriodo(S.vista, S.offset - 1);
  const act = telarana(S.ctx, a, b);
  const ant = telarana(S.ctx, prev.a, prev.b);
  const vals = AREAS.map(x => act[x].score);
  const valsAnt = AREAS.map(x => ant[x].score);
  const validos = vals.filter(v => v !== null);
  const promedio = validos.length ? validos.reduce((s, v) => s + v, 0) / validos.length : null;

  // Evolución de los últimos 6 meses
  const meses = [];
  for (let i = 5; i >= 0; i--) {
    const m = monthStart(addMonths(today(), -i));
    meses.push({ m, t: telarana(S.ctx, m, monthEnd(m)) });
  }
  const celda = v => v === null ? '<td class="muted">—</td>'
    : `<td><span class="heat" style="--h:${v / 10}">${v.toFixed(1)}</span></td>`;

  el.innerHTML = `
    <div class="toolbar">
      <div class="seg">
        <button class="${S.vista === 'semana' ? 'active' : ''}" data-v="semana">Semana</button>
        <button class="${S.vista === 'mes' ? 'active' : ''}" data-v="mes">Mes</button>
      </div>
      <div class="period">
        <button class="icon-btn" data-o="-1">‹</button>
        <span>${esc(etiqueta(S.vista, a, b))}</span>
        <button class="icon-btn" data-o="1" ${S.offset >= 0 ? 'disabled' : ''}>›</button>
      </div>
      <label class="check-label small-check"><input type="checkbox" id="t-comp" ${S.comparar ? 'checked' : ''}> Comparar con ${S.vista === 'semana' ? 'semana' : 'mes'} anterior</label>
    </div>

    <div class="card radar-card">
      <div class="radar-wrap">
        ${radarSVG(AREAS, [
          { values: vals, color: '#7c9cff', nombre: 'Actual' },
          ...(S.comparar ? [{ values: valsAnt, color: '#8a90a2', nombre: 'Anterior' }] : [])
        ], { colores: COLORES })}
      </div>
      <div class="radar-side">
        <div class="big-score"><strong>${promedio === null ? '—' : promedio.toFixed(1)}</strong><span>promedio general</span></div>
        ${S.comparar ? `<div class="mood-legend"><span><i style="background:#7c9cff"></i>${esc(etiqueta(S.vista, a, b))}</span><span><i style="background:#8a90a2"></i>${esc(etiqueta(S.vista, prev.a, prev.b))}</span></div>` : ''}
        <div class="area-deltas">${AREAS.map((x, i) => {
          const d = vals[i] !== null && valsAnt[i] !== null ? vals[i] - valsAnt[i] : null;
          return `<div style="--c:${COLORES[x]}"><span class="dot-c"></span>${x}
            <b>${vals[i] === null ? '—' : vals[i].toFixed(1)}</b>
            ${d === null ? '' : `<small class="${d > 0.05 ? 'pos' : d < -0.05 ? 'neg' : 'muted'}">${d > 0 ? '▲' : d < 0 ? '▼' : '='} ${Math.abs(d).toFixed(1)}</small>`}</div>`;
        }).join('')}</div>
      </div>
    </div>

    <div class="area-cards">${AREAS.map(x => `
      <div class="card area-card" style="--c:${COLORES[x]}">
        <div class="area-card-head"><b>${x}</b><strong>${act[x].score === null ? '—' : act[x].score.toFixed(1)}</strong></div>
        <div class="bar"><span style="width:${(act[x].score ?? 0) * 10}%"></span></div>
        ${act[x].partes.map(p => `<div class="score-line small"><span>${esc(p.txt)}</span><b>${esc(p.v)}</b></div>`).join('')}
        ${act[x].nota ? `<p class="hint">${act[x].nota}</p>` : ''}
      </div>`).join('')}
    </div>

    <div class="card">
      <h3 class="card-title">Evolución (últimos 6 meses)</h3>
      <div class="table-wrap"><table class="tbl heat-tbl">
        <thead><tr><th>Área</th>${meses.map(x => `<th>${esc(cap(nombreMes(x.m)).split(' ')[0].slice(0, 3))}</th>`).join('')}</tr></thead>
        <tbody>${AREAS.map(x => `<tr><td style="color:${COLORES[x]}">${x}</td>${meses.map(m => celda(m.t[x].score)).join('')}</tr>`).join('')}</tbody>
      </table></div>
    </div>`;

  el.querySelectorAll('[data-v]').forEach(b => (b.onclick = () => { S.vista = b.dataset.v; S.offset = 0; draw(); }));
  el.querySelectorAll('[data-o]').forEach(b => (b.onclick = () => { S.offset = Math.min(0, S.offset + Number(b.dataset.o)); draw(); }));
  el.querySelector('#t-comp').onchange = e => { S.comparar = e.target.checked; draw(); };
}

/* ----- Metas ----- */
function venceTxt(m) {
  const d = Math.round((parse(m.fecha_limite) - parse(today())) / 86400000);
  if (d < 0) return `<span class="due late">venció hace ${-d} día(s)</span>`;
  if (d === 0) return '<span class="due late">vence hoy</span>';
  if (d <= 7) return `<span class="due soon">vence en ${d} día(s)</span>`;
  return `<span class="due">vence ${fechaCorta(m.fecha_limite)}</span>`;
}

function drawMetas(el) {
  const metas = S.ctx.metas;
  const e = S.metaEdit ? metas.find(m => m.id === S.metaEdit) : null;
  const enCurso = metas.filter(m => m.estado === 'en curso').sort((a, b) => a.fecha_limite.localeCompare(b.fecha_limite));
  const cumplidas = metas.filter(m => m.estado === 'cumplida').sort((a, b) => b.fecha_cumplida.localeCompare(a.fecha_cumplida));
  const canceladas = metas.filter(m => m.estado === 'cancelada');

  el.innerHTML = `
    <form class="card form" id="m-form">
      <h3 class="card-title">${e ? 'Editar meta' : 'Nueva meta'}</h3>
      <label>Meta<input name="titulo" required maxlength="120" value="${esc(e?.titulo || '')}" placeholder="Ej. Terminar curso de Python, Leer 'Hábitos atómicos'"></label>
      <div class="row">
        <label>Tipo<select name="tipo">${['Curso', 'Libro', 'Proyecto', 'Otro'].map(t => `<option ${e?.tipo === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>Área<select name="area">${AREAS.map(a => `<option ${(e?.area || 'Mente') === a ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
        <label>Fecha límite<input name="fecha_limite" type="date" required value="${e?.fecha_limite || ''}"></label>
      </div>
      <p class="hint">Las metas de <b>Mente</b> cuentan para la telaraña: cumplida a tiempo = 100%, tarde = 50%, vencida sin cumplir = 0%.</p>
      <div class="form-actions">
        ${e ? '<button type="button" class="btn ghost" id="m-cancel">Cancelar</button>' : ''}
        <button class="btn primary" type="submit">${e ? 'Guardar' : 'Agregar meta'}</button>
      </div>
    </form>

    <h3 class="group">En curso (${enCurso.length})</h3>
    <div class="list">${enCurso.map(m => metaRow(m)).join('') || '<p class="muted">Sin metas en curso.</p>'}</div>
    ${cumplidas.length ? `<h3 class="group">Cumplidas (${cumplidas.length})</h3><div class="list">${cumplidas.map(m => metaRow(m)).join('')}</div>` : ''}
    ${canceladas.length ? `<h3 class="group">Canceladas</h3><div class="list">${canceladas.map(m => metaRow(m)).join('')}</div>` : ''}`;

  const form = el.querySelector('#m-form');
  form.onsubmit = async ev => {
    ev.preventDefault();
    const datos = { ...Object.fromEntries(new FormData(form)), estado: e?.estado || 'en curso', fecha_cumplida: e?.fecha_cumplida || '' };
    await guardarMeta(e?.id, datos);
    S.metaEdit = null;
  };
  el.querySelector('#m-cancel')?.addEventListener('click', () => { S.metaEdit = null; draw(); });
  el.querySelectorAll('[data-medit]').forEach(b => (b.onclick = () => { S.metaEdit = b.dataset.medit; draw(); window.scrollTo({ top: 0, behavior: 'smooth' }); }));
  el.querySelectorAll('[data-mest]').forEach(b => (b.onclick = async () => {
    const [id, estado] = b.dataset.mest.split('|');
    const m = metas.find(x => x.id === id);
    await guardarMeta(id, { titulo: m.titulo, tipo: m.tipo, area: m.area, fecha_limite: m.fecha_limite, estado, fecha_cumplida: estado === 'cumplida' ? today() : '' });
  }));
  el.querySelectorAll('[data-mdel]').forEach(b => (b.onclick = async () => {
    if (!confirm('¿Borrar esta meta? No se puede deshacer.')) return;
    try { await borrar('Metas', b.dataset.mdel); S.raw.metas = S.raw.metas.filter(x => x.id !== b.dataset.mdel); recalcular(); }
    catch (err) { toast(err.message, 'error'); }
  }));
}

async function guardarMeta(id, datos) {
  try {
    const saved = await guardar('Metas', id, datos);
    const i = S.raw.metas.findIndex(x => x.id === saved.id);
    if (i >= 0) S.raw.metas[i] = saved; else S.raw.metas.push(saved);
    toast(datos.estado === 'cumplida' && !id ? 'Meta guardada' : 'Guardado', 'ok');
    recalcular();
  } catch (err) { toast(err.message, 'error'); }
}

function metaRow(m) {
  const color = COLORES[m.area];
  return `
    <div class="task" style="--s:${color}">
      ${m.estado === 'en curso' ? `<button class="check round" data-mest="${m.id}|cumplida" title="Marcar cumplida">✓</button>` : `<span class="meta-ico">${m.estado === 'cumplida' ? '✅' : '✕'}</span>`}
      <div class="task-main">
        <div class="task-title">${esc(m.titulo)}</div>
        <div class="habit-meta">
          <span class="tag" style="--c:${color}">${m.area}</span><span>${m.tipo}</span>
          ${m.estado === 'en curso' ? venceTxt(m) : m.estado === 'cumplida'
            ? `<span class="${m.fecha_cumplida <= m.fecha_limite ? 'due ok' : 'due late'}">${m.fecha_cumplida <= m.fecha_limite ? 'a tiempo' : 'tarde'} · ${fechaCorta(m.fecha_cumplida)}</span>` : ''}
        </div>
      </div>
      ${m.estado === 'en curso'
        ? `<button class="icon-btn small" data-medit="${m.id}" title="Editar">✎</button><button class="icon-btn small" data-mest="${m.id}|cancelada" title="Cancelar">⊘</button>`
        : `<button class="btn small ghost" data-mest="${m.id}|en curso">Reabrir</button>`}
      <button class="icon-btn small" data-mdel="${m.id}" title="Borrar">✕</button>
    </div>`;
}

/* ----- Registros rápidos (Social / Espiritual) ----- */
function semanaActual(list) {
  const { a, b } = rangoPeriodo('semana', 0);
  return list.filter(x => x.fecha >= a && x.fecha <= b).length;
}

async function metaConfig(clave, valor) {
  await api('config.set', { clave, valor });
  S.raw.config[clave] = valor;
  toast('Meta guardada', 'ok');
  recalcular();
}

function drawSocial(el) {
  const list = [...S.ctx.social].sort((a, b) => b.fecha.localeCompare(a.fecha));
  const meta = Number(S.raw.config.meta_social_semanal) || 2;
  const sem = semanaActual(list);
  el.innerHTML = `
    <div class="card summary">
      <div class="ring" style="--p:${Math.min(1, sem / meta)}"><span>${sem}/${meta}</span></div>
      <div><strong>Interacciones esta semana</strong><div class="muted small">Salidas, visitas, eventos o llamadas con amigos y familia.</div></div>
      <form class="meta-inline" id="s-meta"><label>Meta semanal <input name="v" type="number" min="1" step="1" value="${meta}"></label><button class="btn small">Guardar</button></form>
    </div>
    <form class="card form" id="s-form">
      <h3 class="card-title">Registrar interacción</h3>
      <div class="row">
        <label>Tipo<select name="tipo">${['Salida', 'Visita', 'Evento', 'Llamada', 'Otro'].map(t => `<option>${t}</option>`).join('')}</select></label>
        <label>Fecha<input name="fecha" type="date" required max="${today()}" value="${today()}"></label>
      </div>
      <label>¿Con quién?<input name="con_quien" maxlength="100" placeholder="Ej. amigos de la prepa, mi familia"></label>
      <label>Nota<input name="nota" maxlength="200" placeholder="Opcional"></label>
      <div class="form-actions"><button class="btn primary" type="submit">Registrar</button></div>
    </form>
    <h3 class="group">Recientes</h3>
    <div class="list">${list.slice(0, 40).map(x => `
      <div class="mov"><div class="mov-main"><strong>${esc(x.tipo)}${x.con_quien ? ' con ' + esc(x.con_quien) : ''}</strong>
        <span class="muted small">${esc(cap(fechaLarga(x.fecha)))}${x.nota ? ' · ' + esc(x.nota) : ''}</span></div>
        <button class="icon-btn small" data-sdel="${x.id}" title="Borrar">✕</button></div>`).join('') || '<p class="muted">Sin registros todavía.</p>'}</div>`;
  bindRapido(el, 'Social', 'social', '#s-form');
  el.querySelector('#s-meta').onsubmit = ev => { ev.preventDefault(); metaConfig('meta_social_semanal', Number(ev.target.v.value) || 2).catch(e => toast(e.message, 'error')); };
}

function drawEspiritual(el) {
  const list = [...S.ctx.espiritual].sort((a, b) => b.fecha.localeCompare(a.fecha));
  const meta = Number(S.raw.config.meta_espiritual_semanal) || 3;
  const sem = semanaActual(list);
  const acts = String(S.raw.config.actividades_espirituales || 'Meditación').split(',').map(x => x.trim()).filter(Boolean);
  el.innerHTML = `
    <div class="card summary">
      <div class="ring" style="--p:${Math.min(1, sem / meta)}"><span>${sem}/${meta}</span></div>
      <div><strong>Actividades esta semana</strong><div class="muted small">Junto con el ánimo de tu diario forman el área Espiritual.</div></div>
      <form class="meta-inline" id="e-meta"><label>Meta semanal <input name="v" type="number" min="1" step="1" value="${meta}"></label><button class="btn small">Guardar</button></form>
    </div>
    <form class="card form" id="e-form">
      <h3 class="card-title">Registrar actividad</h3>
      <div class="chips">${acts.map((a, i) => `<label class="chip-radio"><input type="radio" name="actividad" value="${esc(a)}" ${i === 0 ? 'checked' : ''}><span>${esc(a)}</span></label>`).join('')}</div>
      <div class="row">
        <label>Minutos<input name="minutos" type="number" min="0" step="1" placeholder="Opcional"></label>
        <label>Fecha<input name="fecha" type="date" required max="${today()}" value="${today()}"></label>
      </div>
      <label>Nota<input name="nota" maxlength="200" placeholder="¿Cómo te sentiste?"></label>
      <div class="form-actions"><button class="btn primary" type="submit">Registrar</button></div>
    </form>
    <details class="card"><summary>Editar lista de actividades</summary>
      <form id="e-acts" class="form" style="margin-top:12px">
        <textarea name="v" rows="5" class="list-input">${esc(acts.join('\n'))}</textarea>
        <div class="form-actions"><button class="btn small">Guardar lista</button></div>
      </form>
    </details>
    <h3 class="group">Recientes</h3>
    <div class="list">${list.slice(0, 40).map(x => `
      <div class="mov"><div class="mov-main"><strong>${esc(x.actividad)}${x.minutos ? ` · ${x.minutos} min` : ''}</strong>
        <span class="muted small">${esc(cap(fechaLarga(x.fecha)))}${x.nota ? ' · ' + esc(x.nota) : ''}</span></div>
        <button class="icon-btn small" data-sdel="${x.id}" title="Borrar">✕</button></div>`).join('') || '<p class="muted">Sin registros todavía.</p>'}</div>`;
  bindRapido(el, 'Espiritual', 'espiritual', '#e-form');
  el.querySelector('#e-meta').onsubmit = ev => { ev.preventDefault(); metaConfig('meta_espiritual_semanal', Number(ev.target.v.value) || 3).catch(e => toast(e.message, 'error')); };
  el.querySelector('#e-acts').onsubmit = async ev => {
    ev.preventDefault();
    const v = ev.target.v.value.split('\n').map(x => x.trim().replace(/,/g, ' ')).filter(Boolean).join(', ');
    try { await api('config.set', { clave: 'actividades_espirituales', valor: v }); S.raw.config.actividades_espirituales = v; toast('Lista guardada', 'ok'); draw(); }
    catch (e) { toast(e.message, 'error'); }
  };
}

function bindRapido(el, tabla, clave, formSel) {
  const form = el.querySelector(formSel);
  form.onsubmit = async ev => {
    ev.preventDefault();
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const saved = await guardar(tabla, null, Object.fromEntries(new FormData(form)));
      S.raw[clave].push(saved);
      toast('Registrado', 'ok');
      recalcular();
    } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
  };
  el.querySelectorAll('[data-sdel]').forEach(b => (b.onclick = async () => {
    if (!confirm('¿Borrar este registro?')) return;
    try { await borrar(tabla, b.dataset.sdel); S.raw[clave] = S.raw[clave].filter(x => x.id !== b.dataset.sdel); recalcular(); }
    catch (e) { toast(e.message, 'error'); }
  }));
}
