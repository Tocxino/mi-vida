import { CONFIG } from './config.js';
import { getToken, getUser, requestLogin, logout } from './auth.js';
import { esc } from './utils.js';
import * as habitos from './modules/habitos.js';
import * as pendientes from './modules/pendientes.js';
import * as diario from './modules/diario.js';
import * as dinero from './modules/dinero.js';
import * as alimentacion from './modules/alimentacion.js';
import * as entretenimiento from './modules/entretenimiento.js';
import * as fotos from './modules/fotos.js';
import * as telarana from './modules/telarana.js';
import * as calendario from './modules/calendario.js';
import * as panel from './modules/panel.js';
import * as fisico from './modules/fisico.js';

const MODULES = [
  { id: 'panel', name: 'Inicio', icon: '🏠', mod: panel },
  { id: 'habitos', name: 'Hábitos', icon: '🎯', mod: habitos },
  { id: 'fisico', name: 'Físico', icon: '🏋️', mod: fisico },
  { id: 'pendientes', name: 'Pendientes', icon: '🚦', mod: pendientes },
  { id: 'calendario', name: 'Calendario', icon: '📅', mod: calendario },
  { id: 'diario', name: 'Diario', icon: '📔', mod: diario },
  { id: 'dinero', name: 'Dinero', icon: '💰', mod: dinero },
  { id: 'alimentacion', name: 'Alimentación', icon: '🍽️', mod: alimentacion },
  { id: 'entretenimiento', name: 'Entretenimiento', icon: '🎬', mod: entretenimiento },
  { id: 'fotos', name: 'Fotos y lugares', icon: '📍', mod: fotos },
  { id: 'telarana', name: 'Telaraña', icon: '🕸️', mod: telarana }
];

function renderNav(active) {
  const items = MODULES.map(m => `
    <a href="#/${m.id}" class="nav-item ${m.id === active ? 'active' : ''} ${m.mod ? '' : 'soon'}">
      <span class="nav-icon">${m.icon}</span><span class="nav-label">${m.name}</span>
    </a>`).join('');
  document.getElementById('nav').innerHTML = items;
  document.getElementById('bottomnav').innerHTML = items;
}

function renderUser() {
  const u = getUser();
  if (!u) return;
  document.getElementById('user').innerHTML = `
    ${u.picture ? `<img src="${esc(u.picture)}" alt="" referrerpolicy="no-referrer">` : ''}
    <div class="user-info"><strong>${esc(u.given_name || u.name || '')}</strong>
    <button class="link" id="logout">Cerrar sesión</button></div>`;
  document.getElementById('logout').onclick = logout;
}

async function route() {
  const id = location.hash.replace(/^#\/?/, '') || 'panel';
  const m = MODULES.find(x => x.id === id) || MODULES[0];
  renderNav(m.id);
  document.getElementById('title').textContent = m.name;
  document.title = `${m.name} · Mi Vida`;
  const view = document.getElementById('view');
  const actions = document.getElementById('top-actions');
  actions.innerHTML = '';

  if (!m.mod) {
    view.innerHTML = `<div class="empty"><div class="big">${m.icon}</div>
      <p>Este módulo llega en una próxima fase.</p></div>`;
    return;
  }
  view.innerHTML = '<div class="loading"><span class="spinner"></span>Cargando…</div>';
  try {
    await m.mod.render(view, actions);
  } catch (e) {
    view.innerHTML = `<div class="empty"><p class="error-text">${esc(e.message)}</p>
      <button class="btn" onclick="location.reload()">Reintentar</button></div>`;
  }
}

async function start() {
  if (CONFIG.API_URL.startsWith('PEGA')) {
    document.getElementById('view').innerHTML =
      '<div class="empty"><p class="error-text">Falta pegar la URL del Apps Script en js/config.js</p></div>';
    return;
  }
  if (!getToken()) await requestLogin();
  renderUser();
  document.addEventListener('mv:login', renderUser);
  window.addEventListener('hashchange', route);
  route();
}

start();
