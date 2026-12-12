import { api } from '../api.js';
import { cartera, esMio, esCredito, fondoDe, MIO } from '../lib/cartera.js';
import {
  esc, toast, today, addDays, addMonths, monthStart, monthEnd, minDate, fechaLarga, fechaCorta,
  nombreMes, cap, mxn, pct, diasEntre
} from '../utils.js';

const TIPOS_INV = ['Crypto', 'Acciones', 'CETES', 'Bonos', 'SOFIPO', 'Otro'];
const TIPO_COLOR = { Crypto: '#f5a524', Acciones: '#7c9cff', CETES: '#3ecf8e', Bonos: '#4cc9f0', SOFIPO: '#b98cff', Otro: '#8a90a2' };

const TIPOS_CUENTA = ['Débito', 'Crédito', 'Efectivo', 'Ahorro', 'Otro'];

const S = {
  movs: [], presupuesto: [], config: {}, inv: [], invMovs: [], vals: [],
  cuentas: [], fondos: [], transf: [],
  ctaEditing: null, fondoEditing: null,
  tab: 'movimientos',
  mes: monthStart(today()),
  tipo: 'gasto',
  editing: null,
  invAccion: null,     // { id, kind: 'aportación' | 'retiro' | 'valuacion' }
  invDetalle: null,
  invEditing: null,
  loaded: false
};
let root;

/* ---------- Datos ---------- */
const num = v => Number(v) || 0;
const d10 = v => String(v || '').slice(0, 10);

async function load() {
  const d = await api('dinero.data');
  S.movs = d.movs.map(normMov);
  S.presupuesto = d.presupuesto.map(p => ({ ...p, limite_mensual: num(p.limite_mensual) }));
  S.config = d.config || {};
  S.inv = d.inversiones.map(i => ({ ...i, activo: i.activo === true || String(i.activo).toLowerCase() === 'true' }));
  S.invMovs = d.invMovs.map(m => ({ ...m, fecha: d10(m.fecha), monto: num(m.monto) }));
  S.vals = d.valuaciones.map(v => ({ ...v, fecha: d10(v.fecha), valor_mxn: num(v.valor_mxn) }));
  S.cuentas = (d.cuentas || []).map(normCuenta);
  S.fondos = (d.fondos || []).map(normFondo);
  if (!S.fondos.some(f => f.id === MIO)) S.fondos.unshift({ id: MIO, nombre: 'Mío', color: '#7c9cff', activo: true });
  S.transf = (d.transferencias || []).map(normTransf);
  S.loaded = true;
}

const bool = v => v === true || String(v).toLowerCase() === 'true';
const normCuenta = c => ({ ...c, saldo_inicial: num(c.saldo_inicial), fecha_inicial: d10(c.fecha_inicial), activo: bool(c.activo) });
const normFondo = f => ({ ...f, activo: bool(f.activo) });
const normTransf = t => ({ ...t, fecha: d10(t.fecha), monto: num(t.monto) });
const normMov = m => ({ ...m, fecha: d10(m.fecha), monto: num(m.monto), fondo_id: fondoDe(m) });
const cuentaPorId = id => S.cuentas.find(c => c.id === id);
const fondoPorId = id => S.fondos.find(f => f.id === (id || MIO));
const nombreCuenta = id => cuentaPorId(id)?.nombre || '';
const nombreFondo = id => fondoPorId(id)?.nombre || 'Mío';
const variosFondos = () => S.fondos.filter(f => f.activo).length > 1;
function ultimaCuenta() { try { return localStorage.getItem('mv_cuenta') || ''; } catch { return ''; } }
function recordarCuenta(id) { try { localStorage.setItem('mv_cuenta', id); } catch { /* sin almacenamiento */ } }
const opcionesCuenta = (sel, { soloActivos = false, vacia = 'Sin cuenta' } = {}) =>
  (vacia ? `<option value="">${vacia}</option>` : '') +
  S.cuentas.filter(c => (c.activo || c.id === sel) && (!soloActivos || !esCredito(c)))
    .map(c => `<option value="${c.id}" ${sel === c.id ? 'selected' : ''}>${esc(c.nombre)} · ${c.tipo}</option>`).join('');
const opcionesFondo = sel => S.fondos.filter(f => f.activo || f.id === sel)
  .map(f => `<option value="${f.id}" ${(sel || MIO) === f.id ? 'selected' : ''}>${esc(f.nombre)}</option>`).join('');
const etiquetaFondo = id => (id && id !== MIO
  ? `<span class="tag" style="--c:${fondoPorId(id)?.color || '#f5a524'}">${esc(nombreFondo(id))}</span>` : '');

function calcularCartera() {
  return cartera({ cuentas: S.cuentas, fondos: S.fondos, movs: S.movs, transferencias: S.transf, inversiones: S.inv, invMovs: S.invMovs, vals: S.vals });
}

const lista = clave => String(S.config[clave] || '').split(',').map(x => x.trim()).filter(Boolean);
function categorias(tipo) {
  const base = lista(tipo === 'gasto' ? 'categorias_gasto' : 'categorias_ingreso');
  const usadas = S.movs.filter(m => m.tipo === tipo).map(m => m.categoria);
  return [...new Set([...base, ...usadas])];
}
const metodos = () => lista('metodos_pago');

/** Movimientos del mes. Por defecto solo los del fondo Mío (los de otros fondos no afectan tus finanzas). */
function delMes(mes = S.mes, todos = false) {
  const a = mes, b = monthEnd(mes);
  return S.movs.filter(m => m.fecha >= a && m.fecha <= b && (todos || esMio(m)));
}
const suma = (list, tipo) => list.filter(m => m.tipo === tipo).reduce((s, m) => s + m.monto, 0);

function gastoPorCategoria(list) {
  const out = {};
  list.filter(m => m.tipo === 'gasto').forEach(m => (out[m.categoria] = (out[m.categoria] || 0) + m.monto));
  return out;
}

/* ---------- Puntaje Economía (telaraña) ---------- */
function puntajeEconomia(mes = S.mes) {
  const list = delMes(mes);
  const gastos = suma(list, 'gasto');
  const ingresos = suma(list, 'ingreso');
  const base = num(S.config.economia_base) || 7;
  const limites = S.presupuesto.filter(p => p.limite_mensual > 0);
  const limTotal = limites.reduce((s, p) => s + p.limite_mensual, 0);
  const esperado = num(S.config.ingreso_esperado_mensual);
  if (!limTotal) return null;

  const porCat = gastoPorCategoria(list);
  const sobregasto = Math.max(0, gastos / limTotal - 1);
  const catsExcedidas = limites.filter(p => (porCat[p.categoria] || 0) > p.limite_mensual);
  const extraIngreso = esperado > 0 ? Math.max(0, ingresos / esperado - 1) : 0;

  const detalle = [
    { txt: 'Base', pts: base },
    { txt: `Sobregasto total ${pct(sobregasto, 0)} (−1 por cada 5%)`, pts: -(sobregasto * 100) / 5 },
    { txt: `${catsExcedidas.length} categoría(s) excedida(s) (−0.5 c/u)`, pts: -0.5 * catsExcedidas.length },
    { txt: esperado > 0 ? `Ingreso ${pct(extraIngreso, 0)} arriba de lo esperado (+1 por cada 5%)` : 'Sin ingreso esperado definido', pts: (extraIngreso * 100) / 5 }
  ];
  const total = Math.max(0, Math.min(10, detalle.reduce((s, x) => s + x.pts, 0)));
  return { total, detalle, catsExcedidas };
}

/* ---------- Inversiones: Modified Dietz ---------- */
const signo = m => (m.tipo === 'retiro' ? -m.monto : m.monto);

/** Rendimiento Modified Dietz entre a y b con valores V0, V1 y flujos (fecha, monto con signo) */
function dietz(a, b, V0, V1, flujos) {
  const T = Math.max(0, diasEntre(a, b));
  const F = flujos.reduce((s, f) => s + f.monto, 0);
  const pond = flujos.reduce((s, f) => s + (T ? diasEntre(f.fecha, b) / T : 1) * f.monto, 0);
  const den = V0 + pond;
  return { r: den > 0 ? (V1 - V0 - F) / den : null, ganancia: V1 - V0 - F, flujos: F };
}

function infoInversion(inv) {
  const movs = S.invMovs.filter(m => m.inversion_id === inv.id).sort((x, y) => x.fecha.localeCompare(y.fecha));
  const vals = S.vals.filter(v => v.inversion_id === inv.id).sort((x, y) => x.fecha.localeCompare(y.fecha));
  const aportado = movs.reduce((s, m) => s + signo(m), 0);
  const ultima = vals[vals.length - 1] || null;

  // Valor actual estimado: última valuación + flujos posteriores
  const valorEn = fecha => {
    const v = [...vals].reverse().find(x => x.fecha <= fecha);
    const desde = v ? v.fecha : '0000-00-00';
    const flujos = movs.filter(m => m.fecha > desde && m.fecha <= fecha).reduce((s, m) => s + signo(m), 0);
    return (v ? v.valor_mxn : 0) + flujos;
  };
  const valor = valorEn(today());

  // Periodos entre valuaciones consecutivas
  const periodos = [];
  vals.forEach((v, i) => {
    const prev = vals[i - 1];
    const a = prev ? prev.fecha : (movs[0]?.fecha && movs[0].fecha <= v.fecha ? movs[0].fecha : v.fecha);
    const flujos = movs.filter(m => (prev ? m.fecha > prev.fecha : true) && m.fecha <= v.fecha)
      .map(m => ({ fecha: m.fecha, monto: signo(m) }));
    const res = dietz(a, v.fecha, prev ? prev.valor_mxn : 0, v.valor_mxn, flujos);
    periodos.push({ desde: a, hasta: v.fecha, V0: prev ? prev.valor_mxn : 0, V1: v.valor_mxn, ...res });
  });

  return { movs, vals, aportado, ultima, valor, ganancia: valor - aportado, periodos, valorEn };
}

/** Rendimiento mensual de todo el portafolio */
function portafolioMensual() {
  const todas = S.inv.map(i => ({ inv: i, info: infoInversion(i) }));
  const fechas = [...S.invMovs.map(m => m.fecha), ...S.vals.map(v => v.fecha)].sort();
  if (!fechas.length) return [];
  const meses = [];
  for (let m = monthStart(fechas[0]); m <= monthStart(today()); m = addMonths(m, 1)) {
    const fin = minDate(monthEnd(m), today());
    const iniAnt = addDays(m, -1);
    const V1 = todas.reduce((s, x) => s + x.info.valorEn(fin), 0);
    const V0 = todas.reduce((s, x) => s + x.info.valorEn(iniAnt), 0);
    const flujos = S.invMovs.filter(x => x.fecha >= m && x.fecha <= fin).map(x => ({ fecha: x.fecha, monto: signo(x) }));
    const conValuacion = S.vals.some(v => v.fecha >= m && v.fecha <= fin);
    const res = dietz(iniAnt, fin, V0, V1, flujos);
    meses.push({ mes: m, V0, V1, ...res, r: conValuacion ? res.r : null, conValuacion });
  }
  return meses;
}

/* ---------- Render ---------- */
export async function render(container) {
  root = container;
  if (!S.loaded) await load();
  draw();
}

function draw() {
  const tabs = { movimientos: 'Movimientos', cartera: 'Cartera', presupuesto: 'Presupuesto', inversiones: 'Inversiones', ajustes: 'Cuentas y ajustes' };
  root.innerHTML = `
    <div class="tabs scroll">${Object.entries(tabs).map(([k, v]) =>
      `<button class="tab ${S.tab === k ? 'active' : ''}" data-tab="${k}">${v}</button>`).join('')}</div>
    <div id="m-body"></div>`;
  root.querySelectorAll('[data-tab]').forEach(b => (b.onclick = () => { S.tab = b.dataset.tab; S.editing = null; draw(); }));
  const body = root.querySelector('#m-body');
  ({ movimientos: drawMovs, cartera: drawCartera, presupuesto: drawPresupuesto, inversiones: drawInversiones, ajustes: drawAjustes })[S.tab](body);
}

function mesNav() {
  const esActual = S.mes === monthStart(today());
  return `<div class="period">
      <button class="icon-btn" data-mes="-1">‹</button>
      <span>${esc(cap(nombreMes(S.mes)))}</span>
      <button class="icon-btn" data-mes="1" ${esActual ? 'disabled' : ''}>›</button>
    </div>`;
}
function bindMesNav(el) {
  el.querySelectorAll('[data-mes]').forEach(b => (b.onclick = () => {
    const n = addMonths(S.mes, Number(b.dataset.mes));
    if (n <= monthStart(today())) { S.mes = n; draw(); }
  }));
}

function recordatorio() {
  const ultima = [...S.movs, ...S.transf].reduce((mx, m) => (m.fecha > mx ? m.fecha : mx), '');
  if (!ultima) return `<div class="banner">👋 Empieza registrando tus gastos e ingresos. La meta es actualizar al menos una vez por semana.</div>`;
  const n = diasEntre(ultima, today());
  if (n <= 7) return '';
  return `<div class="banner warn-banner">⏰ Llevas <b>${n} días</b> sin registrar movimientos (último: ${fechaCorta(ultima)}). Tu meta es actualizar al menos una vez por semana.</div>`;
}

/* ----- Movimientos ----- */
function drawMovs(el) {
  const list = delMes();                       // solo fondo Mío para los totales
  const todos = delMes(S.mes, true);           // todos los fondos para la lista
  const transfMes = S.transf.filter(t => t.fecha >= S.mes && t.fecha <= monthEnd(S.mes));
  const ingresos = suma(list, 'ingreso'), gastos = suma(list, 'gasto');
  const limTotal = S.presupuesto.reduce((s, p) => s + p.limite_mensual, 0);
  const porCat = Object.entries(gastoPorCategoria(list)).sort((a, b) => b[1] - a[1]);
  const maxCat = porCat[0]?.[1] || 1;
  const e = S.editing ? S.movs.find(m => m.id === S.editing) || S.transf.find(t => t.id === S.editing) : null;
  if (e) S.tipo = e.de_cuenta !== undefined ? 'transferencia' : e.tipo;

  const items = [
    ...todos.map(m => ({ ...m, kind: 'mov' })),
    ...transfMes.map(t => ({ ...t, kind: 'transf' }))
  ].sort((a, b) => b.fecha.localeCompare(a.fecha));
  const porFecha = {};
  items.forEach(m => (porFecha[m.fecha] ||= []).push(m));

  el.innerHTML = `
    ${recordatorio()}
    ${!S.cuentas.length ? '<div class="banner">💳 Da de alta tus cuentas en <b>Cuentas y ajustes</b> para llevar el saldo de cada una.</div>' : ''}
    <div class="toolbar">${mesNav()}</div>

    <div class="card">
      <div class="stats">
        <div><strong class="pos">${mxn(ingresos, true)}</strong><span>ingresos</span></div>
        <div><strong class="neg">${mxn(gastos, true)}</strong><span>gastos</span></div>
        <div><strong class="${ingresos - gastos >= 0 ? 'pos' : 'neg'}">${mxn(ingresos - gastos, true)}</strong><span>balance</span></div>
        <div><strong>${limTotal ? pct(gastos / limTotal, 0) : '—'}</strong><span>del presupuesto usado</span></div>
      </div>
      ${variosFondos() ? '<p class="hint">Totales, presupuesto y puntaje solo cuentan tu fondo <b>Mío</b>.</p>' : ''}
    </div>

    ${formMov(e)}

    ${porCat.length ? `
      <div class="card">
        <h3 class="card-title">Gastos por categoría</h3>
        ${porCat.map(([c, v]) => {
          const lim = S.presupuesto.find(p => p.categoria === c)?.limite_mensual || 0;
          const cls = lim ? (v > lim ? 'over' : v > lim * 0.8 ? 'near' : 'ok') : '';
          return `<div class="cat-row ${cls}">
            <span class="cat-name">${esc(c)}</span>
            <div class="bar"><span style="width:${(v / maxCat) * 100}%"></span></div>
            <span class="cat-val">${mxn(v, true)}${lim ? `<small> / ${mxn(lim, true)}</small>` : ''}</span>
          </div>`;
        }).join('')}
      </div>` : ''}

    <h3 class="group">Movimientos del mes</h3>
    ${Object.keys(porFecha).length ? Object.entries(porFecha).map(([f, ms]) => `
      <div class="day-group">
        <div class="day-label">${esc(cap(fechaLarga(f)))}</div>
        <div class="list">${ms.map(m => m.kind === 'transf' ? filaTransf(m) : filaMov(m)).join('')}</div>
      </div>`).join('') : '<p class="muted">Sin movimientos este mes.</p>'}`;

  bindMesNav(el);
  el.querySelectorAll('[data-tipo]').forEach(b => (b.onclick = () => {
    if (e) return;
    S.tipo = b.dataset.tipo;
    draw();
    root.querySelector('#mov-form input[name=monto]')?.focus();
  }));
  el.querySelector('#mov-cancel')?.addEventListener('click', () => { S.editing = null; draw(); });

  const form = el.querySelector('#mov-form');
  form.onsubmit = async ev => {
    ev.preventDefault();
    const fd = Object.fromEntries(new FormData(form));
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      if (S.tipo === 'transferencia') {
        const saved = normTransf(await api('tabla.save', { tabla: 'Transferencias', id: e?.id, datos: fd }));
        const i = S.transf.findIndex(x => x.id === saved.id);
        if (i >= 0) S.transf[i] = saved; else S.transf.push(saved);
        toast(e ? 'Transferencia actualizada' : 'Transferencia registrada', 'ok');
      } else {
        const data = { ...fd, tipo: S.tipo, metodo_pago: nombreCuenta(fd.cuenta_id) };
        if (e) data.id = e.id;
        const m = normMov(await api('dinero.save', data));
        const i = S.movs.findIndex(x => x.id === m.id);
        if (i >= 0) S.movs[i] = m; else S.movs.push(m);
        if (fd.cuenta_id) recordarCuenta(fd.cuenta_id);
        toast(e ? 'Movimiento actualizado' : `${cap(S.tipo)} registrado`, 'ok');
      }
      S.editing = null;
      draw();
      root.querySelector('#mov-form input[name=monto]')?.focus();
    } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
  };

  el.querySelectorAll('[data-edit]').forEach(b => (b.onclick = () => {
    S.editing = b.dataset.edit; draw(); window.scrollTo({ top: 0, behavior: 'smooth' });
  }));
  el.querySelectorAll('[data-del]').forEach(b => (b.onclick = async () => {
    const m = S.movs.find(x => x.id === b.dataset.del);
    if (!confirm(`¿Borrar ${m.tipo} de ${mxn(m.monto)} (${m.categoria})? No se puede deshacer.`)) return;
    try {
      await api('dinero.delete', { id: m.id });
      S.movs = S.movs.filter(x => x.id !== m.id);
      toast('Movimiento borrado', 'ok');
      draw();
    } catch (err) { toast(err.message, 'error'); }
  }));
  el.querySelectorAll('[data-tdel]').forEach(b => (b.onclick = async () => {
    const t = S.transf.find(x => x.id === b.dataset.tdel);
    if (!confirm(`¿Borrar la transferencia de ${mxn(t.monto)}? No se puede deshacer.`)) return;
    try {
      await api('tabla.delete', { tabla: 'Transferencias', id: t.id });
      S.transf = S.transf.filter(x => x.id !== t.id);
      toast('Transferencia borrada', 'ok');
      draw();
    } catch (err) { toast(err.message, 'error'); }
  }));
}

function formMov(e) {
  const tipos = { gasto: 'Gasto', ingreso: 'Ingreso', transferencia: 'Transferencia' };
  const fecha = e?.fecha || minDate(today(), monthEnd(S.mes));
  const head = `
    <div class="form-head">
      <h3 class="card-title">${e ? 'Editar' : 'Registrar'}</h3>
      <div class="seg">${Object.entries(tipos).map(([k, v]) =>
        `<button type="button" class="${S.tipo === k ? 'active' : ''}" data-tipo="${k}" ${e && S.tipo !== k ? 'disabled' : ''}>${v}</button>`).join('')}</div>
    </div>`;
  const acciones = `
    <div class="form-actions">
      ${e ? '<button type="button" class="btn ghost" id="mov-cancel">Cancelar</button>' : ''}
      <button class="btn primary" type="submit">${e ? 'Guardar cambios' : `Agregar ${tipos[S.tipo].toLowerCase()}`}</button>
    </div>`;

  if (S.tipo === 'transferencia') {
    return `
      <form class="card form" id="mov-form">
        ${head}
        <div class="row">
          <label>Monto<input name="monto" type="number" step="0.01" min="0.01" inputmode="decimal" required placeholder="0.00" value="${e ? e.monto : ''}" class="big-input"></label>
          <label>Fecha<input name="fecha" type="date" required max="${today()}" value="${fecha}"></label>
        </div>
        <div class="transfer-box">
          <div class="row">
            <label>De la cuenta<select name="de_cuenta" required>${opcionesCuenta(e?.de_cuenta || ultimaCuenta(), { vacia: '' })}</select></label>
            ${variosFondos() ? `<label>Del fondo<select name="de_fondo">${opcionesFondo(e?.de_fondo)}</select></label>` : `<input type="hidden" name="de_fondo" value="${MIO}">`}
          </div>
          <div class="transfer-arrow">↓</div>
          <div class="row">
            <label>A la cuenta<select name="a_cuenta" required>${opcionesCuenta(e?.a_cuenta, { vacia: '' })}</select></label>
            ${variosFondos() ? `<label>Al fondo<select name="a_fondo">${opcionesFondo(e?.a_fondo)}</select></label>` : `<input type="hidden" name="a_fondo" value="${MIO}">`}
          </div>
        </div>
        <label>Nota<input name="nota" maxlength="140" placeholder="Ej. pago de tarjeta, cambio de banco" value="${esc(e?.nota || '')}"></label>
        <p class="hint">Mueve dinero entre cuentas o entre fondos. No cuenta como gasto ni como ingreso. Para pagar una tarjeta de crédito: de tu cuenta de débito a la tarjeta.</p>
        ${acciones}
      </form>`;
  }
  return `
    <form class="card form" id="mov-form">
      ${head}
      <div class="row">
        <label>Monto<input name="monto" type="number" step="0.01" min="0.01" inputmode="decimal" required placeholder="0.00" value="${e ? e.monto : ''}" class="big-input"></label>
        <label>Categoría<select name="categoria" required>${categorias(S.tipo).map(c =>
          `<option ${e?.categoria === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
      </div>
      <div class="row">
        <label>${S.tipo === 'gasto' ? 'Pagado con' : 'Entró a'}<select name="cuenta_id">${opcionesCuenta(e ? e.cuenta_id : ultimaCuenta())}</select></label>
        ${variosFondos() ? `<label>Fondo<select name="fondo_id">${opcionesFondo(e?.fondo_id)}</select></label>` : `<input type="hidden" name="fondo_id" value="${MIO}">`}
        <label>Fecha<input name="fecha" type="date" required max="${today()}" value="${fecha}"></label>
      </div>
      <label>Descripción<input name="descripcion" maxlength="140" placeholder="Opcional: ¿en qué?" value="${esc(e?.descripcion || '')}"></label>
      ${acciones}
    </form>`;
}

function filaMov(m) {
  return `
    <div class="mov">
      <div class="mov-main">
        <strong>${esc(m.categoria)} ${etiquetaFondo(m.fondo_id)}</strong>
        <span class="muted small">${[m.descripcion, nombreCuenta(m.cuenta_id) || m.metodo_pago].filter(Boolean).map(esc).join(' · ')}</span>
      </div>
      <span class="mov-monto ${m.tipo === 'gasto' ? 'neg' : 'pos'}">${m.tipo === 'gasto' ? '−' : '+'}${mxn(m.monto)}</span>
      <button class="icon-btn small" data-edit="${m.id}" title="Editar">✎</button>
      <button class="icon-btn small" data-del="${m.id}" title="Borrar">✕</button>
    </div>`;
}

function filaTransf(t) {
  const lado = (c, f) => `${esc(nombreCuenta(c) || '¿?')}${variosFondos() ? ` <small class="muted">(${esc(nombreFondo(f))})</small>` : ''}`;
  return `
    <div class="mov transf">
      <div class="mov-main">
        <strong>↔ Transferencia</strong>
        <span class="muted small">${lado(t.de_cuenta, t.de_fondo)} → ${lado(t.a_cuenta, t.a_fondo)}${t.nota ? ' · ' + esc(t.nota) : ''}</span>
      </div>
      <span class="mov-monto">${mxn(t.monto)}</span>
      <button class="icon-btn small" data-edit="${t.id}" title="Editar">✎</button>
      <button class="icon-btn small" data-tdel="${t.id}" title="Borrar">✕</button>
    </div>`;
}

/* ----- Cartera ----- */
function drawCartera(el) {
  const c = calcularCartera();
  const fondos = c.fondos.filter(f => f.fondo.activo || Math.abs(f.total) > 0.005);
  const total = fondos.reduce((s, f) => s + f.total, 0);
  const liquido = fondos.reduce((s, f) => s + f.liquido, 0);
  const deuda = fondos.reduce((s, f) => s + f.deuda, 0);
  const invertido = fondos.reduce((s, f) => s + f.invertido, 0);

  el.innerHTML = `
    <div class="card">
      <div class="stats">
        <div><strong>${mxn(total, true)}</strong><span>total administrado</span></div>
        <div><strong class="liq-txt">${mxn(liquido, true)}</strong><span>líquido en cuentas</span></div>
        <div><strong class="inv-txt">${mxn(invertido, true)}</strong><span>invertido</span></div>
        <div><strong class="${deuda > 0 ? 'neg' : ''}">${mxn(deuda, true)}</strong><span>deuda en tarjetas</span></div>
      </div>
      <div class="mood-legend"><span><i class="leg-liq"></i>Líquido</span><span><i class="leg-inv"></i>Invertido</span><span><i class="leg-deuda"></i>Deuda</span></div>
    </div>

    <div class="fondo-grid">${fondos.map(f => tarjetaFondo(f)).join('')}</div>

    <div class="card">
      <h3 class="card-title">Saldo por cuenta</h3>
      ${c.cuentas.filter(x => x.cuenta.activo || Math.abs(x.total) > 0.005).map(x => `
        <div class="cta-row">
          <div class="cta-main">
            <strong>${esc(x.cuenta.nombre)}</strong>
            <span class="muted small">${x.cuenta.tipo}${x.porFondo.length > 1 || (x.porFondo[0] && x.porFondo[0].fondo.id !== MIO)
              ? ' · ' + x.porFondo.map(p => `${esc(p.fondo.nombre)} ${mxn(p.monto, true)}`).join(' · ') : ''}</span>
          </div>
          <b class="${esCredito(x.cuenta) ? (x.total > 0 ? 'neg' : '') : x.total < 0 ? 'neg' : ''}">
            ${esCredito(x.cuenta) ? (x.total > 0 ? `debes ${mxn(x.total)}` : x.total < 0 ? `a favor ${mxn(-x.total)}` : mxn(0)) : mxn(x.total)}</b>
        </div>`).join('') || '<p class="muted">Agrega tus cuentas en Cuentas y ajustes.</p>'}
      <p class="hint">El saldo parte del saldo inicial de cada cuenta y suma los movimientos desde su fecha inicial.</p>
    </div>`;
}

function tarjetaFondo(f) {
  const base = Math.max(f.liquido + f.invertido, 0.01);
  const pctLiq = Math.max(0, f.liquido) / base * 100;
  return `
    <div class="card fondo-card" style="--c:${f.fondo.color || '#7c9cff'}">
      <div class="fondo-head">
        <div><span class="dot-c"></span> <b>${esc(f.fondo.nombre)}</b></div>
        <strong class="${f.total < 0 ? 'neg' : ''}">${mxn(f.total, true)}</strong>
      </div>
      <div class="comp-bar">
        ${f.liquido > 0 ? `<span class="seg-liq" style="width:${pctLiq}%" title="Líquido ${mxn(f.liquido)}"></span>` : ''}
        ${f.invs.filter(x => x.valor > 0).map(x => `<span class="seg-inv" style="width:${x.valor / base * 100}%;--t:${TIPO_COLOR[x.inv.tipo] || '#b98cff'}" title="${esc(x.inv.instrumento)} ${mxn(x.valor)}"></span>`).join('')}
      </div>
      <div class="fondo-cols">
        <div>
          <div class="muted small">Líquido <b class="liq-txt">${mxn(f.liquido, true)}</b></div>
          ${f.porCuenta.filter(x => !esCredito(x.cuenta)).map(x => `<div class="fondo-line"><span>${esc(x.cuenta.nombre)}</span><span>${mxn(x.monto, true)}</span></div>`).join('')}
          ${f.deuda > 0 ? `<div class="muted small" style="margin-top:6px">Deuda <b class="neg">${mxn(f.deuda, true)}</b></div>
            ${f.porCuenta.filter(x => esCredito(x.cuenta) && x.monto > 0).map(x => `<div class="fondo-line"><span>${esc(x.cuenta.nombre)}</span><span class="neg">−${mxn(x.monto, true)}</span></div>`).join('')}` : ''}
        </div>
        <div>
          <div class="muted small">Invertido <b class="inv-txt">${mxn(f.invertido, true)}</b></div>
          ${f.invs.map(x => `<div class="fondo-line"><span><i class="dot-c" style="background:${TIPO_COLOR[x.inv.tipo]}"></i> ${esc(x.inv.instrumento)}</span><span>${mxn(x.valor, true)}</span></div>`).join('') || '<div class="muted small">Sin inversiones</div>'}
        </div>
      </div>
      ${f.liquido + f.invertido > 0 ? `<p class="hint">${pct(f.invertido / (f.liquido + f.invertido), 0)} invertido</p>` : ''}
    </div>`;
}

/* ----- Presupuesto ----- */
function drawPresupuesto(el) {
  const list = delMes();
  const porCat = gastoPorCategoria(list);
  const lim = Object.fromEntries(S.presupuesto.map(p => [p.categoria, p.limite_mensual]));
  const cats = categorias('gasto');
  const gastos = suma(list, 'gasto'), ingresos = suma(list, 'ingreso');
  const limTotal = Object.values(lim).reduce((s, v) => s + v, 0);
  const esperado = num(S.config.ingreso_esperado_mensual);
  const p = puntajeEconomia();

  el.innerHTML = `
    <div class="toolbar">${mesNav()}</div>

    <div class="card score-card">
      ${p ? `
        <div class="score" style="--p:${p.total / 10}"><span>${p.total.toFixed(1)}</span><small>/10</small></div>
        <div class="score-detail">
          <h3 class="card-title">Puntaje Economía</h3>
          ${p.detalle.map(d => `<div class="score-line"><span>${esc(d.txt)}</span><b class="${d.pts < 0 ? 'neg' : d.pts > 0 && d.txt !== 'Base' ? 'pos' : ''}">${d.txt === 'Base' ? d.pts.toFixed(1) : (d.pts >= 0 ? '+' : '') + d.pts.toFixed(1)}</b></div>`).join('')}
          <p class="hint">Este puntaje alimentará el área Economía de la telaraña.</p>
        </div>` : `<p class="muted">Define límites por categoría abajo para calcular tu puntaje de Economía.</p>`}
    </div>

    <div class="card">
      <div class="stats">
        <div><strong>${mxn(gastos, true)}</strong><span>gastado</span></div>
        <div><strong>${limTotal ? mxn(limTotal, true) : '—'}</strong><span>presupuesto total</span></div>
        <div><strong class="${limTotal && gastos > limTotal ? 'neg' : 'pos'}">${limTotal ? mxn(limTotal - gastos, true) : '—'}</strong><span>disponible</span></div>
        <div><strong>${mxn(ingresos, true)}</strong><span>ingresos de ${mxn(esperado, true)} esperados</span></div>
      </div>
    </div>

    <form class="card" id="esperado-form">
      <h3 class="card-title">Ingreso esperado mensual</h3>
      <div class="add-row">
        <input class="inline-input" name="valor" type="number" min="0" step="0.01" inputmode="decimal" value="${esperado || ''}" placeholder="0.00">
        <button class="btn" type="submit">Guardar</button>
      </div>
      <p class="hint">Si en el mes ganas más de esto, tu puntaje de Economía sube.</p>
    </form>

    <form class="card" id="pres-form">
      <h3 class="card-title">Límite mensual por categoría</h3>
      <div class="budget">
        ${cats.map(c => {
          const g = porCat[c] || 0, l = lim[c] || 0;
          const r = l ? g / l : 0;
          const cls = l ? (r > 1 ? 'over' : r > 0.8 ? 'near' : 'ok') : '';
          return `<div class="budget-row ${cls}">
            <span class="cat-name">${esc(c)}</span>
            <input name="${esc(c)}" type="number" min="0" step="1" inputmode="numeric" value="${l || ''}" placeholder="Sin límite">
            <div class="budget-bar">
              <div class="bar"><span style="width:${Math.min(1, r) * 100}%"></span></div>
              <small>${mxn(g, true)}${l ? ` · ${pct(r, 0)}` : ''}</small>
            </div>
          </div>`;
        }).join('')}
      </div>
      <div class="form-actions"><button class="btn primary" type="submit">Guardar presupuesto</button></div>
    </form>`;

  bindMesNav(el);
  el.querySelector('#esperado-form').onsubmit = async ev => {
    ev.preventDefault();
    const v = num(new FormData(ev.target).get('valor'));
    try {
      await api('config.set', { clave: 'ingreso_esperado_mensual', valor: v });
      S.config.ingreso_esperado_mensual = v;
      toast('Ingreso esperado guardado', 'ok');
      draw();
    } catch (err) { toast(err.message, 'error'); }
  };
  el.querySelector('#pres-form').onsubmit = async ev => {
    ev.preventDefault();
    const items = [...ev.target.querySelectorAll('input[type=number]')]
      .map(i => ({ categoria: i.name, limite_mensual: num(i.value) }))
      .filter(x => x.limite_mensual > 0);
    const btn = ev.target.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const saved = await api('presupuesto.save', { items });
      S.presupuesto = saved.map(p => ({ ...p, limite_mensual: num(p.limite_mensual) }));
      toast('Presupuesto guardado', 'ok');
      draw();
    } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
  };
}

/* ----- Inversiones ----- */
function drawInversiones(el) {
  const activas = S.inv.filter(i => i.activo);
  const archivadas = S.inv.filter(i => !i.activo);
  const infos = new Map(S.inv.map(i => [i.id, infoInversion(i)]));
  const valor = activas.reduce((s, i) => s + infos.get(i.id).valor, 0);
  const aportado = activas.reduce((s, i) => s + infos.get(i.id).aportado, 0);
  const meses = portafolioMensual();
  const conR = meses.filter(m => m.r !== null);
  const twr = conR.length ? conR.reduce((p, m) => p * (1 + m.r), 1) - 1 : null;
  const mesActual = monthStart(today());
  const sinValuar = activas.filter(i => !S.vals.some(v => v.inversion_id === i.id && v.fecha >= mesActual));

  const porTipo = {};
  activas.forEach(i => (porTipo[i.tipo] = (porTipo[i.tipo] || 0) + Math.max(0, infos.get(i.id).valor)));

  el.innerHTML = `
    ${activas.length && sinValuar.length ? `<div class="banner warn-banner">📈 Falta registrar la valuación de este mes de: <b>${sinValuar.map(i => esc(i.instrumento)).join(', ')}</b>.</div>` : ''}

    <div class="card">
      <div class="stats">
        <div><strong>${mxn(valor, true)}</strong><span>valor actual (estimado)</span></div>
        <div><strong>${mxn(aportado, true)}</strong><span>aportado neto</span></div>
        <div><strong class="${valor - aportado >= 0 ? 'pos' : 'neg'}">${mxn(valor - aportado, true)}</strong><span>ganancia acumulada</span></div>
        <div><strong class="${twr === null ? '' : twr >= 0 ? 'pos' : 'neg'}">${pct(twr)}</strong><span>rendimiento acumulado (TWR)</span></div>
      </div>
      ${valor > 0 ? `
        <div class="alloc">${Object.entries(porTipo).filter(([, v]) => v > 0).map(([t, v]) =>
          `<span style="width:${(v / valor) * 100}%;background:${TIPO_COLOR[t]}" title="${t}: ${mxn(v, true)}"></span>`).join('')}</div>
        <div class="mood-legend">${Object.entries(porTipo).filter(([, v]) => v > 0).map(([t, v]) =>
          `<span><i style="background:${TIPO_COLOR[t]}"></i>${t} ${pct(v / valor, 0)}</span>`).join('')}</div>` : ''}
    </div>

    <div class="list">${activas.map(i => invCard(i, infos.get(i.id))).join('') || '<p class="muted">Agrega tu primer instrumento abajo.</p>'}</div>

    ${meses.length ? `
      <div class="card">
        <h3 class="card-title">Rendimiento mensual del portafolio</h3>
        <div class="table-wrap"><table class="tbl">
          <thead><tr><th>Mes</th><th>Valor inicial</th><th>Flujos netos</th><th>Valor final</th><th>Ganancia</th><th>Rend. (Dietz)</th></tr></thead>
          <tbody>${[...meses].reverse().map(m => `
            <tr><td>${esc(cap(nombreMes(m.mes)))}</td><td>${mxn(m.V0, true)}</td><td>${mxn(m.flujos, true)}</td>
            <td>${mxn(m.V1, true)}</td><td class="${m.ganancia >= 0 ? 'pos' : 'neg'}">${m.conValuacion ? mxn(m.ganancia, true) : '—'}</td>
            <td class="${m.r === null ? '' : m.r >= 0 ? 'pos' : 'neg'}">${m.conValuacion ? pct(m.r, 2) : '<span class="muted">sin valuación</span>'}</td></tr>`).join('')}
          </tbody></table></div>
        <p class="hint">El rendimiento usa el método Modified Dietz: descuenta las aportaciones y retiros ponderados por los días que estuvieron invertidos. Solo se calcula en meses con al menos una valuación.</p>
      </div>` : ''}

    <form class="card form" id="inv-form">
      <h3 class="card-title">${S.invEditing ? 'Editar instrumento' : 'Nuevo instrumento'}</h3>
      ${(() => { const x = S.inv.find(i => i.id === S.invEditing); return `
      <div class="row">
        <label>Nombre<input name="instrumento" required maxlength="60" placeholder="Ej. CETES 28 días, Bitcoin, VOO" value="${esc(x?.instrumento || '')}"></label>
        <label>Tipo<select name="tipo">${TIPOS_INV.map(t => `<option ${x?.tipo === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      </div>
      <div class="row">
        <label>Plataforma<input name="plataforma" maxlength="60" placeholder="Ej. Cetesdirecto, GBM, Bitso, Nu, Klar" value="${esc(x?.plataforma || '')}"></label>
        <label>Fondo (de quién es)<select name="fondo_id">${opcionesFondo(x?.fondo_id)}</select></label>
      </div>
      <div class="form-actions">
        ${x ? '<button type="button" class="btn ghost" id="inv-cancel">Cancelar</button>' : ''}
        <button class="btn primary" type="submit">${x ? 'Guardar' : 'Agregar instrumento'}</button>
      </div>`; })()}
    </form>

    ${archivadas.length ? `<h3 class="group">Archivadas</h3><div class="list">${archivadas.map(i => `
      <div class="mov"><div class="mov-main"><strong>${esc(i.instrumento)}</strong><span class="muted small">${esc(i.tipo)} · ${mxn(infos.get(i.id).valor, true)}</span></div>
      <button class="btn small ghost" data-arch="${i.id}">Reactivar</button></div>`).join('')}</div>` : ''}`;

  bindInversiones(el);
}

function invCard(i, info) {
  const ult = info.periodos[info.periodos.length - 1];
  const acc = S.invAccion?.id === i.id ? S.invAccion.kind : null;
  const abierto = S.invDetalle === i.id;
  return `
    <div class="inv-card" style="--c:${TIPO_COLOR[i.tipo]}">
      <div class="inv-head">
        <div>
          <strong>${esc(i.instrumento)}</strong>
          <div class="habit-meta"><span class="tag">${esc(i.tipo)}</span>${i.plataforma ? `<span>${esc(i.plataforma)}</span>` : ''}${etiquetaFondo(i.fondo_id)}</div>
        </div>
        <div class="inv-valor">
          <strong>${mxn(info.valor, true)}</strong>
          <span class="muted small">${info.ultima ? `valuado ${fechaCorta(info.ultima.fecha)}` : 'sin valuación'}</span>
        </div>
      </div>
      <div class="inv-nums">
        <span>Aportado <b>${mxn(info.aportado, true)}</b></span>
        <span>Ganancia <b class="${info.ganancia >= 0 ? 'pos' : 'neg'}">${mxn(info.ganancia, true)}</b>
          ${info.aportado > 0 ? `<small class="${info.ganancia >= 0 ? 'pos' : 'neg'}">(${pct(info.ganancia / info.aportado)})</small>` : ''}</span>
        <span>Último periodo <b class="${ult?.r >= 0 ? 'pos' : ult ? 'neg' : ''}">${ult ? pct(ult.r, 2) : '—'}</b></span>
      </div>
      <div class="inv-actions">
        <button class="btn small" data-acc="aportación" data-id="${i.id}">+ Aportación</button>
        <button class="btn small" data-acc="retiro" data-id="${i.id}">− Retiro</button>
        <button class="btn small primary" data-acc="valuacion" data-id="${i.id}">Valuar</button>
        <button class="btn small ghost" data-det="${i.id}">${abierto ? 'Ocultar' : 'Detalle'}</button>
      </div>
      ${acc ? `
        <form class="inv-accion" data-accform="${i.id}">
          <label>${acc === 'valuacion' ? 'Valor actual total (MXN)' : `Monto de la ${acc}`}
            <input name="monto" type="number" step="0.01" min="0" inputmode="decimal" required autofocus placeholder="0.00"></label>
          <label>Fecha<input name="fecha" type="date" required max="${today()}" value="${today()}"></label>
          ${acc === 'valuacion' ? '' : `<label>${acc === 'retiro' ? 'Entra a la cuenta' : 'Sale de la cuenta'}
            <select name="cuenta_id">${opcionesCuenta('', { soloActivos: true, vacia: 'Ninguna (dinero externo)' })}</select></label>`}
          <div class="form-actions">
            <button type="button" class="btn ghost small" data-accclose>Cancelar</button>
            <button class="btn primary small" type="submit">Guardar</button>
          </div>
        </form>` : ''}
      ${abierto ? detalleInv(i, info) : ''}
    </div>`;
}

function detalleInv(i, info) {
  const hist = [
    ...info.movs.map(m => ({ fecha: m.fecha, txt: (m.tipo === 'retiro' ? 'Retiro' : 'Aportación') + (m.cuenta_id ? (m.tipo === 'retiro' ? ' → ' : ' ← ') + nombreCuenta(m.cuenta_id) : ''), monto: signo(m), id: m.id, kind: 'mov' })),
    ...info.vals.map(v => ({ fecha: v.fecha, txt: 'Valuación', monto: v.valor_mxn, id: v.id, kind: 'val' }))
  ].sort((a, b) => b.fecha.localeCompare(a.fecha));
  return `
    <div class="inv-detalle">
      ${info.periodos.length ? `
        <div class="table-wrap"><table class="tbl">
          <thead><tr><th>Periodo</th><th>Valor inicial</th><th>Flujos</th><th>Valor final</th><th>Ganancia</th><th>Rend.</th></tr></thead>
          <tbody>${[...info.periodos].reverse().map(p => `
            <tr><td>${fechaCorta(p.desde)} → ${fechaCorta(p.hasta)}</td><td>${mxn(p.V0, true)}</td><td>${mxn(p.flujos, true)}</td>
            <td>${mxn(p.V1, true)}</td><td class="${p.ganancia >= 0 ? 'pos' : 'neg'}">${mxn(p.ganancia)}</td>
            <td class="${p.r >= 0 ? 'pos' : 'neg'}">${pct(p.r, 2)}</td></tr>`).join('')}
          </tbody></table></div>` : '<p class="muted small">Registra una valuación para ver rendimientos.</p>'}
      <div class="hist-list">${hist.map(h => `
        <div class="hist-row">
          <span class="muted small">${fechaCorta(h.fecha)}</span>
          <span class="hist-title">${h.txt}</span>
          <b class="${h.kind === 'val' ? '' : h.monto >= 0 ? 'pos' : 'neg'}">${h.kind === 'val' ? '' : h.monto >= 0 ? '+' : '−'}${mxn(Math.abs(h.monto))}</b>
          <button class="icon-btn small" data-hdel="${h.kind}:${h.id}" title="Borrar">✕</button>
        </div>`).join('')}
      </div>
      <div class="form-actions">
        <button class="btn small ghost" data-iedit="${i.id}">Editar datos</button>
        <button class="btn small ghost" data-arch="${i.id}">Archivar</button>
      </div>
    </div>`;
}

function bindInversiones(el) {
  el.querySelectorAll('[data-acc]').forEach(b => (b.onclick = () => {
    const same = S.invAccion?.id === b.dataset.id && S.invAccion.kind === b.dataset.acc;
    S.invAccion = same ? null : { id: b.dataset.id, kind: b.dataset.acc };
    draw();
    root.querySelector('[data-accform] input[name=monto]')?.focus();
  }));
  el.querySelectorAll('[data-accclose]').forEach(b => (b.onclick = () => { S.invAccion = null; draw(); }));
  el.querySelectorAll('[data-accform]').forEach(f => (f.onsubmit = async ev => {
    ev.preventDefault();
    const fd = Object.fromEntries(new FormData(f));
    const { id, kind } = S.invAccion;
    f.querySelector('[type=submit]').disabled = true;
    try {
      if (kind === 'valuacion') {
        const v = await api('inv.val.save', { inversion_id: id, fecha: fd.fecha, valor_mxn: fd.monto });
        S.vals = S.vals.filter(x => x.id !== v.id);
        S.vals.push({ ...v, fecha: d10(v.fecha), valor_mxn: num(v.valor_mxn) });
      } else {
        const m = await api('inv.mov.save', { inversion_id: id, fecha: fd.fecha, tipo: kind, monto: fd.monto, cuenta_id: fd.cuenta_id || '' });
        S.invMovs.push({ ...m, fecha: d10(m.fecha), monto: num(m.monto) });
      }
      S.invAccion = null;
      toast('Guardado', 'ok');
      draw();
    } catch (err) { toast(err.message, 'error'); f.querySelector('[type=submit]').disabled = false; }
  }));
  el.querySelectorAll('[data-det]').forEach(b => (b.onclick = () => { S.invDetalle = S.invDetalle === b.dataset.det ? null : b.dataset.det; draw(); }));
  el.querySelectorAll('[data-hdel]').forEach(b => (b.onclick = async () => {
    const [kind, id] = b.dataset.hdel.split(':');
    if (!confirm('¿Borrar este registro? No se puede deshacer.')) return;
    try {
      await api(kind === 'val' ? 'inv.val.delete' : 'inv.mov.delete', { id });
      if (kind === 'val') S.vals = S.vals.filter(x => x.id !== id); else S.invMovs = S.invMovs.filter(x => x.id !== id);
      toast('Registro borrado', 'ok');
      draw();
    } catch (err) { toast(err.message, 'error'); }
  }));
  el.querySelectorAll('[data-arch]').forEach(b => (b.onclick = async () => {
    const i = S.inv.find(x => x.id === b.dataset.arch);
    try {
      const saved = await api('inv.archivar', { id: i.id, activo: !i.activo });
      i.activo = saved.activo === true || String(saved.activo).toLowerCase() === 'true';
      toast(i.activo ? 'Instrumento reactivado' : 'Instrumento archivado', 'ok');
      draw();
    } catch (err) { toast(err.message, 'error'); }
  }));
  el.querySelectorAll('[data-iedit]').forEach(b => (b.onclick = () => {
    S.invEditing = b.dataset.iedit; draw();
    root.querySelector('#inv-form')?.scrollIntoView({ behavior: 'smooth' });
  }));
  el.querySelector('#inv-cancel')?.addEventListener('click', () => { S.invEditing = null; draw(); });
  el.querySelector('#inv-form').onsubmit = async ev => {
    ev.preventDefault();
    const data = Object.fromEntries(new FormData(ev.target));
    if (S.invEditing) data.id = S.invEditing;
    try {
      const saved = await api('inv.save', data);
      const x = { ...saved, activo: saved.activo === true || String(saved.activo).toLowerCase() === 'true' };
      const k = S.inv.findIndex(i => i.id === x.id);
      if (k >= 0) S.inv[k] = x; else S.inv.push(x);
      S.invEditing = null;
      toast('Instrumento guardado', 'ok');
      draw();
    } catch (err) { toast(err.message, 'error'); }
  };
}

/* ----- Cuentas y ajustes ----- */
function drawAjustes(el) {
  const ce = S.ctaEditing ? cuentaPorId(S.ctaEditing) : null;
  const fe = S.fondoEditing ? fondoPorId(S.fondoEditing) : null;
  const campos = [['categorias_gasto', 'Categorías de gasto'], ['categorias_ingreso', 'Categorías de ingreso']];

  el.innerHTML = `
    <div class="card">
      <h3 class="card-title">Cuentas e instrumentos</h3>
      <div class="list">${S.cuentas.map(c => `
        <div class="mov ${c.activo ? '' : 'archived'}">
          <div class="mov-main"><strong>${esc(c.nombre)}</strong>
            <span class="muted small">${c.tipo} · saldo inicial ${mxn(c.saldo_inicial)}${esCredito(c) ? ' (deuda)' : ''} al ${fechaCorta(c.fecha_inicial)}${c.activo ? '' : ' · archivada'}</span></div>
          <button class="icon-btn small" data-cedit="${c.id}" title="Editar">✎</button>
          <button class="btn small ghost" data-carch="${c.id}">${c.activo ? 'Archivar' : 'Reactivar'}</button>
        </div>`).join('') || '<p class="muted">Aún no tienes cuentas.</p>'}
      </div>
      <form class="form sub-form" id="cta-form">
        <h4>${ce ? 'Editar cuenta' : 'Agregar cuenta'}</h4>
        <div class="row">
          <label>Nombre<input name="nombre" required maxlength="50" placeholder="Ej. BBVA Débito, Efectivo, Nu Ahorro" value="${esc(ce?.nombre || '')}"></label>
          <label>Tipo<select name="tipo">${TIPOS_CUENTA.map(t => `<option ${(ce?.tipo || 'Débito') === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        </div>
        <div class="row">
          <label>Saldo inicial<input name="saldo_inicial" type="number" step="0.01" inputmode="decimal" value="${ce ? ce.saldo_inicial : ''}" placeholder="0.00"></label>
          <label>Al día<input name="fecha_inicial" type="date" max="${today()}" value="${ce?.fecha_inicial || today()}"></label>
        </div>
        <p class="hint">En tarjetas de crédito el saldo es lo que <b>debes</b>. Los movimientos anteriores a la fecha ya están incluidos en este saldo; solo se suman los de esa fecha en adelante.</p>
        <div class="form-actions">
          ${ce ? '<button type="button" class="btn ghost" id="cta-cancel">Cancelar</button>' : ''}
          <button class="btn primary" type="submit">${ce ? 'Guardar cuenta' : 'Agregar cuenta'}</button>
        </div>
      </form>
    </div>

    <div class="card">
      <h3 class="card-title">Fondos</h3>
      <p class="hint" style="margin-top:-6px">Un fondo indica de quién es el dinero. Tus movimientos van a <b>Mío</b>; el dinero que administras de otras personas va en su propio fondo y no afecta tu presupuesto ni tu puntaje.</p>
      <div class="list" style="margin-top:10px">${S.fondos.map(f => `
        <div class="mov ${f.activo ? '' : 'archived'}">
          <span class="dot-c" style="--c:${f.color}"></span>
          <div class="mov-main"><strong>${esc(f.nombre)}</strong>${f.id === MIO ? '<span class="muted small">Fondo personal</span>' : ''}</div>
          <button class="icon-btn small" data-fedit="${f.id}" title="Editar">✎</button>
          ${f.id === MIO ? '' : `<button class="btn small ghost" data-farch="${f.id}">${f.activo ? 'Archivar' : 'Reactivar'}</button>`}
        </div>`).join('')}
      </div>
      <form class="form sub-form" id="fondo-form">
        <h4>${fe ? 'Editar fondo' : 'Agregar fondo'}</h4>
        <div class="row">
          <label>Nombre<input name="nombre" required maxlength="40" placeholder="Ej. Fondo Cornelio" value="${esc(fe?.nombre || '')}"></label>
          <label>Color<input name="color" type="color" value="${fe?.color || '#f5a524'}" class="color-input"></label>
        </div>
        ${fe ? '' : `
        <div class="row">
          <label>Saldo inicial (opcional)<input name="saldo" type="number" step="0.01" min="0" inputmode="decimal" placeholder="0.00"></label>
          <label>¿En qué cuenta está?<select name="cuenta_id">${opcionesCuenta(ultimaCuenta(), { soloActivos: true, vacia: 'Elige una cuenta' })}</select></label>
        </div>
        <p class="hint">El saldo inicial se registra como un ingreso de ese fondo en la cuenta que elijas. Si ese dinero está invertido, asigna el fondo a la inversión en la pestaña Inversiones.</p>`}
        <div class="form-actions">
          ${fe ? '<button type="button" class="btn ghost" id="fondo-cancel">Cancelar</button>' : ''}
          <button class="btn primary" type="submit">${fe ? 'Guardar fondo' : 'Agregar fondo'}</button>
        </div>
      </form>
    </div>

    ${campos.map(([k, t]) => `
    <form class="card form" data-cfg="${k}">
      <h3 class="card-title">${t}</h3>
      <textarea name="valor" rows="${Math.max(4, lista(k).length + 1)}" class="list-input">${esc(lista(k).join('\n'))}</textarea>
      <p class="hint">Una por línea. Cambiar el nombre aquí no modifica los movimientos que ya registraste.</p>
      <div class="form-actions"><button class="btn primary" type="submit">Guardar</button></div>
    </form>`).join('')}`;

  // Cuentas
  el.querySelector('#cta-form').onsubmit = async ev => {
    ev.preventDefault();
    const datos = { ...Object.fromEntries(new FormData(ev.target)), activo: ce ? ce.activo : true };
    try {
      const saved = normCuenta(await api('tabla.save', { tabla: 'Cuentas', id: ce?.id, datos }));
      const i = S.cuentas.findIndex(x => x.id === saved.id);
      if (i >= 0) S.cuentas[i] = saved; else S.cuentas.push(saved);
      S.ctaEditing = null;
      toast('Cuenta guardada', 'ok');
      draw();
    } catch (err) { toast(err.message, 'error'); }
  };
  el.querySelector('#cta-cancel')?.addEventListener('click', () => { S.ctaEditing = null; draw(); });
  el.querySelectorAll('[data-cedit]').forEach(b => (b.onclick = () => { S.ctaEditing = b.dataset.cedit; draw(); el.querySelector('#cta-form')?.scrollIntoView({ behavior: 'smooth' }); }));
  el.querySelectorAll('[data-carch]').forEach(b => (b.onclick = async () => {
    const c = cuentaPorId(b.dataset.carch);
    try {
      const saved = normCuenta(await api('tabla.save', { tabla: 'Cuentas', id: c.id, datos: { ...c, activo: !c.activo } }));
      Object.assign(c, saved);
      draw();
    } catch (err) { toast(err.message, 'error'); }
  }));

  // Fondos
  el.querySelector('#fondo-form').onsubmit = async ev => {
    ev.preventDefault();
    const fd = Object.fromEntries(new FormData(ev.target));
    const saldo = num(fd.saldo);
    if (!fe && saldo > 0 && !fd.cuenta_id) return toast('Elige en qué cuenta está el saldo inicial', 'error');
    try {
      const saved = normFondo(await api('tabla.save', { tabla: 'Fondos', id: fe?.id, datos: { nombre: fd.nombre, color: fd.color, activo: fe ? fe.activo : true } }));
      const i = S.fondos.findIndex(x => x.id === saved.id);
      if (i >= 0) S.fondos[i] = saved; else S.fondos.push(saved);
      if (!fe && saldo > 0) {
        const m = normMov(await api('dinero.save', {
          tipo: 'ingreso', categoria: 'Saldo inicial', monto: saldo, fecha: today(),
          cuenta_id: fd.cuenta_id, fondo_id: saved.id, descripcion: `Saldo inicial de ${saved.nombre}`, metodo_pago: nombreCuenta(fd.cuenta_id)
        }));
        S.movs.push(m);
      }
      S.fondoEditing = null;
      toast('Fondo guardado', 'ok');
      draw();
    } catch (err) { toast(err.message, 'error'); }
  };
  el.querySelector('#fondo-cancel')?.addEventListener('click', () => { S.fondoEditing = null; draw(); });
  el.querySelectorAll('[data-fedit]').forEach(b => (b.onclick = () => { S.fondoEditing = b.dataset.fedit; draw(); el.querySelector('#fondo-form')?.scrollIntoView({ behavior: 'smooth' }); }));
  el.querySelectorAll('[data-farch]').forEach(b => (b.onclick = async () => {
    const f = fondoPorId(b.dataset.farch);
    try {
      const saved = normFondo(await api('tabla.save', { tabla: 'Fondos', id: f.id, datos: { ...f, activo: !f.activo } }));
      Object.assign(f, saved);
      draw();
    } catch (err) { toast(err.message, 'error'); }
  }));

  // Categorías
  el.querySelectorAll('[data-cfg]').forEach(f => (f.onsubmit = async ev => {
    ev.preventDefault();
    const valor = f.valor.value.split('\n').map(x => x.trim().replace(/,/g, ' ')).filter(Boolean).join(', ');
    try {
      await api('config.set', { clave: f.dataset.cfg, valor });
      S.config[f.dataset.cfg] = valor;
      toast('Guardado', 'ok');
    } catch (err) { toast(err.message, 'error'); }
  }));
}
