import { api } from '../api.js';
import {
  esc, toast, today, addDays, addMonths, monthStart, monthEnd, minDate, fechaLarga, fechaCorta,
  nombreMes, cap, mxn, pct, diasEntre
} from '../utils.js';

const TIPOS_INV = ['Crypto', 'Acciones', 'CETES', 'Bonos', 'SOFIPO', 'Otro'];
const TIPO_COLOR = { Crypto: '#f5a524', Acciones: '#7c9cff', CETES: '#3ecf8e', Bonos: '#4cc9f0', SOFIPO: '#b98cff', Otro: '#8a90a2' };

const S = {
  movs: [], presupuesto: [], config: {}, inv: [], invMovs: [], vals: [],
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
  S.movs = d.movs.map(m => ({ ...m, fecha: d10(m.fecha), monto: num(m.monto) }));
  S.presupuesto = d.presupuesto.map(p => ({ ...p, limite_mensual: num(p.limite_mensual) }));
  S.config = d.config || {};
  S.inv = d.inversiones.map(i => ({ ...i, activo: i.activo === true || String(i.activo).toLowerCase() === 'true' }));
  S.invMovs = d.invMovs.map(m => ({ ...m, fecha: d10(m.fecha), monto: num(m.monto) }));
  S.vals = d.valuaciones.map(v => ({ ...v, fecha: d10(v.fecha), valor_mxn: num(v.valor_mxn) }));
  S.loaded = true;
}

const lista = clave => String(S.config[clave] || '').split(',').map(x => x.trim()).filter(Boolean);
function categorias(tipo) {
  const base = lista(tipo === 'gasto' ? 'categorias_gasto' : 'categorias_ingreso');
  const usadas = S.movs.filter(m => m.tipo === tipo).map(m => m.categoria);
  return [...new Set([...base, ...usadas])];
}
const metodos = () => lista('metodos_pago');

function delMes(mes = S.mes) {
  const a = mes, b = monthEnd(mes);
  return S.movs.filter(m => m.fecha >= a && m.fecha <= b);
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
  const tabs = { movimientos: 'Movimientos', presupuesto: 'Presupuesto', inversiones: 'Inversiones', ajustes: 'Ajustes' };
  root.innerHTML = `
    <div class="tabs scroll">${Object.entries(tabs).map(([k, v]) =>
      `<button class="tab ${S.tab === k ? 'active' : ''}" data-tab="${k}">${v}</button>`).join('')}</div>
    <div id="m-body"></div>`;
  root.querySelectorAll('[data-tab]').forEach(b => (b.onclick = () => { S.tab = b.dataset.tab; S.editing = null; draw(); }));
  const body = root.querySelector('#m-body');
  ({ movimientos: drawMovs, presupuesto: drawPresupuesto, inversiones: drawInversiones, ajustes: drawAjustes })[S.tab](body);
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
  const ultima = S.movs.reduce((mx, m) => (m.fecha > mx ? m.fecha : mx), '');
  if (!ultima) return `<div class="banner">👋 Empieza registrando tus gastos e ingresos. La meta es actualizar al menos una vez por semana.</div>`;
  const n = diasEntre(ultima, today());
  if (n <= 7) return '';
  return `<div class="banner warn-banner">⏰ Llevas <b>${n} días</b> sin registrar movimientos (último: ${fechaCorta(ultima)}). Tu meta es actualizar al menos una vez por semana.</div>`;
}

/* ----- Movimientos ----- */
function drawMovs(el) {
  const list = delMes();
  const ingresos = suma(list, 'ingreso'), gastos = suma(list, 'gasto');
  const limTotal = S.presupuesto.reduce((s, p) => s + p.limite_mensual, 0);
  const porCat = Object.entries(gastoPorCategoria(list)).sort((a, b) => b[1] - a[1]);
  const maxCat = porCat[0]?.[1] || 1;
  const e = S.editing ? S.movs.find(m => m.id === S.editing) : null;
  if (e) S.tipo = e.tipo;

  const porFecha = {};
  [...list].sort((a, b) => b.fecha.localeCompare(a.fecha)).forEach(m => (porFecha[m.fecha] ||= []).push(m));

  el.innerHTML = `
    ${recordatorio()}
    <div class="toolbar">${mesNav()}</div>

    <div class="card">
      <div class="stats">
        <div><strong class="pos">${mxn(ingresos, true)}</strong><span>ingresos</span></div>
        <div><strong class="neg">${mxn(gastos, true)}</strong><span>gastos</span></div>
        <div><strong class="${ingresos - gastos >= 0 ? 'pos' : 'neg'}">${mxn(ingresos - gastos, true)}</strong><span>balance</span></div>
        <div><strong>${limTotal ? pct(gastos / limTotal, 0) : '—'}</strong><span>del presupuesto usado</span></div>
      </div>
    </div>

    <form class="card form" id="mov-form">
      <div class="form-head">
        <h3 class="card-title">${e ? 'Editar movimiento' : 'Registrar movimiento'}</h3>
        <div class="seg">
          <button type="button" class="${S.tipo === 'gasto' ? 'active' : ''}" data-tipo="gasto">Gasto</button>
          <button type="button" class="${S.tipo === 'ingreso' ? 'active' : ''}" data-tipo="ingreso">Ingreso</button>
        </div>
      </div>
      <div class="row">
        <label>Monto
          <input name="monto" type="number" step="0.01" min="0.01" inputmode="decimal" required placeholder="0.00" value="${e ? e.monto : ''}" class="big-input">
        </label>
        <label>Categoría
          <select name="categoria" required>${categorias(S.tipo).map(c =>
            `<option ${e?.categoria === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        </label>
      </div>
      <div class="row">
        <label>Método
          <select name="metodo_pago"><option value="">—</option>${metodos().map(c =>
            `<option ${e?.metodo_pago === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        </label>
        <label>Fecha
          <input name="fecha" type="date" required max="${today()}" value="${e?.fecha || minDate(today(), monthEnd(S.mes))}">
        </label>
      </div>
      <label>Descripción
        <input name="descripcion" maxlength="140" placeholder="Opcional: ¿en qué?" value="${esc(e?.descripcion || '')}">
      </label>
      <div class="form-actions">
        ${e ? '<button type="button" class="btn ghost" id="mov-cancel">Cancelar</button>' : ''}
        <button class="btn primary" type="submit">${e ? 'Guardar cambios' : `Agregar ${S.tipo}`}</button>
      </div>
    </form>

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
        <div class="list">${ms.map(m => `
          <div class="mov">
            <div class="mov-main">
              <strong>${esc(m.categoria)}</strong>
              <span class="muted small">${[m.descripcion, m.metodo_pago].filter(Boolean).map(esc).join(' · ')}</span>
            </div>
            <span class="mov-monto ${m.tipo === 'gasto' ? 'neg' : 'pos'}">${m.tipo === 'gasto' ? '−' : '+'}${mxn(m.monto)}</span>
            <button class="icon-btn small" data-edit="${m.id}" title="Editar">✎</button>
            <button class="icon-btn small" data-del="${m.id}" title="Borrar">✕</button>
          </div>`).join('')}
        </div>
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
    const data = { ...Object.fromEntries(new FormData(form)), tipo: S.tipo };
    if (e) data.id = e.id;
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const saved = await api('dinero.save', data);
      const m = { ...saved, fecha: d10(saved.fecha), monto: num(saved.monto) };
      const i = S.movs.findIndex(x => x.id === m.id);
      if (i >= 0) S.movs[i] = m; else S.movs.push(m);
      S.editing = null;
      toast(e ? 'Movimiento actualizado' : `${cap(S.tipo)} registrado`, 'ok');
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
      <label>Plataforma<input name="plataforma" maxlength="60" placeholder="Ej. Cetesdirecto, GBM, Bitso, Nu, Klar" value="${esc(x?.plataforma || '')}"></label>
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
          <div class="habit-meta"><span class="tag">${esc(i.tipo)}</span>${i.plataforma ? `<span>${esc(i.plataforma)}</span>` : ''}</div>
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
    ...info.movs.map(m => ({ fecha: m.fecha, txt: m.tipo === 'retiro' ? 'Retiro' : 'Aportación', monto: signo(m), id: m.id, kind: 'mov' })),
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
        const m = await api('inv.mov.save', { inversion_id: id, fecha: fd.fecha, tipo: kind, monto: fd.monto });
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

/* ----- Ajustes ----- */
function drawAjustes(el) {
  const campos = [
    ['categorias_gasto', 'Categorías de gasto'],
    ['categorias_ingreso', 'Categorías de ingreso'],
    ['metodos_pago', 'Métodos de pago']
  ];
  el.innerHTML = campos.map(([k, t]) => `
    <form class="card form" data-cfg="${k}">
      <h3 class="card-title">${t}</h3>
      <textarea name="valor" rows="${Math.max(4, lista(k).length + 1)}" class="list-input">${esc(lista(k).join('\n'))}</textarea>
      <p class="hint">Una por línea. Cambiar el nombre aquí no modifica los movimientos que ya registraste.</p>
      <div class="form-actions"><button class="btn primary" type="submit">Guardar</button></div>
    </form>`).join('');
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
