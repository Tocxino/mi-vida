import { listar, guardar, borrar, idsFotos } from '../lib/tabla.js';
import { esc, toast, today, fechaCorta, driveImg, compressImage } from '../utils.js';

const TIPOS = { 'Película': '🎬', 'Serie': '📺', 'Libro': '📚', 'Videojuego': '🎮', 'Otro': '✨' };
const ESTADOS = { 'en curso': 'En curso', 'pendiente': 'Por ver / leer', 'terminado': 'Terminado', 'abandonado': 'Abandonado' };
const ORDEN_ESTADO = { 'en curso': 0, 'pendiente': 1, 'terminado': 2, 'abandonado': 3 };

const S = { items: [], tipo: 'Todos', estado: 'todos', form: null, portada: null, quitar: false, loaded: false };
let root;

const norm = r => ({
  ...r,
  calificacion: r.calificacion === '' ? '' : Number(r.calificacion),
  fecha_inicio: String(r.fecha_inicio || '').slice(0, 10),
  fecha_fin: String(r.fecha_fin || '').slice(0, 10)
});

export async function render(container) {
  root = container;
  if (!S.loaded) { S.items = (await listar('Entretenimiento')).map(norm); S.loaded = true; }
  draw();
}

function filtrados() {
  return S.items
    .filter(x => S.tipo === 'Todos' || x.tipo === S.tipo)
    .filter(x => S.estado === 'todos' || x.estado === S.estado)
    .sort((a, b) => ORDEN_ESTADO[a.estado] - ORDEN_ESTADO[b.estado]
      || (b.fecha_fin || b.fecha_inicio || '').localeCompare(a.fecha_fin || a.fecha_inicio || '')
      || a.titulo.localeCompare(b.titulo));
}

function draw() {
  const anio = today().slice(0, 4);
  const terminadosAnio = S.items.filter(x => x.estado === 'terminado' && x.fecha_fin.startsWith(anio));
  const calif = S.items.filter(x => x.calificacion !== '');
  const prom = calif.length ? calif.reduce((s, x) => s + x.calificacion, 0) / calif.length : null;
  const list = filtrados();

  root.innerHTML = `
    <div class="card">
      <div class="stats">
        <div><strong>${S.items.filter(x => x.estado === 'en curso').length}</strong><span>en curso</span></div>
        <div><strong>${S.items.filter(x => x.estado === 'pendiente').length}</strong><span>por ver / leer</span></div>
        <div><strong>${terminadosAnio.length}</strong><span>terminados en ${anio}</span></div>
        <div><strong>${prom === null ? '—' : '★ ' + prom.toFixed(1)}</strong><span>calificación promedio</span></div>
      </div>
      ${terminadosAnio.length ? `<div class="mood-legend">${Object.entries(TIPOS).map(([t, e]) => {
        const c = terminadosAnio.filter(x => x.tipo === t).length;
        return c ? `<span>${e} ${t}: <b>${c}</b></span>` : '';
      }).join('')}</div>` : ''}
    </div>

    ${S.form ? formulario() : '<button class="btn primary" id="e-add">+ Agregar</button>'}

    <div class="chips" style="margin-top:16px">${['Todos', ...Object.keys(TIPOS)].map(t =>
      `<button class="chip ${S.tipo === t ? 'active' : ''}" data-t="${t}">${TIPOS[t] || ''} ${t}</button>`).join('')}</div>
    <div class="seg" style="margin-bottom:16px;display:inline-flex">
      ${[['todos', 'Todos'], ...Object.entries(ESTADOS)].map(([k, v]) =>
        `<button class="${S.estado === k ? 'active' : ''}" data-e="${k}">${v}</button>`).join('')}
    </div>

    ${list.length ? `<div class="ent-grid">${list.map(card).join('')}</div>`
      : `<div class="empty"><div class="big">🍿</div><p>${S.items.length ? 'Nada con estos filtros.' : 'Agrega películas, series, libros o videojuegos.'}</p></div>`}`;

  root.querySelector('#e-add')?.addEventListener('click', () => abrirForm({}));
  root.querySelectorAll('[data-t]').forEach(b => (b.onclick = () => { S.tipo = b.dataset.t; draw(); }));
  root.querySelectorAll('[data-e]').forEach(b => (b.onclick = () => { S.estado = b.dataset.e; draw(); }));
  root.querySelectorAll('[data-edit]').forEach(b => (b.onclick = () => abrirForm(S.items.find(x => x.id === b.dataset.edit))));
  if (S.form) bindForm();
}

function abrirForm(x) {
  S.form = { ...x };
  S.portada = null;
  S.quitar = false;
  draw();
  root.querySelector('#e-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  root.querySelector('#e-form input[name=titulo]')?.focus();
}

function card(x) {
  const foto = idsFotos(x)[0];
  return `
    <button class="ent-card" data-edit="${x.id}">
      <div class="ent-cover">
        ${foto ? `<img src="${driveImg(foto, 400)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="ent-emoji">${TIPOS[x.tipo]}</span>`}
        <span class="ent-badge ${x.estado.replace(' ', '-')}">${ESTADOS[x.estado]}</span>
      </div>
      <div class="ent-body">
        <strong>${esc(x.titulo)}</strong>
        <span class="muted small">${TIPOS[x.tipo]} ${x.tipo}${x.fecha_fin ? ' · ' + fechaCorta(x.fecha_fin) : x.fecha_inicio ? ' · desde ' + fechaCorta(x.fecha_inicio) : ''}</span>
        ${x.calificacion !== '' ? `<span class="rating">★ ${x.calificacion}<small>/10</small></span>` : ''}
      </div>
    </button>`;
}

function formulario() {
  const f = S.form;
  const actual = idsFotos(f)[0];
  const src = S.portada ? S.portada.preview : (!S.quitar && actual ? driveImg(actual, 400) : '');
  return `
    <form class="card form" id="e-form">
      <h3 class="card-title">${f.id ? 'Editar' : 'Agregar'}</h3>
      <div class="ent-form">
        <div class="ent-cover-edit">
          ${src ? `<img src="${src}" alt="" referrerpolicy="no-referrer">` : `<span class="ent-emoji">${TIPOS[f.tipo || 'Película']}</span>`}
          <label class="btn small">${src ? 'Cambiar portada' : 'Agregar portada'}<input type="file" accept="image/*" hidden id="e-file"></label>
          ${src ? '<button type="button" class="link" id="e-quitar">Quitar portada</button>' : ''}
        </div>
        <div class="ent-fields">
          <label>Título<input name="titulo" required maxlength="120" value="${esc(f.titulo || '')}"></label>
          <div class="row">
            <label>Tipo<select name="tipo">${Object.keys(TIPOS).map(t => `<option ${(f.tipo || 'Película') === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
            <label>Estado<select name="estado">${Object.entries(ESTADOS).map(([k, v]) => `<option value="${k}" ${(f.estado || 'pendiente') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          </div>
          <div class="row">
            <label>Inicio<input name="fecha_inicio" type="date" max="${today()}" value="${f.fecha_inicio || ''}"></label>
            <label>Fin<input name="fecha_fin" type="date" max="${today()}" value="${f.fecha_fin || ''}"></label>
          </div>
          <div class="calif-label">Calificación
            <div class="calif">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n =>
              `<button type="button" data-cal="${n}" class="${f.calificacion !== '' && f.calificacion >= n ? 'on' : ''}">${n}</button>`).join('')}
              <button type="button" class="link" data-cal="">Sin calificar</button>
            </div>
          </div>
          <label>Notas<textarea name="notas" rows="3" maxlength="2000" placeholder="¿Qué te pareció?">${esc(f.notas || '')}</textarea></label>
        </div>
      </div>
      <div class="form-actions">
        ${f.id ? '<button type="button" class="btn ghost danger" id="e-del">Borrar</button>' : ''}
        <button type="button" class="btn ghost" id="e-cancel">Cancelar</button>
        <button class="btn primary" type="submit">Guardar</button>
      </div>
    </form>`;
}

function bindForm() {
  const form = root.querySelector('#e-form');
  const leer = () => Object.assign(S.form, Object.fromEntries(new FormData(form)));
  form.querySelectorAll('[data-cal]').forEach(b => (b.onclick = () => {
    leer();
    S.form.calificacion = b.dataset.cal === '' ? '' : Number(b.dataset.cal);
    draw();
  }));
  form.querySelector('select[name=tipo]').onchange = () => { leer(); draw(); };
  form.querySelector('select[name=estado]').onchange = e => {
    leer();
    if (e.target.value === 'terminado' && !S.form.fecha_fin) S.form.fecha_fin = today();
    if (e.target.value === 'en curso' && !S.form.fecha_inicio) S.form.fecha_inicio = today();
    draw();
  };
  form.querySelector('#e-file').onchange = async ev => {
    const file = ev.target.files[0];
    if (!file) return;
    leer();
    try { S.portada = await compressImage(file, 900); S.quitar = false; draw(); }
    catch (e) { toast(e.message, 'error'); }
  };
  form.querySelector('#e-quitar')?.addEventListener('click', () => { leer(); if (S.portada) S.portada = null; else S.quitar = true; draw(); });
  form.querySelector('#e-cancel').onclick = () => { S.form = null; draw(); };
  form.querySelector('#e-del')?.addEventListener('click', async () => {
    if (!confirm(`¿Borrar "${S.form.titulo}"? No se puede deshacer.`)) return;
    try {
      await borrar('Entretenimiento', S.form.id);
      S.items = S.items.filter(x => x.id !== S.form.id);
      S.form = null;
      toast('Borrado', 'ok');
      draw();
    } catch (e) { toast(e.message, 'error'); }
  });
  form.onsubmit = async ev => {
    ev.preventDefault();
    leer();
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    btn.textContent = 'Guardando…';
    const actual = idsFotos(S.form)[0];
    const quitar = actual && (S.quitar || S.portada) ? [actual] : [];
    try {
      const { id, titulo, tipo, estado, calificacion, fecha_inicio, fecha_fin, notas } = S.form;
      const saved = norm(await guardar('Entretenimiento', id, { titulo, tipo, estado, calificacion, fecha_inicio, fecha_fin, notas },
        S.portada ? [S.portada] : [], quitar));
      const i = S.items.findIndex(x => x.id === saved.id);
      if (i >= 0) S.items[i] = saved; else S.items.push(saved);
      S.form = null;
      toast('Guardado', 'ok');
      draw();
    } catch (e) { toast(e.message, 'error'); btn.disabled = false; btn.textContent = 'Guardar'; }
  };
}
