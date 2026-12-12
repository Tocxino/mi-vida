import { CONFIG } from './config.js';
import { getToken, requestLogin, clearToken } from './auth.js';

async function post(action, data, token) {
  let res;
  try {
    res = await fetch(CONFIG.API_URL, {
      method: 'POST',
      // text/plain evita el "preflight" de CORS que Apps Script no soporta
      body: JSON.stringify({ action, data, token })
    });
  } catch {
    throw new Error('No hubo respuesta del servidor. Revisa tu conexión; si sigue pasando, revisa en Apps Script → Ejecuciones (permisos pendientes o almacenamiento de Google lleno).');
  }
  if (!res.ok) throw new Error(`Error de red (${res.status})`);
  return res.json();
}

/** Llama una acción del Apps Script. Si la sesión expiró, pide login y reintenta una vez. */
export async function api(action, data = {}) {
  let token = getToken() || (await requestLogin());
  let res = await post(action, data, token);
  if (!res.ok && res.code === 'AUTH') {
    clearToken();
    token = await requestLogin(res.error);
    res = await post(action, data, token);
  }
  // Si el servidor está ocupado guardando otra cosa, reintenta un par de veces
  for (let i = 0; i < 2 && !res.ok && res.code === 'BUSY'; i++) {
    await new Promise(r => setTimeout(r, 1500 * (i + 1)));
    res = await post(action, data, token);
  }
  if (!res.ok) throw new Error(res.error);
  return res.data;
}
