import { api } from '../api.js';
import { esc, toast, today, addDays, parse, fechaLarga, fechaCorta, cap } from '../utils.js';

const PROYECTOS = ['Trabajo', 'Personal', 'Desarrollo Mi Vida'];
const PROY_COLOR = { 'Trabajo': '#7c9cff', 'Personal': '#f5a524', 'Desarrollo Mi Vida': '#b98cff' };
const SEM = {
  rojo: { color: '#ff5d5d', label: 'Urgente', orden: 0 },
  amarillo: { color: '#f5c542', label: 'Importante', orden: 1 },
  verde: { color: '#3ecf8e', label: 'Puede esperar', orden: 2 }
};
const SEM_NEXT = { rojo: 'amarillo', amarillo: 'verde', verde: 'rojo' };

const S = {
  items: [],
  tab: 'hoy',
  filtro: 'Todos',
  editing: null,
  nuevo: { proyecto: 'Trabajo', semaforo: 'amarillo' },
  verCumplidos: true,
  loaded: false
};
let root;

/* ---------- Utilidades ---------- */
const dias = (a, b = today()) => Math.max(0, Math.round((parse(b) - parse(a)) / 86400000));
const pendientes = () => S.items.filter(p => p.estado === 'pendiente');
const visibles = list => (S.filtro === 'Todos' ? list : list.filter(p => p.proyecto === S.filtro));
const limite = p => p.fecha_limite || '9999-12-31'; // sin fecha = al final
const ordenar = (a, b) => SEM[a.semaforo].orden - SEM[b.semaforo].orden
  || limite(a).localeCompare(limite(b))
  || a.fecha_creado.localeCompare(b.fecha_creado);

/** Texto y estilo de la fecha límite de un pendiente abierto */
function vence(p) {
  if (!p.fecha_limite) return null;
  const n = Math.round((parse(p.fecha_limite) - parse(today())) / 86400000);
  if (n < 0) return { txt: `venció hace ${-n} día${n === -1 ? '' : 's'}`, cls: 'late' };
  if (n === 0) return { txt: 'vence hoy', cls: 'late' };
  if (n === 1) return { txt: 'vence mañana', cls: 'soon' };
  if (n <= 3) return { txt: `vence en ${n} días`, cls: 'soon' };
  return { txt: `entrega ${fechaCorta(p.fecha_limite)}`, cls: '' };
}
const vencido = p => p.fecha_limite && p.fecha_limite <= today();

function edad(p) {
  const n = dias(p.fecha_creado);
  if (n === 0) return 'de hoy';
  if (n === 1) return 'desde ayer';
  return `hace ${n} días`;
}

function norm(p) {
  return {
    ...p,
    fecha_creado: String(p.fecha_creado || '').slice(0, 10),
    fecha_cumplido: String(p.fecha_cumplido || '').slice(0, 10),
    fecha_limite: String(p.fecha_limite || '').slice(0, 10)
  };
}

async function load() {
  const data = await api('pendientes.data', { desde: addDays(today(), -90) });
  S.items = data.map(norm);
  S.loaded = true;
}

function replace(saved) {
  const i = S.items.findIndex(x => x.id === saved.id);
  if (i >= 0) S.items[i] = norm(saved); else S.items.push(norm(saved));
}

/* ---------- Acciones ---------- */
async function cambiarEstado(id, estado) {
  const p = S.items.find(x => x.id === id);
  const prev = { ...p };
  p.estado = estado;
  p.fecha_cumplido = estado === 'pendiente' ? '' : today();
  draw();
  try {
    replace(await api('pendientes.estado', { id, estado }));
    if (estado === 'cumplido') toast('¡Cumplido! ✓', 'ok');
  } catch (e) {
    Object.assign(p, prev);
    draw();
    toast('No se guardó: ' + e.message, 'error');
  }
}

async function guardar(data) {
  const saved = await api('pendientes.save', data);
  replace(saved);
  return saved;
}

/* ---------- Render ---------- */
export async function render(container) {
  root = container;
  if (!S.loaded) await load();
  draw();
}

function draw() {
  const tabs = { hoy: 'Hoy', historial: 'Historial' };
  root.innerHTML = `
    <div class="tabs">${Object.entries(tabs).map(([k, v]) =>
      `<button class="tab ${S.tab === k ? 'active' : ''}" data-tab="${k}">${v}</button>`).join('')}</div>
    <div id="pen-body"></div>`;
  root.querySelectorAll('[data-tab]').forEach(b => (b.onclick = () => { S.tab = b.dataset.tab; draw(); }));
  const body = root.querySelector('#pen-body');
  if (S.tab === 'hoy') drawHoy(body); else drawHistorial(body);
}

/* ----- Hoy ----- */
function drawHoy(el) {
  const hoy = today();
  const pend = visibles(pendientes()).sort(ordenar);
  const cumplidosHoy = visibles(S.items.filter(p => p.estado === 'cumplido' && p.fecha_cumplido === hoy));
  const nuevosHoy = visibles(S.items.filter(p => p.fecha_creado === hoy));
  const arrastrados = pend.filter(p => p.fecha_creado < hoy);
  const cuenta = s => pend.filter(p => p.semaforo === s).length;

  el.innerHTML = `
    <form class="card add-form" id="add">
      <input name="tarea" placeholder="Nuevo pendiente…" maxlength="200" autocomplete="off" required>
      <div class="add-row">
        <select name="proyecto">${PROYECTOS.map(p =>
          `<option ${S.nuevo.proyecto === p ? 'selected' : ''}>${p}</option>`).join('')}</select>
        <div class="sem-pick">${Object.entries(SEM).map(([k, v]) => `
          <label title="${v.label}"><input type="radio" name="semaforo" value="${k}" ${S.nuevo.semaforo === k ? 'checked' : ''}>
          <span class="sem-dot" style="--s:${v.color}"></span></label>`).join('')}</div>
        <label class="date-pick" title="Fecha límite (vacío = sin fecha)">📅
          <input type="date" name="fecha_limite" min="${hoy}"></label>
        <button class="btn primary" type="submit">Agregar</button>
      </div>
      <p class="hint">Fecha límite opcional: déjala vacía si no tiene fecha de entrega.</p>
    </form>

    <div class="chips">${['Todos', ...PROYECTOS].map(p => {
      const n = p === 'Todos' ? pendientes().length : pendientes().filter(x => x.proyecto === p).length;
      return `<button class="chip ${S.filtro === p ? 'active' : ''}" data-f="${p}">${p} <span>${n}</span></button>`;
    }).join('')}</div>

    ${pend.length ? `
      <div class="sem-count">
        ${Object.entries(SEM).map(([k, v]) => `<span><i class="sem-dot" style="--s:${v.color}"></i>${cuenta(k)} ${v.label.toLowerCase()}</span>`).join('')}
      </div>` : ''}

    ${pend.length ? Object.entries(SEM).map(([k, v]) => {
      const list = pend.filter(p => p.semaforo === k);
      return list.length ? `<h3 class="group" style="color:${v.color}">${v.label}</h3>
        <div class="list">${list.map(row).join('')}</div>` : '';
    }).join('') : `<div class="empty"><div class="big">🎉</div><p>No tienes pendientes${S.filtro === 'Todos' ? '' : ' en ' + esc(S.filtro)}.</p></div>`}

    ${cumplidosHoy.length ? `
      <h3 class="group clickable" id="toggle-done">${S.verCumplidos ? '▾' : '▸'} Cumplidos hoy (${cumplidosHoy.length})</h3>
      ${S.verCumplidos ? `<div class="list">${cumplidosHoy.map(rowHecho).join('')}</div>` : ''}` : ''}

    <div class="card cierre">
      <h3 class="card-title">Cierre del día · ${esc(cap(fechaLarga(hoy)))}</h3>
      <div class="stats">
        <div><strong>${cumplidosHoy.length}</strong><span>cumplidos hoy</span></div>
        <div><strong>${pend.length}</strong><span>pasan a mañana</span></div>
        <div><strong>${nuevosHoy.length}</strong><span>agregados hoy</span></div>
        <div><strong>${arrastrados.length}</strong><span>venían de días anteriores</span></div>
        <div><strong class="${pend.filter(vencido).length ? 'late-txt' : ''}">${pend.filter(vencido).length}</strong><span>vencidos o vencen hoy</span></div>
      </div>
      ${pend.filter(p => dias(p.fecha_creado) >= 3).length ? `<p class="hint">⚠️ Tienes ${pend.filter(p => dias(p.fecha_creado) >= 3).length} pendiente(s) con 3 días o más arrastrándose. ¿Los haces, los delegas o los cancelas?</p>` : ''}
    </div>`;

  // Agregar
  const form = el.querySelector('#add');
  form.onsubmit = async ev => {
    ev.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    S.nuevo = { proyecto: data.proyecto, semaforo: data.semaforo };
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      await guardar(data);
      draw();
      root.querySelector('#add input[name=tarea]')?.focus();
    } catch (e) {
      toast(e.message, 'error');
      btn.disabled = false;
    }
  };
  bindRows(el);
  el.querySelectorAll('[data-f]').forEach(b => (b.onclick = () => { S.filtro = b.dataset.f; draw(); }));
  el.querySelector('#toggle-done')?.addEventListener('click', () => { S.verCumplidos = !S.verCumplidos; draw(); });
}

function row(p) {
  if (S.editing === p.id) return rowEdit(p);
  const n = dias(p.fecha_creado);
  return `
    <div class="task" style="--s:${SEM[p.semaforo].color}">
      <button class="check round" data-done="${p.id}" aria-label="Marcar como cumplido">✓</button>
      <div class="task-main">
        <div class="task-title">${esc(p.tarea)}</div>
        <div class="habit-meta">
          <span class="tag" style="--c:${PROY_COLOR[p.proyecto]}">${esc(p.proyecto)}</span>
          <span class="${n >= 3 ? 'warn' : ''}">${edad(p)}</span>
          ${vence(p) ? `<span class="due ${vence(p).cls}">📅 ${vence(p).txt}</span>` : ''}
          ${p.nota ? `<span class="nota">· ${esc(p.nota)}</span>` : ''}
        </div>
      </div>
      <button class="sem-btn" data-sem="${p.id}" title="${SEM[p.semaforo].label} (clic para cambiar)">
        <span class="sem-dot" style="--s:${SEM[p.semaforo].color}"></span></button>
      <button class="icon-btn small" data-edit="${p.id}" title="Editar">✎</button>
      <button class="icon-btn small" data-cancel="${p.id}" title="Cancelar pendiente">✕</button>
    </div>`;
}

function rowEdit(p) {
  return `
    <form class="task editing" data-form="${p.id}" style="--s:${SEM[p.semaforo].color}">
      <div class="task-main form">
        <input name="tarea" value="${esc(p.tarea)}" maxlength="200" required>
        <div class="add-row">
          <select name="proyecto">${PROYECTOS.map(x => `<option ${p.proyecto === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
          <select name="semaforo">${Object.entries(SEM).map(([k, v]) =>
            `<option value="${k}" ${p.semaforo === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select>
          <label class="date-pick" title="Fecha límite (vacío = sin fecha)">📅
            <input type="date" name="fecha_limite" value="${esc(p.fecha_limite || '')}"></label>
        </div>
        <input name="nota" value="${esc(p.nota || '')}" maxlength="200" placeholder="Nota (opcional)">
        <div class="form-actions">
          <button type="button" class="btn ghost small" data-stop>Cancelar</button>
          <button class="btn primary small" type="submit">Guardar</button>
        </div>
      </div>
    </form>`;
}

function rowHecho(p) {
  return `
    <div class="task done">
      <button class="check round on" data-undo="${p.id}" aria-label="Deshacer">✓</button>
      <div class="task-main">
        <div class="task-title">${esc(p.tarea)}</div>
        <div class="habit-meta"><span class="tag" style="--c:${PROY_COLOR[p.proyecto]}">${esc(p.proyecto)}</span>
          <span>${p.fecha_creado === p.fecha_cumplido ? 'mismo día' : `tardó ${dias(p.fecha_creado, p.fecha_cumplido)} día(s)`}</span>
          ${aTiempo(p)}</div>
      </div>
    </div>`;
}

function aTiempo(p) {
  if (!p.fecha_limite || p.estado !== 'cumplido') return '';
  return p.fecha_cumplido <= p.fecha_limite
    ? '<span class="due ok">a tiempo</span>'
    : `<span class="due late">${dias(p.fecha_limite, p.fecha_cumplido)} día(s) tarde</span>`;
}

function bindRows(el) {
  el.querySelectorAll('[data-done]').forEach(b => (b.onclick = () => cambiarEstado(b.dataset.done, 'cumplido')));
  el.querySelectorAll('[data-undo]').forEach(b => (b.onclick = () => cambiarEstado(b.dataset.undo, 'pendiente')));
  el.querySelectorAll('[data-cancel]').forEach(b => (b.onclick = () => {
    const p = S.items.find(x => x.id === b.dataset.cancel);
    if (confirm(`¿Cancelar "${p.tarea}"? Ya no aparecerá en tu lista.`)) cambiarEstado(p.id, 'cancelado');
  }));
  el.querySelectorAll('[data-sem]').forEach(b => (b.onclick = async () => {
    const p = S.items.find(x => x.id === b.dataset.sem);
    const prev = p.semaforo;
    p.semaforo = SEM_NEXT[prev];
    draw();
    try { await guardar({ ...p }); }
    catch (e) { p.semaforo = prev; draw(); toast(e.message, 'error'); }
  }));
  el.querySelectorAll('[data-edit]').forEach(b => (b.onclick = () => { S.editing = b.dataset.edit; draw(); }));
  el.querySelectorAll('[data-stop]').forEach(b => (b.onclick = () => { S.editing = null; draw(); }));
  el.querySelectorAll('[data-form]').forEach(f => (f.onsubmit = async ev => {
    ev.preventDefault();
    const data = { ...Object.fromEntries(new FormData(f)), id: f.dataset.form };
    f.querySelector('[type=submit]').disabled = true;
    try { await guardar(data); S.editing = null; draw(); toast('Pendiente actualizado', 'ok'); }
    catch (e) { toast(e.message, 'error'); f.querySelector('[type=submit]').disabled = false; }
  }));
}

/* ----- Historial ----- */
function drawHistorial(el) {
  const hoy = today();
  const hechos = visibles(S.items.filter(p => p.estado === 'cumplido'));
  const en = n => hechos.filter(p => p.fecha_cumplido > addDays(hoy, -n));
  const ult30 = en(30);
  const prom = ult30.length ? ult30.reduce((s, p) => s + dias(p.fecha_creado, p.fecha_cumplido), 0) / ult30.length : null;
  const conFecha = ult30.filter(p => p.fecha_limite);
  const puntual = conFecha.length ? conFecha.filter(p => p.fecha_cumplido <= p.fecha_limite).length / conFecha.length : null;
  const mismoDia = ult30.length ? ult30.filter(p => p.fecha_creado === p.fecha_cumplido).length / ult30.length : null;
  const masViejos = visibles(pendientes()).sort((a, b) => a.fecha_creado.localeCompare(b.fecha_creado)).slice(0, 5);

  const cerrados = visibles(S.items.filter(p => p.estado !== 'pendiente' && p.fecha_cumplido > addDays(hoy, -30)));
  const porFecha = {};
  cerrados.forEach(p => (porFecha[p.fecha_cumplido] ||= []).push(p));
  const fechas = Object.keys(porFecha).sort().reverse();

  el.innerHTML = `
    <div class="chips">${['Todos', ...PROYECTOS].map(p =>
      `<button class="chip ${S.filtro === p ? 'active' : ''}" data-f="${p}">${p}</button>`).join('')}</div>

    <div class="card">
      <div class="stats">
        <div><strong>${en(7).length}</strong><span>cumplidos en 7 días</span></div>
        <div><strong>${ult30.length}</strong><span>cumplidos en 30 días</span></div>
        <div><strong>${prom === null ? '—' : prom.toFixed(1)}</strong><span>días promedio en cerrarse</span></div>
        <div><strong>${mismoDia === null ? '—' : Math.round(mismoDia * 100) + '%'}</strong><span>cerrados el mismo día</span></div>
        <div><strong>${puntual === null ? '—' : Math.round(puntual * 100) + '%'}</strong><span>entregados a tiempo (con fecha)</span></div>
      </div>
    </div>

    ${masViejos.length ? `
      <div class="card">
        <h3 class="card-title">Los que más se han arrastrado</h3>
        ${masViejos.map(p => `
          <div class="res-row"><div class="res-head">
            <span><i class="sem-dot" style="--s:${SEM[p.semaforo].color}"></i> ${esc(p.tarea)}</span>
            <strong class="${dias(p.fecha_creado) >= 3 ? 'warn' : ''}">${dias(p.fecha_creado)} días</strong>
          </div></div>`).join('')}
      </div>` : ''}

    <h3 class="group">Últimos 30 días</h3>
    ${fechas.length ? fechas.map(f => `
      <div class="card day-card">
        <h3 class="card-title">${f === hoy ? 'Hoy' : esc(cap(fechaLarga(f)))} <span class="muted">· ${porFecha[f].filter(p => p.estado === 'cumplido').length} cumplidos</span></h3>
        ${porFecha[f].map(p => `
          <div class="hist-row ${p.estado}">
            <span>${p.estado === 'cumplido' ? '✓' : '✕'}</span>
            <span class="hist-title">${esc(p.tarea)}</span>
            <span class="tag" style="--c:${PROY_COLOR[p.proyecto]}">${esc(p.proyecto)}</span>
            <span class="muted small">${fechaCorta(p.fecha_creado)}</span>
          </div>`).join('')}
      </div>`).join('') : '<p class="muted">Aún no hay pendientes cerrados.</p>'}`;

  el.querySelectorAll('[data-f]').forEach(b => (b.onclick = () => { S.filtro = b.dataset.f; draw(); }));
}
