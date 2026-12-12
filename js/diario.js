import { api } from '../api.js';
import {
  esc, toast, today, addDays, addMonths, monthStart, monthEnd, parse,
  fechaLarga, fechaCorta, nombreMes, cap, driveImg, compressImage, ubicacionActual
} from '../utils.js';

const ANIMO = {
  1: { emoji: '😞', label: 'Muy mal', color: '#ff5d5d' },
  2: { emoji: '😕', label: 'Mal', color: '#ff9f5a' },
  3: { emoji: '😐', label: 'Normal', color: '#f5c542' },
  4: { emoji: '🙂', label: 'Bien', color: '#9be36d' },
  5: { emoji: '😄', label: 'Muy bien', color: '#3ecf8e' }
};

const S = {
  entries: new Map(),     // fecha -> entrada
  fecha: today(),
  tab: 'escribir',
  mes: monthStart(today()),
  buscar: '',
  draft: null,
  dirty: false,
  saving: false,
  loaded: false
};
let root;

// Si el peso se guarda desde Físico, recarga el diario la próxima vez (sin perder un borrador)
document.addEventListener('mv:peso', ev => {
  const { fecha, peso } = ev.detail || {};
  const e = S.entries.get(fecha);
  if (e) e.peso = peso;
  if (S.draft && S.fecha === fecha) S.draft.peso = peso;
  if (!S.dirty) { S.loaded = false; S.draft = null; }
});

window.addEventListener('beforeunload', e => { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } });

/* ---------- Datos ---------- */
async function load() {
  const data = await api('diario.list');
  S.entries = new Map(data.map(e => [String(e.fecha).slice(0, 10), norm(e)]));
  S.loaded = true;
}

function norm(e) {
  return { ...e, fecha: String(e.fecha).slice(0, 10), animo: Number(e.animo) || 0, texto: String(e.texto ?? '') };
}

function draftFrom(fecha) {
  const e = S.entries.get(fecha);
  return {
    texto: e?.texto || '',
    animo: e?.animo || 0,
    peso: e?.peso === '' || e?.peso === undefined || e?.peso === null ? '' : Number(e.peso),
    foto_id: e?.foto_id || '',
    foto: null,            // foto nueva { data, mime, preview }
    quitarFoto: false,
    lat: e?.lat ?? '', lng: e?.lng ?? '', lugar: e?.lugar || '',
    actualizado: e?.actualizado || ''
  };
}

function confirmarSalida() {
  return !S.dirty || confirm('Tienes cambios sin guardar en el diario. ¿Descartarlos?');
}

function setDirty(v = true) {
  S.dirty = v;
  const st = root?.querySelector('#d-status');
  if (st) st.innerHTML = estado();
}

function estado() {
  if (S.saving) return '<span class="spinner small"></span> Guardando…';
  if (S.dirty) return '<span class="warn">● Cambios sin guardar</span>';
  if (S.draft?.actualizado) return `<span class="muted">✓ Guardado · ${esc(String(S.draft.actualizado).slice(11, 16) || fechaCorta(S.fecha))}</span>`;
  return '<span class="muted">Sin entrada todavía</span>';
}

async function guardar() {
  if (S.saving) return;
  const d = S.draft;
  if (!d.texto.trim() && !d.animo && !d.foto && !d.foto_id && d.peso === '') { toast('Escribe algo, elige tu ánimo, tu peso o agrega una foto', 'error'); return; }
  if (d.peso !== '' && !(d.peso > 20 && d.peso < 400)) { toast('Revisa tu peso (kg)', 'error'); return; }
  S.saving = true;
  setDirty(S.dirty);
  root.querySelector('#d-save')?.setAttribute('disabled', '');
  try {
    const saved = norm(await api('diario.save', {
      fecha: S.fecha,
      texto: d.texto,
      animo: d.animo || '',
      peso: d.peso,
      lat: d.lat, lng: d.lng, lugar: d.lugar,
      foto: d.foto ? { data: d.foto.data, mime: d.foto.mime } : null,
      quitarFoto: d.quitarFoto
    }));
    S.entries.set(saved.fecha, saved);
    S.draft = draftFrom(S.fecha);
    S.dirty = false;
    document.dispatchEvent(new CustomEvent('mv:peso-diario'));
    toast('Entrada guardada', 'ok');
  } catch (e) {
    toast('No se guardó: ' + e.message, 'error');
  } finally {
    S.saving = false;
    draw();
  }
}

/* ---------- Render ---------- */
export async function render(container) {
  root = container;
  if (!S.loaded) await load();
  if (!S.draft) S.draft = draftFrom(S.fecha);
  draw();
}

function draw() {
  const tabs = { escribir: 'Escribir', entradas: 'Entradas', fotos: 'Fotos' };
  root.innerHTML = `
    <div class="tabs">${Object.entries(tabs).map(([k, v]) =>
      `<button class="tab ${S.tab === k ? 'active' : ''}" data-tab="${k}">${v}</button>`).join('')}</div>
    <div id="d-body"></div>`;
  root.querySelectorAll('[data-tab]').forEach(b => (b.onclick = () => {
    if (b.dataset.tab !== 'escribir' && !confirmarSalida()) return;
    if (b.dataset.tab !== 'escribir') { S.dirty = false; S.draft = draftFrom(S.fecha); }
    S.tab = b.dataset.tab; draw();
  }));
  const body = root.querySelector('#d-body');
  if (S.tab === 'escribir') drawEscribir(body);
  else if (S.tab === 'entradas') drawEntradas(body);
  else drawFotos(body);
}

function abrir(fecha) {
  if (fecha !== S.fecha && !confirmarSalida()) return;
  S.fecha = fecha;
  S.draft = draftFrom(fecha);
  S.dirty = false;
  S.tab = 'escribir';
  draw();
  window.scrollTo({ top: 0 });
}

/* ----- Escribir ----- */
function drawEscribir(el) {
  const d = S.draft;
  const esHoy = S.fecha === today();
  const existe = S.entries.has(S.fecha);
  const fotoSrc = d.foto ? d.foto.preview : (!d.quitarFoto && d.foto_id ? driveImg(d.foto_id, 1200) : '');

  el.innerHTML = `
    <div class="daynav">
      <button class="icon-btn" data-d="-1" aria-label="Día anterior">‹</button>
      <div class="daynav-label">
        <strong>${esHoy ? 'Hoy' : esc(cap(fechaLarga(S.fecha)))}</strong>
        <span class="muted">${esHoy ? esc(fechaLarga(S.fecha)) : '<button class="link" id="to-today">Volver a hoy</button>'}</span>
      </div>
      <button class="icon-btn" data-d="1" aria-label="Día siguiente" ${esHoy ? 'disabled' : ''}>›</button>
    </div>

    <div class="card">
      <h3 class="card-title">¿Cómo te sentiste?</h3>
      <div class="moods">${Object.entries(ANIMO).map(([k, a]) => `
        <button class="mood ${d.animo == k ? 'active' : ''}" data-animo="${k}" style="--m:${a.color}">
          <span class="mood-emoji">${a.emoji}</span><span class="mood-label">${a.label}</span>
        </button>`).join('')}
      </div>
    </div>

    <div class="card peso-diario">
      <label class="peso-row">⚖️ <span>Peso del día</span>
        <input id="d-peso" type="number" step="0.1" min="20" max="400" inputmode="decimal" placeholder="kg" value="${d.peso}">
        <span class="muted">kg</span>
      </label>
      ${d.peso === '' ? `<span class="warn small">Falta registrar tu peso ${esHoy ? 'de hoy' : 'de este día'}</span>` : ''}
    </div>

    <div class="card diario-card">
      <div class="foto-box">
        ${fotoSrc ? `
          <img src="${fotoSrc}" alt="Foto del día" referrerpolicy="no-referrer">
          <div class="foto-actions">
            <label class="btn small">Cambiar<input type="file" accept="image/*" hidden data-file></label>
            <button class="btn small ghost" id="d-quitar">Quitar</button>
          </div>` : `
          <label class="foto-empty">
            <span class="big">📷</span><span>Agregar foto del día</span>
            <input type="file" accept="image/*" hidden data-file>
          </label>`}
      </div>

      <textarea id="d-texto" class="diario-text" placeholder="¿Qué pasó hoy? ¿Qué aprendiste, qué te hizo sentir bien o mal?">${esc(d.texto)}</textarea>

      <div class="diario-foot">
        <div class="lugar">
          ${d.lugar ? `<span class="chip">📍 ${esc(d.lugar)} <button class="link" id="d-sin-lugar" aria-label="Quitar ubicación">✕</button></span>`
            : `<button class="btn small ghost" id="d-lugar">📍 Agregar ubicación</button>`}
        </div>
        <span class="muted small" id="d-count">${contar(d.texto)}</span>
      </div>
    </div>

    <div class="save-bar">
      <span id="d-status">${estado()}</span>
      <div class="form-actions">
        ${existe ? '<button class="btn ghost" id="d-borrar">Borrar entrada</button>' : ''}
        <button class="btn primary" id="d-save" ${S.saving ? 'disabled' : ''}>Guardar</button>
      </div>
    </div>`;

  // Navegación de días
  el.querySelectorAll('[data-d]').forEach(b => (b.onclick = () => {
    const n = addDays(S.fecha, Number(b.dataset.d));
    if (n <= today()) abrir(n);
  }));
  el.querySelector('#to-today')?.addEventListener('click', () => abrir(today()));

  // Ánimo
  el.querySelectorAll('[data-animo]').forEach(b => (b.onclick = () => {
    const v = Number(b.dataset.animo);
    d.animo = d.animo === v ? 0 : v;
    el.querySelectorAll('[data-animo]').forEach(x => x.classList.toggle('active', Number(x.dataset.animo) === d.animo));
    setDirty();
  }));

  // Peso
  const pesoIn = el.querySelector('#d-peso');
  pesoIn.oninput = () => { d.peso = pesoIn.value === '' ? '' : Number(pesoIn.value); setDirty(); };

  // Texto (sin redibujar para no perder el cursor)
  const ta = el.querySelector('#d-texto');
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.max(220, ta.scrollHeight) + 'px'; };
  ta.oninput = () => { d.texto = ta.value; grow(); el.querySelector('#d-count').textContent = contar(d.texto); setDirty(); };
  ta.onkeydown = e => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); guardar(); } };
  requestAnimationFrame(grow);

  // Foto
  el.querySelectorAll('[data-file]').forEach(inp => (inp.onchange = async () => {
    const f = inp.files[0];
    if (!f) return;
    try {
      d.foto = await compressImage(f);
      d.quitarFoto = false;
      S.dirty = true;
      draw();
    } catch (e) { toast(e.message, 'error'); }
  }));
  el.querySelector('#d-quitar')?.addEventListener('click', () => {
    if (d.foto) d.foto = null; else d.quitarFoto = true;
    S.dirty = true;
    draw();
  });

  // Ubicación
  el.querySelector('#d-lugar')?.addEventListener('click', async ev => {
    const b = ev.currentTarget;
    b.disabled = true; b.textContent = 'Obteniendo ubicación…';
    try {
      Object.assign(d, await ubicacionActual());
      S.dirty = true;
      draw();
    } catch (e) {
      toast(e.message, 'error');
      b.disabled = false; b.textContent = '📍 Agregar ubicación';
    }
  });
  el.querySelector('#d-sin-lugar')?.addEventListener('click', () => {
    d.lat = ''; d.lng = ''; d.lugar = '';
    S.dirty = true;
    draw();
  });

  el.querySelector('#d-save').onclick = guardar;
  el.querySelector('#d-borrar')?.addEventListener('click', async () => {
    if (!confirm(`¿Borrar la entrada del ${fechaLarga(S.fecha)}? Esto no se puede deshacer (la foto va a la papelera de Drive).`)) return;
    try {
      await api('diario.delete', { fecha: S.fecha });
      S.entries.delete(S.fecha);
      S.draft = draftFrom(S.fecha);
      S.dirty = false;
      toast('Entrada borrada', 'ok');
      draw();
    } catch (e) { toast(e.message, 'error'); }
  });
}

function contar(t) {
  const w = t.trim() ? t.trim().split(/\s+/).length : 0;
  return `${w} palabra${w === 1 ? '' : 's'}`;
}

/* ----- Entradas ----- */
function rachaEscritura() {
  let f = S.entries.has(today()) ? today() : addDays(today(), -1);
  let n = 0;
  while (S.entries.has(f)) { n++; f = addDays(f, -1); }
  return n;
}

function drawEntradas(el) {
  const a = S.mes, b = monthEnd(S.mes);
  const hoy = today();
  const q = S.buscar.trim().toLowerCase();
  const delMes = [...S.entries.values()].filter(e => e.fecha >= a && e.fecha <= b);
  const lista = (q
    ? [...S.entries.values()].filter(e => (e.texto + ' ' + (e.lugar || '')).toLowerCase().includes(q))
    : delMes).sort((x, y) => y.fecha.localeCompare(x.fecha));
  const conAnimo = delMes.filter(e => e.animo);
  const prom = conAnimo.length ? conAnimo.reduce((s, e) => s + e.animo, 0) / conAnimo.length : null;
  const esMesActual = S.mes === monthStart(hoy);

  const dias = [];
  for (let d = a; d <= b; d = addDays(d, 1)) {
    const e = S.entries.get(d);
    const color = e?.animo ? ANIMO[e.animo].color : e ? 'var(--accent)' : '';
    dias.push(`<button class="mood-day ${d > hoy ? 'future' : ''} ${e ? 'has' : ''}" ${d > hoy ? 'disabled' : ''}
      data-open="${d}" style="${color ? `--m:${color}` : ''}" title="${fechaCorta(d)}${e?.animo ? ' · ' + ANIMO[e.animo].label : ''}">
      ${parse(d).getDate()}</button>`);
  }

  el.innerHTML = `
    <div class="toolbar">
      <div class="period">
        <button class="icon-btn" data-m="-1">‹</button>
        <span>${esc(cap(nombreMes(a)))}</span>
        <button class="icon-btn" data-m="1" ${esMesActual ? 'disabled' : ''}>›</button>
      </div>
      <input class="search" id="d-buscar" type="search" placeholder="Buscar en todo el diario…" value="${esc(S.buscar)}">
    </div>

    <div class="card">
      <div class="stats">
        <div><strong>${delMes.length}</strong><span>días escritos</span></div>
        <div><strong>${prom === null ? '—' : ANIMO[Math.round(prom)].emoji + ' ' + prom.toFixed(1)}</strong><span>ánimo promedio</span></div>
        <div><strong>${rachaEscritura()}</strong><span>días seguidos escribiendo</span></div>
        <div><strong>${delMes.filter(e => e.foto_id).length}</strong><span>fotos del mes</span></div>
      </div>
      <div class="mood-month">${dias.join('')}</div>
      <div class="mood-legend">${Object.values(ANIMO).map(x => `<span><i style="background:${x.color}"></i>${x.label}</span>`).join('')}</div>
    </div>

    ${q ? `<h3 class="group">${lista.length} resultado(s) para "${esc(S.buscar)}"</h3>` : ''}
    <div class="list">
      ${lista.length ? lista.map(e => `
        <article class="entry" data-open="${e.fecha}" style="--m:${e.animo ? ANIMO[e.animo].color : 'var(--border)'}">
          <div class="entry-main">
            <div class="entry-head">
              <strong>${esc(cap(fechaLarga(e.fecha)))}</strong>
              ${e.animo ? `<span title="${ANIMO[e.animo].label}">${ANIMO[e.animo].emoji}</span>` : ''}
            </div>
            ${e.lugar || e.peso ? `<div class="muted small">${e.lugar ? `📍 ${esc(e.lugar)}` : ''}${e.lugar && e.peso ? ' · ' : ''}${e.peso ? `⚖️ ${Number(e.peso).toFixed(1)} kg` : ''}</div>` : ''}
            <p class="entry-text">${esc(e.texto.length > 280 ? e.texto.slice(0, 280) + '…' : e.texto) || '<span class="muted">Sin texto</span>'}</p>
          </div>
          ${e.foto_id ? `<img class="entry-thumb" src="${driveImg(e.foto_id, 300)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
        </article>`).join('') : `<div class="empty"><p>${q ? 'Nada coincide con tu búsqueda.' : 'No hay entradas este mes.'}</p></div>`}
    </div>`;

  el.querySelectorAll('[data-m]').forEach(btn => (btn.onclick = () => {
    const n = addMonths(S.mes, Number(btn.dataset.m));
    if (n <= monthStart(hoy)) { S.mes = n; draw(); }
  }));
  const search = el.querySelector('#d-buscar');
  search.oninput = () => {
    S.buscar = search.value;
    const pos = search.selectionStart;
    draw();
    const s2 = root.querySelector('#d-buscar');
    s2.focus(); s2.setSelectionRange(pos, pos);
  };
  el.querySelectorAll('[data-open]').forEach(x => (x.onclick = () => abrir(x.dataset.open)));
}

/* ----- Fotos ----- */
function drawFotos(el) {
  const fotos = [...S.entries.values()].filter(e => e.foto_id).sort((x, y) => y.fecha.localeCompare(x.fecha));
  if (!fotos.length) {
    el.innerHTML = '<div class="empty"><div class="big">📷</div><p>Aún no hay fotos en tu diario.<br>Agrega una al escribir tu entrada del día.</p></div>';
    return;
  }
  const porMes = {};
  fotos.forEach(e => (porMes[e.fecha.slice(0, 7)] ||= []).push(e));
  el.innerHTML = Object.entries(porMes).map(([m, list]) => `
    <h3 class="group">${esc(cap(nombreMes(m + '-01')))} · ${list.length}</h3>
    <div class="photo-grid">${list.map(e => `
      <button class="photo-tile" data-open="${e.fecha}">
        <img src="${driveImg(e.foto_id, 500)}" alt="${esc(fechaCorta(e.fecha))}" loading="lazy" referrerpolicy="no-referrer">
        <span class="photo-date">${parse(e.fecha).getDate()} ${e.animo ? ANIMO[e.animo].emoji : ''}</span>
      </button>`).join('')}
    </div>`).join('');
  el.querySelectorAll('[data-open]').forEach(x => (x.onclick = () => abrir(x.dataset.open)));
}
