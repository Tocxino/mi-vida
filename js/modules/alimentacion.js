import { api } from '../api.js';
import { esc, toast, today, addDays, fechaLarga, fechaCorta, cap, parse } from '../utils.js';

const COMIDAS = { desayuno: '🌅 Desayuno', comida: '🍲 Comida', cena: '🌙 Cena', snack: '🍎 Snacks' };
const MACROS = [
  { k: 'proteina', label: 'Proteína', short: 'P', color: '#7c9cff', kcal: 4 },
  { k: 'carbos', label: 'Carbohidratos', short: 'C', color: '#f5c542', kcal: 4 },
  { k: 'grasa', label: 'Grasa', short: 'G', color: '#f472b6', kcal: 9 }
];

const S = {
  cat: [], regs: [], metas: { kcal: 0, proteina: 0, carbos: 0, grasa: 0 },
  fecha: today(), tab: 'hoy',
  panel: null,        // comida con el panel de agregar abierto
  sel: null,          // alimento del catálogo seleccionado
  nuevo: false,       // formulario de alimento nuevo
  catEditing: null,
  rango: 7,
  loaded: false
};
let root;

/* ---------- Datos ---------- */
const n = v => Number(v) || 0;
const r1 = v => Math.round(v * 10) / 10;
const fmtN = v => (Number.isInteger(r1(v)) ? String(r1(v)) : r1(v).toFixed(1));

async function load() {
  const d = await api('alim.data', { desde: addDays(today(), -120) });
  S.cat = d.catalogo.map(normCat);
  S.regs = d.registros.map(normReg);
  S.metas = d.metas;
  S.loaded = true;
}
const normCat = a => ({ ...a, kcal: n(a.kcal), proteina: n(a.proteina), carbos: n(a.carbos), grasa: n(a.grasa) });
const normReg = r => ({ ...normCat(r), fecha: String(r.fecha).slice(0, 10), porciones: n(r.porciones) || 1 });

const delDia = f => S.regs.filter(r => r.fecha === f);
function totales(list) {
  return list.reduce((t, r) => ({ kcal: t.kcal + r.kcal, proteina: t.proteina + r.proteina, carbos: t.carbos + r.carbos, grasa: t.grasa + r.grasa }),
    { kcal: 0, proteina: 0, carbos: 0, grasa: 0 });
}
const porPorcion = (a, p) => ({ kcal: a.kcal * p, proteina: a.proteina * p, carbos: a.carbos * p, grasa: a.grasa * p });
const sinAcentos = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function buscarCatalogo(q) {
  const t = sinAcentos(q.trim());
  if (!t) {
    // Sin búsqueda: los más usados
    const uso = {};
    S.regs.forEach(r => r.alimento_id && (uso[r.alimento_id] = (uso[r.alimento_id] || 0) + 1));
    return [...S.cat].sort((a, b) => (uso[b.id] || 0) - (uso[a.id] || 0) || a.alimento.localeCompare(b.alimento)).slice(0, 8);
  }
  return S.cat.filter(a => sinAcentos(a.alimento).includes(t)).slice(0, 12);
}

async function agregar(items) {
  const saved = await api('alim.add', { items });
  saved.forEach(r => S.regs.push(normReg(r)));
}

/* ---------- Render ---------- */
export async function render(container) {
  root = container;
  if (!S.loaded) await load();
  draw();
}

function draw() {
  const tabs = { hoy: 'Hoy', catalogo: 'Mis alimentos', resumen: 'Resumen' };
  root.innerHTML = `
    <div class="tabs">${Object.entries(tabs).map(([k, v]) =>
      `<button class="tab ${S.tab === k ? 'active' : ''}" data-tab="${k}">${v}</button>`).join('')}</div>
    <div id="a-body"></div>`;
  root.querySelectorAll('[data-tab]').forEach(b => (b.onclick = () => { S.tab = b.dataset.tab; S.panel = null; draw(); }));
  const body = root.querySelector('#a-body');
  ({ hoy: drawHoy, catalogo: drawCatalogo, resumen: drawResumen })[S.tab](body);
}

function macroBars(t) {
  return MACROS.map(m => {
    const meta = n(S.metas[m.k]);
    const p = meta ? Math.min(1, t[m.k] / meta) : 0;
    return `<div class="macro" style="--c:${m.color}">
      <div class="macro-head"><span>${m.label}</span><b>${fmtN(t[m.k])}${meta ? ` / ${meta}` : ''} g</b></div>
      <div class="bar"><span style="width:${meta ? p * 100 : 0}%"></span></div>
    </div>`;
  }).join('');
}

/* ----- Hoy ----- */
function drawHoy(el) {
  const esHoy = S.fecha === today();
  const dia = delDia(S.fecha);
  const t = totales(dia);
  const meta = n(S.metas.kcal);
  const ayer = delDia(addDays(S.fecha, -1));

  el.innerHTML = `
    <div class="daynav">
      <button class="icon-btn" data-d="-1" aria-label="Día anterior">‹</button>
      <div class="daynav-label">
        <strong>${esHoy ? 'Hoy' : esc(cap(fechaLarga(S.fecha)))}</strong>
        <span class="muted">${esHoy ? esc(fechaLarga(S.fecha)) : '<button class="link" id="to-today">Volver a hoy</button>'}</span>
      </div>
      <button class="icon-btn" data-d="1" aria-label="Día siguiente" ${esHoy ? 'disabled' : ''}>›</button>
    </div>

    <div class="card kcal-card">
      <div class="kcal-ring ${meta && t.kcal > meta ? 'over' : ''}" style="--p:${meta ? Math.min(1, t.kcal / meta) : 0}">
        <strong>${Math.round(t.kcal)}</strong><span>${meta ? `de ${meta} kcal` : 'kcal'}</span>
      </div>
      <div class="macros">
        ${macroBars(t)}
        <p class="hint">${meta ? (t.kcal <= meta ? `Te quedan <b>${Math.round(meta - t.kcal)} kcal</b>` : `<b>${Math.round(t.kcal - meta)} kcal</b> arriba de tu meta`) : 'Define tus metas en la pestaña Resumen.'}</p>
      </div>
    </div>

    ${Object.entries(COMIDAS).map(([c, titulo]) => {
      const items = dia.filter(r => r.comida === c);
      const tc = totales(items);
      const ayerC = ayer.filter(r => r.comida === c);
      return `
        <div class="meal card">
          <div class="meal-head">
            <h3>${titulo} <span class="muted">${items.length ? `· ${Math.round(tc.kcal)} kcal` : ''}</span></h3>
            <div class="meal-actions">
              ${ayerC.length && !items.length ? `<button class="btn small ghost" data-copy="${c}">Copiar de ayer</button>` : ''}
              <button class="btn small ${S.panel === c ? '' : 'primary'}" data-panel="${c}">${S.panel === c ? 'Cerrar' : '+ Agregar'}</button>
            </div>
          </div>
          ${items.length ? `<div class="food-list">${items.map(foodRow).join('')}</div>` : ''}
          ${S.panel === c ? panel(c) : ''}
        </div>`;
    }).join('')}`;

  el.querySelectorAll('[data-d]').forEach(b => (b.onclick = () => {
    const f = addDays(S.fecha, Number(b.dataset.d));
    if (f <= today()) { S.fecha = f; S.panel = null; draw(); }
  }));
  el.querySelector('#to-today')?.addEventListener('click', () => { S.fecha = today(); draw(); });
  el.querySelectorAll('[data-panel]').forEach(b => (b.onclick = () => {
    S.panel = S.panel === b.dataset.panel ? null : b.dataset.panel;
    S.sel = null; S.nuevo = false;
    draw();
    root.querySelector('#a-search')?.focus();
  }));
  el.querySelectorAll('[data-copy]').forEach(b => (b.onclick = async () => {
    const c = b.dataset.copy;
    b.disabled = true;
    try {
      await agregar(ayer.filter(r => r.comida === c).map(r => ({
        fecha: S.fecha, comida: c, alimento_id: r.alimento_id, alimento: r.alimento, porcion: r.porcion,
        porciones: r.porciones, kcal: r.kcal, proteina: r.proteina, carbos: r.carbos, grasa: r.grasa
      })));
      toast('Copiado de ayer', 'ok');
      draw();
    } catch (e) { toast(e.message, 'error'); b.disabled = false; }
  }));
  el.querySelectorAll('[data-del]').forEach(b => (b.onclick = async () => {
    const id = b.dataset.del;
    const prev = S.regs;
    S.regs = S.regs.filter(r => r.id !== id);
    draw();
    try { await api('alim.delete', { id }); }
    catch (e) { S.regs = prev; draw(); toast(e.message, 'error'); }
  }));
  el.querySelectorAll('[data-porc]').forEach(inp => (inp.onchange = async () => {
    const r = S.regs.find(x => x.id === inp.dataset.porc);
    const nuevas = n(inp.value);
    if (nuevas <= 0) { inp.value = r.porciones; return; }
    const factor = nuevas / r.porciones;
    const upd = { ...r, porciones: nuevas, kcal: r.kcal * factor, proteina: r.proteina * factor, carbos: r.carbos * factor, grasa: r.grasa * factor };
    try {
      const [saved] = await api('alim.add', { items: [upd] });
      Object.assign(r, normReg(saved));
      draw();
    } catch (e) { toast(e.message, 'error'); inp.value = r.porciones; }
  }));
  if (S.panel) bindPanel(el);
}

function foodRow(r) {
  return `
    <div class="food">
      <div class="food-main">
        <span class="food-name">${esc(r.alimento)}</span>
        <span class="muted small">${MACROS.map(m => `${m.short} ${fmtN(r[m.k])}`).join(' · ')}</span>
      </div>
      <label class="porc" title="Porciones de ${esc(r.porcion || '1 porción')}">
        <input type="number" min="0.05" step="any" value="${r.porciones}" data-porc="${r.id}">
        <span class="muted small">× ${esc(r.porcion || 'porción')}</span>
      </label>
      <b class="food-kcal">${Math.round(r.kcal)}</b>
      <button class="icon-btn small" data-del="${r.id}" title="Quitar">✕</button>
    </div>`;
}

function panel(c) {
  if (S.nuevo) {
    return `
      <form class="add-panel form" id="a-nuevo">
        <div class="row">
          <label>Alimento<input name="alimento" required maxlength="80" placeholder="Ej. Tacos de pastor"></label>
          <label>Porción<input name="porcion" maxlength="30" placeholder="Ej. 1 pieza, 100 g" value="1 porción"></label>
        </div>
        <div class="row four">
          <label>kcal<input name="kcal" type="number" min="0" step="any" inputmode="decimal" required></label>
          <label>Proteína (g)<input name="proteina" type="number" min="0" step="any" inputmode="decimal" value="0"></label>
          <label>Carbos (g)<input name="carbos" type="number" min="0" step="any" inputmode="decimal" value="0"></label>
          <label>Grasa (g)<input name="grasa" type="number" min="0" step="any" inputmode="decimal" value="0"></label>
        </div>
        <div class="row">
          <label>Porciones<input name="porciones" type="number" min="0.05" step="any" value="1"></label>
          <label class="check-label"><input type="checkbox" name="guardar" checked> Guardar en mis alimentos</label>
        </div>
        <div class="form-actions">
          <button type="button" class="btn ghost small" id="a-volver">Volver a buscar</button>
          <button class="btn primary small" type="submit">Agregar</button>
        </div>
      </form>`;
  }
  if (S.sel) {
    const a = S.sel;
    return `
      <form class="add-panel" id="a-sel">
        <div class="sel-head">
          <div><b>${esc(a.alimento)}</b><div class="muted small">Por ${esc(a.porcion)}: ${fmtN(a.kcal)} kcal · ${MACROS.map(m => `${m.short} ${fmtN(a[m.k])}`).join(' · ')}</div></div>
          <button type="button" class="link" id="a-volver">Cambiar</button>
        </div>
        <div class="add-row">
          <label class="porc big">Porciones <input name="porciones" type="number" min="0.05" step="any" value="1" autofocus></label>
          <span class="muted" id="a-prev">${Math.round(a.kcal)} kcal</span>
          <button class="btn primary" type="submit">Agregar</button>
        </div>
      </form>`;
  }
  return `
    <div class="add-panel">
      <input id="a-search" class="search full" type="search" placeholder="Buscar en mis alimentos…" autocomplete="off">
      <div id="a-results" class="results">${resultados('')}</div>
      <button class="link" id="a-new">＋ Alimento nuevo</button>
    </div>`;
}

function resultados(q) {
  const list = buscarCatalogo(q);
  if (!list.length) return `<p class="muted small">${S.cat.length ? 'Sin coincidencias.' : 'Tu catálogo está vacío.'} Usa “Alimento nuevo”.</p>`;
  return list.map(a => `
    <button class="result" data-pick="${a.id}">
      <span>${esc(a.alimento)} <span class="muted small">· ${esc(a.porcion)}</span></span>
      <b>${Math.round(a.kcal)} kcal</b>
    </button>`).join('');
}

function bindPanel(el) {
  const bindPicks = () => el.querySelectorAll('[data-pick]').forEach(b => (b.onclick = () => {
    S.sel = S.cat.find(a => a.id === b.dataset.pick); draw();
    root.querySelector('#a-sel input[name=porciones]')?.select();
  }));
  const search = el.querySelector('#a-search');
  if (search) {
    search.oninput = () => { el.querySelector('#a-results').innerHTML = resultados(search.value); bindPicks(); };
    bindPicks();
  }
  el.querySelector('#a-new')?.addEventListener('click', () => { S.nuevo = true; draw(); root.querySelector('#a-nuevo input')?.focus(); });
  el.querySelector('#a-volver')?.addEventListener('click', () => { S.nuevo = false; S.sel = null; draw(); });

  const fSel = el.querySelector('#a-sel');
  if (fSel) {
    const inp = fSel.querySelector('input[name=porciones]');
    inp.oninput = () => (fSel.querySelector('#a-prev').textContent = `${Math.round(S.sel.kcal * n(inp.value))} kcal`);
    fSel.onsubmit = async ev => {
      ev.preventDefault();
      const p = n(inp.value);
      if (p <= 0) return;
      const a = S.sel;
      fSel.querySelector('[type=submit]').disabled = true;
      try {
        await agregar([{ fecha: S.fecha, comida: S.panel, alimento_id: a.id, alimento: a.alimento, porcion: a.porcion, porciones: p, ...porPorcion(a, p) }]);
        S.sel = null;
        toast(`${a.alimento} agregado`, 'ok');
        draw();
        root.querySelector('#a-search')?.focus();
      } catch (e) { toast(e.message, 'error'); fSel.querySelector('[type=submit]').disabled = false; }
    };
  }

  const fNew = el.querySelector('#a-nuevo');
  if (fNew) fNew.onsubmit = async ev => {
    ev.preventDefault();
    const d = Object.fromEntries(new FormData(fNew));
    const p = n(d.porciones) || 1;
    fNew.querySelector('[type=submit]').disabled = true;
    try {
      let base = normCat({ alimento: d.alimento, porcion: d.porcion || '1 porción', kcal: d.kcal, proteina: d.proteina, carbos: d.carbos, grasa: d.grasa });
      if (d.guardar) {
        base = normCat(await api('alim.cat.save', base));
        S.cat.push(base);
      }
      await agregar([{ fecha: S.fecha, comida: S.panel, alimento_id: base.id || '', alimento: base.alimento, porcion: base.porcion, porciones: p, ...porPorcion(base, p) }]);
      S.nuevo = false;
      toast(`${base.alimento} agregado`, 'ok');
      draw();
    } catch (e) { toast(e.message, 'error'); fNew.querySelector('[type=submit]').disabled = false; }
  };
}

/* ----- Catálogo ----- */
function drawCatalogo(el) {
  const e = S.catEditing ? S.cat.find(a => a.id === S.catEditing) : null;
  el.innerHTML = `
    <form class="card form" id="cat-form">
      <h3 class="card-title">${e ? 'Editar alimento' : 'Agregar alimento'}</h3>
      ${e ? '' : `
        <div class="off">
          <div class="add-row">
            <input id="off-q" class="search" placeholder="Buscar producto en Open Food Facts (ej. yogurt griego)">
            <button type="button" class="btn small" id="off-go">Buscar</button>
          </div>
          <div id="off-res" class="results"></div>
        </div>`}
      <div class="row">
        <label>Alimento<input name="alimento" required maxlength="80" value="${esc(e?.alimento || '')}" placeholder="Ej. Huevo"></label>
        <label>Porción<input name="porcion" maxlength="30" value="${esc(e?.porcion || '')}" placeholder="Ej. 1 pieza, 100 g, 1 taza"></label>
      </div>
      <div class="row four">
        <label>kcal<input name="kcal" type="number" min="0" step="any" inputmode="decimal" required value="${e?.kcal ?? ''}"></label>
        <label>Proteína (g)<input name="proteina" type="number" min="0" step="any" inputmode="decimal" value="${e?.proteina ?? 0}"></label>
        <label>Carbos (g)<input name="carbos" type="number" min="0" step="any" inputmode="decimal" value="${e?.carbos ?? 0}"></label>
        <label>Grasa (g)<input name="grasa" type="number" min="0" step="any" inputmode="decimal" value="${e?.grasa ?? 0}"></label>
      </div>
      <p class="hint">Los valores son por una porción. Editar un alimento no cambia lo que ya registraste en días anteriores.</p>
      <div class="form-actions">
        ${e ? '<button type="button" class="btn ghost" id="cat-cancel">Cancelar</button>' : ''}
        <button class="btn primary" type="submit">${e ? 'Guardar cambios' : 'Agregar al catálogo'}</button>
      </div>
    </form>

    <div class="toolbar"><input id="cat-q" class="search" type="search" placeholder="Filtrar mis alimentos…"></div>
    <div class="list" id="cat-list">${catList('')}</div>`;

  const form = el.querySelector('#cat-form');
  form.onsubmit = async ev => {
    ev.preventDefault();
    const d = Object.fromEntries(new FormData(form));
    if (e) d.id = e.id;
    try {
      const saved = normCat(await api('alim.cat.save', d));
      const i = S.cat.findIndex(a => a.id === saved.id);
      if (i >= 0) S.cat[i] = saved; else S.cat.push(saved);
      S.catEditing = null;
      toast('Alimento guardado', 'ok');
      draw();
    } catch (err) { toast(err.message, 'error'); }
  };
  el.querySelector('#cat-cancel')?.addEventListener('click', () => { S.catEditing = null; draw(); });

  const q = el.querySelector('#cat-q');
  const bindList = () => {
    el.querySelectorAll('[data-cedit]').forEach(b => (b.onclick = () => { S.catEditing = b.dataset.cedit; draw(); window.scrollTo({ top: 0, behavior: 'smooth' }); }));
    el.querySelectorAll('[data-cdel]').forEach(b => (b.onclick = async () => {
      const a = S.cat.find(x => x.id === b.dataset.cdel);
      if (!confirm(`¿Quitar "${a.alimento}" de tu catálogo? Lo que ya registraste se conserva.`)) return;
      try { await api('alim.cat.delete', { id: a.id }); S.cat = S.cat.filter(x => x.id !== a.id); draw(); }
      catch (err) { toast(err.message, 'error'); }
    }));
  };
  q.oninput = () => { el.querySelector('#cat-list').innerHTML = catList(q.value); bindList(); };
  bindList();

  // Open Food Facts
  const go = el.querySelector('#off-go');
  if (go) {
    const offQ = el.querySelector('#off-q');
    const buscar = async () => {
      const term = offQ.value.trim();
      if (!term) return;
      const res = el.querySelector('#off-res');
      res.innerHTML = '<p class="muted small"><span class="spinner small"></span> Buscando…</p>';
      try {
        const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(term)}&search_simple=1&action=process&json=1&page_size=12&fields=product_name,brands,nutriments`;
        const j = await (await fetch(url)).json();
        const prods = (j.products || []).filter(p => p.product_name && p.nutriments?.['energy-kcal_100g'] !== undefined);
        res.innerHTML = prods.length ? prods.map((p, i) => `
          <button type="button" class="result" data-off="${i}">
            <span>${esc(p.product_name)} <span class="muted small">${esc(p.brands || '')}</span></span>
            <b>${Math.round(p.nutriments['energy-kcal_100g'])} kcal/100 g</b>
          </button>`).join('') : '<p class="muted small">Sin resultados. Captura los datos a mano.</p>';
        res.querySelectorAll('[data-off]').forEach(b => (b.onclick = () => {
          const p = prods[Number(b.dataset.off)], nu = p.nutriments;
          form.alimento.value = [p.product_name, p.brands?.split(',')[0]].filter(Boolean).join(' – ').slice(0, 80);
          form.porcion.value = '100 g';
          form.kcal.value = r1(n(nu['energy-kcal_100g']));
          form.proteina.value = r1(n(nu.proteins_100g));
          form.carbos.value = r1(n(nu.carbohydrates_100g));
          form.grasa.value = r1(n(nu.fat_100g));
          res.innerHTML = '<p class="hint">Datos cargados por 100 g. Ajusta la porción si quieres (ej. 1 pieza) y guarda.</p>';
        }));
      } catch {
        res.innerHTML = '<p class="muted small">No se pudo consultar Open Food Facts. Captura los datos a mano.</p>';
      }
    };
    go.onclick = buscar;
    offQ.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); buscar(); } };
  }
}

function catList(q) {
  const t = sinAcentos(q.trim());
  const list = S.cat.filter(a => !t || sinAcentos(a.alimento).includes(t)).sort((a, b) => a.alimento.localeCompare(b.alimento));
  if (!list.length) return '<p class="muted">Aún no tienes alimentos guardados.</p>';
  return list.map(a => `
    <div class="mov">
      <div class="mov-main"><strong>${esc(a.alimento)}</strong>
        <span class="muted small">${esc(a.porcion)} · ${MACROS.map(m => `${m.short} ${fmtN(a[m.k])} g`).join(' · ')}</span></div>
      <b>${Math.round(a.kcal)} kcal</b>
      <button class="icon-btn small" data-cedit="${a.id}" title="Editar">✎</button>
      <button class="icon-btn small" data-cdel="${a.id}" title="Quitar">✕</button>
    </div>`).join('');
}

/* ----- Resumen ----- */
function drawResumen(el) {
  const hoy = today();
  const dias = [];
  for (let i = S.rango - 1; i >= 0; i--) {
    const f = addDays(hoy, -i);
    const list = delDia(f);
    dias.push({ f, n: list.length, ...totales(list) });
  }
  const conDatos = dias.filter(d => d.n);
  const prom = k => (conDatos.length ? conDatos.reduce((s, d) => s + d[k], 0) / conDatos.length : 0);
  const meta = n(S.metas.kcal);
  const maxK = Math.max(meta * 1.15, ...dias.map(d => d.kcal), 1);
  const kcalMacros = MACROS.reduce((s, m) => s + prom(m.k) * m.kcal, 0);

  el.innerHTML = `
    <div class="toolbar">
      <div class="seg">
        <button class="${S.rango === 7 ? 'active' : ''}" data-r="7">7 días</button>
        <button class="${S.rango === 30 ? 'active' : ''}" data-r="30">30 días</button>
      </div>
    </div>

    <div class="card">
      <div class="stats">
        <div><strong>${conDatos.length}/${S.rango}</strong><span>días registrados</span></div>
        <div><strong>${conDatos.length ? Math.round(prom('kcal')) : '—'}</strong><span>kcal promedio por día</span></div>
        ${MACROS.map(m => `<div><strong>${conDatos.length ? fmtN(prom(m.k)) + ' g' : '—'}</strong><span>${m.label.toLowerCase()} promedio</span></div>`).join('')}
      </div>
      ${kcalMacros > 0 ? `
        <div class="alloc">${MACROS.map(m => `<span style="width:${(prom(m.k) * m.kcal / kcalMacros) * 100}%;background:${m.color}"></span>`).join('')}</div>
        <div class="mood-legend">${MACROS.map(m => `<span><i style="background:${m.color}"></i>${m.label} ${Math.round(prom(m.k) * m.kcal / kcalMacros * 100)}% de las kcal</span>`).join('')}</div>` : ''}
    </div>

    <div class="card">
      <h3 class="card-title">Calorías por día</h3>
      <div class="kcal-chart ${S.rango === 30 ? 'dense' : ''}">
        <div class="kbars">
          ${meta ? `<div class="meta-line" style="bottom:${(meta / maxK) * 100}%"><span>meta ${meta}</span></div>` : ''}
          ${dias.map(d => `<div class="kcol" title="${fechaCorta(d.f)}: ${Math.round(d.kcal)} kcal">
            <div class="kbar ${meta && d.kcal > meta ? 'over' : ''}" style="height:${(d.kcal / maxK) * 100}%"></div></div>`).join('')}
        </div>
        <div class="klabels">${dias.map(d => `<span>${S.rango === 7 ? ['D', 'L', 'M', 'M', 'J', 'V', 'S'][parse(d.f).getDay()] : parse(d.f).getDate()}</span>`).join('')}</div>
      </div>
    </div>

    <form class="card form" id="metas-form">
      <h3 class="card-title">Mis metas diarias</h3>
      <div class="row four">
        <label>kcal<input name="meta_kcal_diaria" type="number" min="0" step="1" value="${S.metas.kcal || ''}"></label>
        <label>Proteína (g)<input name="meta_proteina" type="number" min="0" step="1" value="${S.metas.proteina || ''}"></label>
        <label>Carbos (g)<input name="meta_carbos" type="number" min="0" step="1" value="${S.metas.carbos || ''}"></label>
        <label>Grasa (g)<input name="meta_grasa" type="number" min="0" step="1" value="${S.metas.grasa || ''}"></label>
      </div>
      <div class="form-actions"><button class="btn primary" type="submit">Guardar metas</button></div>
    </form>`;

  el.querySelectorAll('[data-r]').forEach(b => (b.onclick = () => { S.rango = Number(b.dataset.r); draw(); }));
  el.querySelector('#metas-form').onsubmit = async ev => {
    ev.preventDefault();
    const d = Object.fromEntries(new FormData(ev.target));
    const btn = ev.target.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      for (const [clave, valor] of Object.entries(d)) await api('config.set', { clave, valor: n(valor) });
      S.metas = { kcal: n(d.meta_kcal_diaria), proteina: n(d.meta_proteina), carbos: n(d.meta_carbos), grasa: n(d.meta_grasa) };
      toast('Metas guardadas', 'ok');
      draw();
    } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
  };
}
