import { api } from '../api.js';
import { listar, guardar, borrar, idsFotos } from '../lib/tabla.js';
import { abrirLightbox } from '../lib/lightbox.js';
import {
  esc, toast, today, fechaLarga, fechaCorta, nombreMes, cap, driveImg, compressImage,
  ubicacionActual, direccionDe, cargarExterno
} from '../utils.js';

const EVENTOS = ['Viaje', 'Restaurante', 'Fiesta', 'Concierto', 'Familia', 'Amigos', 'Deporte', 'Trabajo', 'Naturaleza', 'Otro'];

const S = { items: [], tab: 'galeria', form: null, nuevas: [], quitar: [], detalle: null, filtro: 'Todos', loaded: false };
let root;
let mapa = null;

const norm = r => ({ ...r, fecha: String(r.fecha).slice(0, 10), lat: r.lat === '' ? '' : Number(r.lat), lng: r.lng === '' ? '' : Number(r.lng) });
const mapsUrl = x => (x.lat !== '' ? `https://www.google.com/maps?q=${x.lat},${x.lng}` : x.maps_link);

export async function render(container) {
  root = container;
  if (!S.loaded) { S.items = (await listar('Fotos')).map(norm); S.loaded = true; }
  draw();
}

function draw() {
  if (mapa) { mapa.remove(); mapa = null; }
  if (S.form) return drawForm();
  if (S.detalle) return drawDetalle();
  const tabs = { galeria: 'Galería', mapa: 'Mapa' };
  root.innerHTML = `
    <div class="tabs">${Object.entries(tabs).map(([k, v]) =>
      `<button class="tab ${S.tab === k ? 'active' : ''}" data-tab="${k}">${v}</button>`).join('')}</div>
    <div class="toolbar">
      <button class="btn primary" id="f-add">+ Nuevo lugar o evento</button>
      <span class="muted small">${S.items.length} registros · ${S.items.reduce((s, x) => s + idsFotos(x).length, 0)} fotos · ${S.items.filter(x => x.lat !== '').length} con ubicación</span>
    </div>
    <div id="f-body"></div>`;
  root.querySelectorAll('[data-tab]').forEach(b => (b.onclick = () => { S.tab = b.dataset.tab; draw(); }));
  root.querySelector('#f-add').onclick = () => abrirForm({ fecha: today(), origen: 'manual' });
  const body = root.querySelector('#f-body');
  if (S.tab === 'galeria') drawGaleria(body); else drawMapa(body);
}

function abrirForm(x) {
  S.form = { ...x };
  S.nuevas = [];
  S.quitar = [];
  draw();
  window.scrollTo({ top: 0 });
}

/* ----- Galería ----- */
function drawGaleria(el) {
  const usados = [...new Set(S.items.map(x => x.evento).filter(Boolean))];
  const list = S.items.filter(x => S.filtro === 'Todos' || x.evento === S.filtro).sort((a, b) => b.fecha.localeCompare(a.fecha));
  if (!S.items.length) {
    el.innerHTML = '<div class="empty"><div class="big">📍</div><p>Guarda aquí los lugares que visitas y los eventos que quieres recordar.</p></div>';
    return;
  }
  const porMes = {};
  list.forEach(x => (porMes[x.fecha.slice(0, 7)] ||= []).push(x));
  el.innerHTML = `
    ${usados.length > 1 ? `<div class="chips">${['Todos', ...usados].map(e =>
      `<button class="chip ${S.filtro === e ? 'active' : ''}" data-f="${esc(e)}">${esc(e)}</button>`).join('')}</div>` : ''}
    ${Object.entries(porMes).map(([m, xs]) => `
      <h3 class="group">${esc(cap(nombreMes(m + '-01')))}</h3>
      <div class="place-grid">${xs.map(x => {
        const ids = idsFotos(x);
        return `<button class="place-card" data-det="${x.id}">
          <div class="place-cover">${ids[0] ? `<img src="${driveImg(ids[0], 600)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="ent-emoji">📍</span>'}
            ${ids.length > 1 ? `<span class="photo-date">📷 ${ids.length}</span>` : ''}</div>
          <div class="ent-body">
            <strong>${esc(x.titulo)}</strong>
            <span class="muted small">${fechaCorta(x.fecha)}${x.evento ? ' · ' + esc(x.evento) : ''}</span>
            ${x.direccion ? `<span class="muted small place-dir">📍 ${esc(x.direccion)}</span>` : ''}
          </div>
        </button>`;
      }).join('')}</div>`).join('')}`;
  el.querySelectorAll('[data-f]').forEach(b => (b.onclick = () => { S.filtro = b.dataset.f; draw(); }));
  el.querySelectorAll('[data-det]').forEach(b => (b.onclick = () => { S.detalle = b.dataset.det; draw(); window.scrollTo({ top: 0 }); }));
}

/* ----- Mapa ----- */
async function drawMapa(el) {
  const con = S.items.filter(x => x.lat !== '' && x.lng !== '');
  el.innerHTML = `<div id="f-map" class="map"></div>${con.length ? '' : '<p class="muted">Aún no hay lugares con ubicación.</p>'}`;
  try {
    await cargarExterno('https://unpkg.com/leaflet@1.9.4/dist/leaflet.css');
    await cargarExterno('https://unpkg.com/leaflet@1.9.4/dist/leaflet.js');
  } catch (e) { el.innerHTML = `<p class="error-text">${esc(e.message)}</p>`; return; }
  const div = el.querySelector('#f-map');
  if (!div) return;
  /* global L */
  mapa = L.map(div).setView([25.6866, -100.3161], 11); // Monterrey por defecto
  // Mapa de OpenStreetMap (no requiere clave); el tema oscuro se aplica con CSS
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', maxZoom: 19,
    className: 'tiles-oscuros'
  }).addTo(mapa);
  const pts = con.map(x => {
    const ids = idsFotos(x);
    const m = L.circleMarker([x.lat, x.lng], { radius: 8, color: '#7c9cff', fillColor: '#7c9cff', fillOpacity: 0.8 }).addTo(mapa);
    m.bindPopup(`<div class="map-pop">${ids[0] ? `<img src="${driveImg(ids[0], 300)}" referrerpolicy="no-referrer">` : ''}
      <b>${esc(x.titulo)}</b><br><span>${fechaCorta(x.fecha)}${x.evento ? ' · ' + esc(x.evento) : ''}</span><br>
      <a href="#" data-pop="${x.id}">Ver detalle</a></div>`);
    return [x.lat, x.lng];
  });
  if (pts.length === 1) mapa.setView(pts[0], 14);
  else if (pts.length) mapa.fitBounds(pts, { padding: [30, 30] });
  mapa.on('popupopen', e => {
    e.popup.getElement().querySelector('[data-pop]')?.addEventListener('click', ev => {
      ev.preventDefault(); S.detalle = ev.target.dataset.pop; draw();
    });
  });
}

/* ----- Detalle ----- */
function drawDetalle() {
  const x = S.items.find(i => i.id === S.detalle);
  if (!x) { S.detalle = null; return draw(); }
  const ids = idsFotos(x);
  root.innerHTML = `
    <button class="link" id="f-back">‹ Volver</button>
    <div class="card" style="margin-top:12px">
      <div class="form-head">
        <div>
          <h2 class="det-title">${esc(x.titulo)}</h2>
          <div class="muted">${esc(cap(fechaLarga(x.fecha)))}${x.evento ? ' · ' + esc(x.evento) : ''}</div>
          ${x.direccion ? `<div class="muted small" style="margin-top:4px">📍 ${esc(x.direccion)}</div>` : ''}
        </div>
        <div class="form-actions">
          ${mapsUrl(x) ? `<a class="btn small ghost" href="${esc(mapsUrl(x))}" target="_blank" rel="noopener">Abrir en Maps</a>` : ''}
          <button class="btn small" id="f-edit">Editar</button>
        </div>
      </div>
      ${ids.length ? `<div class="photo-grid" style="margin-top:16px">${ids.map((id, i) => `
        <button class="photo-tile" data-lb="${i}"><img src="${driveImg(id, 600)}" alt="" loading="lazy" referrerpolicy="no-referrer"></button>`).join('')}</div>`
        : '<p class="muted">Sin fotos.</p>'}
    </div>`;
  root.querySelector('#f-back').onclick = () => { S.detalle = null; draw(); };
  root.querySelector('#f-edit').onclick = () => { S.detalle = null; abrirForm(x); };
  root.querySelectorAll('[data-lb]').forEach(b => (b.onclick = () => abrirLightbox(ids, Number(b.dataset.lb), esc(x.titulo))));
}

/* ----- Formulario ----- */
function drawForm() {
  const f = S.form;
  const actuales = idsFotos(f).filter(id => !S.quitar.includes(id));
  root.innerHTML = `
    <button class="link" id="f-back">‹ Volver</button>
    <form class="card form" id="f-form" style="margin-top:12px">
      <h3 class="card-title">${f.id ? 'Editar lugar o evento' : 'Nuevo lugar o evento'}</h3>
      <label>Título<input name="titulo" required maxlength="100" value="${esc(f.titulo || '')}" placeholder="Ej. Cena en el Barrio Antiguo, Viaje a Oaxaca"></label>
      <div class="row">
        <label>Tipo de evento
          <input name="evento" list="f-eventos" maxlength="40" value="${esc(f.evento || '')}" placeholder="Viaje, Fiesta…">
          <datalist id="f-eventos">${EVENTOS.map(e => `<option value="${e}">`).join('')}</datalist>
        </label>
        <label>Fecha<input name="fecha" type="date" required max="${today()}" value="${f.fecha || today()}"></label>
      </div>

      <div class="loc-box">
        <div class="loc-title">Ubicación</div>
        <div class="add-row">
          <button type="button" class="btn small" id="f-gps">📍 Usar mi ubicación (GPS)</button>
          <span class="muted small">o pega el link de Google Maps:</span>
        </div>
        <div class="add-row">
          <input id="f-link" class="search" style="max-width:none;flex:1" placeholder="https://maps.app.goo.gl/…" value="${esc(f.maps_link || '')}">
          <button type="button" class="btn small" id="f-resolver">Buscar</button>
        </div>
        <label>Dirección<input name="direccion" maxlength="200" value="${esc(f.direccion || '')}" placeholder="Se llena sola, o escríbela"></label>
        <p class="hint" id="f-coords">${f.lat !== '' && f.lat !== undefined ? `Coordenadas: ${f.lat}, ${f.lng} (${f.origen === 'gps' ? 'GPS' : 'link de Maps'}) · <button type="button" class="link" id="f-sinloc">quitar</button>` : 'Sin coordenadas: no aparecerá en el mapa.'}</p>
      </div>

      <div>
        <div class="loc-title">Fotos</div>
        <div class="thumbs">
          ${actuales.map(id => `<div class="thumb"><img src="${driveImg(id, 300)}" referrerpolicy="no-referrer"><button type="button" data-qa="${id}">✕</button></div>`).join('')}
          ${S.nuevas.map((n, i) => `<div class="thumb"><img src="${n.preview}"><button type="button" data-qn="${i}">✕</button></div>`).join('')}
          <label class="thumb add">＋<input type="file" accept="image/*" multiple hidden id="f-files"></label>
        </div>
        <p class="hint">Hasta 12 fotos por guardado. Se reducen antes de subirse a tu carpeta de Drive.</p>
      </div>

      <div class="form-actions">
        ${f.id ? '<button type="button" class="btn ghost danger" id="f-del">Borrar</button>' : ''}
        <button class="btn primary" type="submit">Guardar</button>
      </div>
    </form>`;

  const form = root.querySelector('#f-form');
  const leer = () => Object.assign(S.form, Object.fromEntries(new FormData(form)), { maps_link: root.querySelector('#f-link').value.trim() });
  root.querySelector('#f-back').onclick = () => { S.form = null; draw(); };

  root.querySelector('#f-gps').onclick = async ev => {
    const b = ev.currentTarget; b.disabled = true; b.textContent = 'Obteniendo…';
    try {
      leer();
      const u = await ubicacionActual();
      Object.assign(S.form, { lat: u.lat, lng: u.lng, direccion: u.lugar, origen: 'gps' });
      draw();
    } catch (e) { toast(e.message, 'error'); b.disabled = false; b.textContent = '📍 Usar mi ubicación (GPS)'; }
  };
  root.querySelector('#f-resolver').onclick = async ev => {
    leer();
    if (!S.form.maps_link) return toast('Pega primero el link', 'error');
    const b = ev.currentTarget; b.disabled = true; b.textContent = 'Buscando…';
    try {
      const c = await api('maps.resolver', { url: S.form.maps_link });
      Object.assign(S.form, { lat: c.lat, lng: c.lng, origen: 'manual' });
      if (!S.form.direccion) S.form.direccion = await direccionDe(c.lat, c.lng);
      draw();
    } catch (e) { toast(e.message, 'error'); b.disabled = false; b.textContent = 'Buscar'; }
  };
  root.querySelector('#f-sinloc')?.addEventListener('click', () => { leer(); Object.assign(S.form, { lat: '', lng: '' }); draw(); });

  root.querySelector('#f-files').onchange = async ev => {
    leer();
    for (const file of [...ev.target.files].slice(0, 12 - S.nuevas.length)) {
      try { S.nuevas.push(await compressImage(file, 1600)); } catch (e) { toast(e.message, 'error'); }
    }
    draw();
  };
  root.querySelectorAll('[data-qa]').forEach(b => (b.onclick = () => { leer(); S.quitar.push(b.dataset.qa); draw(); }));
  root.querySelectorAll('[data-qn]').forEach(b => (b.onclick = () => { leer(); S.nuevas.splice(Number(b.dataset.qn), 1); draw(); }));

  root.querySelector('#f-del')?.addEventListener('click', async () => {
    if (!confirm(`¿Borrar "${S.form.titulo}" y sus fotos? Las fotos van a la papelera de Drive.`)) return;
    try {
      await borrar('Fotos', S.form.id);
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
    btn.textContent = S.nuevas.length ? `Subiendo ${S.nuevas.length} foto(s)…` : 'Guardando…';
    const f = S.form;
    try {
      const saved = norm(await guardar('Fotos', f.id, {
        titulo: f.titulo, evento: f.evento, fecha: f.fecha, direccion: f.direccion,
        lat: f.lat ?? '', lng: f.lng ?? '', maps_link: f.maps_link, origen: f.origen
      }, S.nuevas, S.quitar));
      const i = S.items.findIndex(x => x.id === saved.id);
      if (i >= 0) S.items[i] = saved; else S.items.push(saved);
      S.form = null;
      S.detalle = saved.id;
      toast('Guardado', 'ok');
      draw();
    } catch (e) { toast(e.message, 'error'); btn.disabled = false; btn.textContent = 'Guardar'; }
  };
}
