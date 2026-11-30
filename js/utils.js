export const AREAS = {
  'Mente': '#8b7cff',
  'Físico': '#3ecf8e',
  'Social': '#f5a524',
  'Economía': '#4cc9f0',
  'Espiritual': '#f472b6'
};

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
  'septiembre', 'octubre', 'noviembre', 'diciembre'];

const pad = n => String(n).padStart(2, '0');

/* Fechas como texto 'yyyy-MM-dd' en hora local */
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const today = () => ymd(new Date());
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
export const addMonths = (s, n) => { const d = parse(s); return ymd(new Date(d.getFullYear(), d.getMonth() + n, 1)); };
export const weekStart = s => { const d = parse(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return ymd(d); };
export const monthStart = s => s.slice(0, 8) + '01';
export const monthEnd = s => { const d = parse(s); return ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0)); };
export const minDate = (a, b) => (a < b ? a : b);
export const maxDate = (a, b) => (a > b ? a : b);

export const fechaLarga = s => { const d = parse(s); return `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`; };
export const fechaCorta = s => { const d = parse(s); return `${d.getDate()} ${MESES[d.getMonth()].slice(0, 3)}`; };
export const nombreMes = s => { const d = parse(s); return `${MESES[d.getMonth()]} ${d.getFullYear()}`; };
export const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
export const fmt = n => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let toastTimer;
export function toast(msg, type = '') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = 'toast'), 3000);
}

/* ---------- Imágenes ---------- */
/** URL de una imagen guardada en Drive (la carpeta debe estar compartida por enlace) */
export const driveImg = (id, w = 800) => `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${w}`;

/** Reduce una foto a máx. `max` px por lado y la convierte a JPEG. Devuelve { data (base64), mime, preview } */
export async function compressImage(file, max = 1600, quality = 0.82) {
  let bmp;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('No se pudo leer la imagen. Prueba con JPG o PNG.');
  }
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const preview = canvas.toDataURL('image/jpeg', quality);
  return { data: preview.split(',')[1], mime: 'image/jpeg', preview };
}

/** Traduce coordenadas a una dirección corta con OpenStreetMap */
export async function direccionDe(lat, lng) {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=16&accept-language=es`);
    const j = await r.json();
    const a = j.address || {};
    return [a.road || a.neighbourhood || a.suburb, a.city || a.town || a.village || a.municipality, a.state]
      .filter(Boolean).join(', ') || j.display_name || `${lat}, ${lng}`;
  } catch {
    return `${lat}, ${lng}`;
  }
}

/** Pide la ubicación actual del dispositivo y la traduce a una dirección */
export async function ubicacionActual() {
  const pos = await new Promise((resolve, reject) =>
    navigator.geolocation
      ? navigator.geolocation.getCurrentPosition(resolve, () => reject(new Error('No se pudo obtener la ubicación (revisa los permisos)')), { enableHighAccuracy: true, timeout: 15000 })
      : reject(new Error('Tu navegador no soporta ubicación')));
  const lat = +pos.coords.latitude.toFixed(6);
  const lng = +pos.coords.longitude.toFixed(6);
  return { lat, lng, lugar: await direccionDe(lat, lng) };
}

/** Carga un script/CSS externo una sola vez */
const cargados = {};
export function cargarExterno(url) {
  if (cargados[url]) return cargados[url];
  cargados[url] = new Promise((resolve, reject) => {
    const el = url.endsWith('.css') ? Object.assign(document.createElement('link'), { rel: 'stylesheet', href: url })
      : Object.assign(document.createElement('script'), { src: url });
    el.onload = resolve;
    el.onerror = () => reject(new Error('No se pudo cargar ' + url));
    document.head.appendChild(el);
  });
  return cargados[url];
}

/* ---------- Dinero ---------- */
const MXN = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const MXN0 = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
/** Formato de pesos. `corto` quita los centavos */
export const mxn = (n, corto = false) => (corto ? MXN0 : MXN).format(Number(n) || 0);
export const pct = (x, dec = 1) => (x === null || x === undefined || !isFinite(x) ? '—' : `${(x * 100).toFixed(dec)}%`);
export const diasEntre = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
