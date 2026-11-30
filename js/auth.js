import { CONFIG } from './config.js';

const KEY = 'mv_id_token';
let initialized = false;
let pending = null;
let resolvePending = null;

function decode(token) {
  try {
    const b64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

export function getToken() {
  const t = localStorage.getItem(KEY);
  if (!t) return null;
  const p = decode(t);
  if (!p || p.exp * 1000 < Date.now() + 60_000) return null;
  return t;
}

export function getUser() {
  const t = localStorage.getItem(KEY);
  return t ? decode(t) : null;
}

export function clearToken() {
  localStorage.removeItem(KEY);
}

function waitForGis() {
  return new Promise(resolve => {
    const check = () => (window.google?.accounts?.id ? resolve() : setTimeout(check, 50));
    check();
  });
}

async function init() {
  if (initialized) return;
  await waitForGis();
  google.accounts.id.initialize({
    client_id: CONFIG.CLIENT_ID,
    callback: onCredential,
    auto_select: true,
    cancel_on_tap_outside: false,
    use_fedcm_for_prompt: true
  });
  initialized = true;
}

function onCredential(resp) {
  localStorage.setItem(KEY, resp.credential);
  document.getElementById('login').classList.add('hidden');
  if (resolvePending) resolvePending(resp.credential);
  pending = null;
  resolvePending = null;
  document.dispatchEvent(new CustomEvent('mv:login'));
}

/** Muestra la pantalla de login y espera a que el usuario entre. */
export async function requestLogin(message = '') {
  await init();
  document.getElementById('login-error').textContent = message;
  if (pending) return pending;

  pending = new Promise(resolve => (resolvePending = resolve));
  document.getElementById('login').classList.remove('hidden');
  const btn = document.getElementById('login-btn');
  btn.innerHTML = '';
  google.accounts.id.renderButton(btn, {
    theme: 'filled_black', size: 'large', shape: 'pill', text: 'signin_with', locale: 'es'
  });
  google.accounts.id.prompt(); // inicio automático si ya entraste antes
  return pending;
}

export async function logout() {
  await init();
  clearToken();
  google.accounts.id.disableAutoSelect();
  location.reload();
}
