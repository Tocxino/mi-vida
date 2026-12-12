import { api } from '../api.js';
import { preparar, eventos, eventosGcal, progreso, FUENTES } from '../lib/metricas.js';
import {
  esc, today, addDays, addMonths, weekStart, monthStart, monthEnd, fechaLarga, nombreMes, cap, parse, mxn
} from '../utils.js';

const ANIMO_COLOR = { 1: '#ff5d5d', 2: '#ff9f5a', 3: '#f5c542', 4: '#9be36d', 5: '#3ecf8e' };
const ANIMO_EMOJI = { 1: '😞', 2: '😕', 3: '😐', 4: '🙂', 5: '😄' };

const S = { ctx: null, mes: monthStart(today()), sel: today(), ocultas: new Set(), gcal: { desde: '', hasta: '', items: [], error: '' } };
let root;

export async function render(container) {
  root = container;
  const [a, b] = rangoVista();
  const [data] = await Promise.all([api('todo.data'), cargarGcal(a, b, true)]);
  S.ctx = preparar(data);
  draw();
}

/** Rango visible: semanas del mes + los próximos 30 días */
function rangoVista() {
  const a = weekStart(S.mes);
  const fin = addDays(weekStart(monthEnd(S.mes)), 6);
  const prox = addDays(today(), 30);
  return [a < today() ? a : today(), fin > prox ? fin : prox];
}

/** Lee Google Calendar si el rango no está cargado. No detiene la página si falla. */
async function cargarGcal(a, b, forzar = false) {
  if (!forzar && S.gcal.desde && a >= S.gcal.desde && b <= S.gcal.hasta) return false;
  const desde = addDays(a, -7), hasta = addDays(b, 14);
  try {
    S.gcal = { desde, hasta, items: await api('gcal.list', { desde, hasta }), error: '' };
  } catch (e) {
    S.gcal = { desde: '', hasta: '', items: [], error: e.message };
  }
  return true;
}

function cumplimientoDia(f) {
  const diarios = S.ctx.habitos.filter(h => h.frecuencia === 'diario' && (h.activo || S.ctx.reg.has(`${f}|${h.id}`)) && (h.creado || '') <= f);
  if (!diarios.length || f > today()) return null;
  return diarios.filter(h => progreso(S.ctx, h, f).done).length / diarios.length;
}

function draw() {
  const ctx = S.ctx;
  const a = weekStart(S.mes);
  const b = addDays(weekStart(monthEnd(S.mes)), 6);
  const hastaEv = addDays(today(), 30) > b ? addDays(today(), 30) : b;
  const evs = [...eventos(ctx, a, hastaEv), ...eventosGcal(S.gcal.items, a, hastaEv)]
    .filter(e => !S.ocultas.has(e.fuente))
    .sort((x, y) => x.fecha.localeCompare(y.fecha) || (x.orden || '99').localeCompare(y.orden || '99'));
  const porDia = {};
  evs.forEach(e => (porDia[e.fecha] ||= []).push(e));
  const diario = new Map(ctx.diario.map(d => [d.fecha, d]));
  const hoy = today();

  const celdas = [];
  for (let f = a; f <= b; f = addDays(f, 1)) {
    const es = porDia[f] || [];
    const d = diario.get(f);
    const c = cumplimientoDia(f);
    celdas.push(`
      <button class="cal-day ${f.slice(0, 7) !== S.mes.slice(0, 7) ? 'other' : ''} ${f === hoy ? 'today' : ''} ${f === S.sel ? 'sel' : ''}" data-day="${f}"
        style="${d?.animo ? `--m:${ANIMO_COLOR[d.animo]}` : ''}">
        <div class="cal-num"><span>${parse(f).getDate()}</span>${d?.animo ? `<i class="cal-mood">${ANIMO_EMOJI[d.animo]}</i>` : ''}</div>
        <div class="cal-evs">
          ${es.slice(0, 3).map(e => `<span class="cal-ev ${e.hecho ? 'done' : ''} ${e.vencido ? 'late' : ''}" style="--e:${e.color}">${esc(e.titulo)}</span>`).join('')}
          ${es.length > 3 ? `<span class="cal-more">+${es.length - 3} más</span>` : ''}
        </div>
        <div class="cal-dots">${es.slice(0, 6).map(e => `<i style="background:${e.color}"></i>`).join('')}</div>
        ${c !== null ? `<div class="cal-hab"><span style="width:${c * 100}%"></span></div>` : ''}
      </button>`);
  }

  const proximos = evs.filter(e => e.fecha >= hoy && e.fecha <= addDays(hoy, 14) && !e.hecho);

  root.innerHTML = `
    <div class="toolbar">
      <div class="period">
        <button class="icon-btn" data-m="-1">‹</button>
        <span>${esc(cap(nombreMes(S.mes)))}</span>
        <button class="icon-btn" data-m="1">›</button>
        <button class="btn small ghost" id="c-hoy">Hoy</button>
      </div>
    </div>
    ${S.gcal.error ? `<div class="banner warn-banner small">🗓️ No se pudieron leer tus eventos de Google Calendar (${esc(S.gcal.error)}). Revisa que el Apps Script tenga el permiso de Calendar y esté publicado en su versión más reciente.</div>` : ''}
    <div class="chips">${Object.entries(FUENTES).map(([k, f]) =>
      `<button class="chip ${S.ocultas.has(k) ? '' : 'active'}" data-src="${k}" style="--c:${f.color}"><i class="dot-c" style="background:${f.color}"></i>${f.label}</button>`).join('')}</div>

    <div class="cal-layout">
      <div class="card cal-card">
        <div class="cal-head">${['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map(d => `<span>${d}</span>`).join('')}</div>
        <div class="cal-grid">${celdas.join('')}</div>
        <div class="mood-legend"><span>Borde de color = ánimo del diario</span><span>Barra inferior = hábitos diarios cumplidos</span></div>
      </div>
      <div class="cal-side">
        <div class="card" id="c-detalle">${detalleDia(S.sel, porDia[S.sel] || [])}</div>
        <div class="card">
          <h3 class="card-title">Próximos 14 días</h3>
          ${proximos.length ? proximos.map(e => `
            <a class="up-row" href="${e.link}" ${e.externo ? 'target="_blank" rel="noopener"' : ''}>
              <span class="up-date">${e.fecha === hoy ? 'Hoy' : e.fecha === addDays(hoy, 1) ? 'Mañana' : esc(fechaLarga(e.fecha).split(' ').slice(0, 2).join(' '))}</span>
              <i class="dot-c" style="background:${e.color}"></i>
              <span class="up-title">${esc(e.titulo)}</span>
            </a>`).join('') : '<p class="muted small">Nada programado. Agrega fechas límite en Pendientes o Metas.</p>'}
        </div>
      </div>
    </div>`;

  root.querySelectorAll('[data-m]').forEach(b => (b.onclick = async () => {
    S.mes = addMonths(S.mes, Number(b.dataset.m));
    draw();
    const [x, y] = rangoVista();
    if (await cargarGcal(x, y)) draw();
  }));
  root.querySelector('#c-hoy').onclick = () => { S.mes = monthStart(hoy); S.sel = hoy; draw(); };
  root.querySelectorAll('[data-src]').forEach(b => (b.onclick = () => {
    const k = b.dataset.src;
    if (S.ocultas.has(k)) S.ocultas.delete(k); else S.ocultas.add(k);
    draw();
  }));
  root.querySelectorAll('[data-day]').forEach(b => (b.onclick = () => {
    S.sel = b.dataset.day;
    if (S.sel.slice(0, 7) !== S.mes.slice(0, 7)) S.mes = monthStart(S.sel);
    draw();
    if (window.innerWidth < 800) root.querySelector('#c-detalle')?.scrollIntoView({ behavior: 'smooth' });
  }));
}

function detalleDia(f, evs) {
  const ctx = S.ctx;
  const d = ctx.diario.find(x => x.fecha === f);
  const c = cumplimientoDia(f);
  const gastos = ctx.dinero.filter(m => m.fecha === f && m.tipo === 'gasto').reduce((s, m) => s + m.monto, 0);
  const kcal = ctx.alimentacion.filter(x => x.fecha === f).reduce((s, x) => s + x.kcal, 0);
  const resumen = [
    c !== null ? `<a href="#/habitos">🎯 Hábitos diarios <b>${Math.round(c * 100)}%</b></a>` : '',
    gastos ? `<a href="#/dinero">💰 Gastos <b>${mxn(gastos, true)}</b></a>` : '',
    kcal ? `<a href="#/alimentacion">🍽️ <b>${Math.round(kcal)}</b> kcal</a>` : ''
  ].filter(Boolean);
  return `
    <h3 class="card-title">${f === today() ? 'Hoy · ' : ''}${esc(cap(fechaLarga(f)))}</h3>
    ${d ? `<a class="day-diary" href="#/diario" style="--m:${ANIMO_COLOR[d.animo] || 'var(--border)'}">
      ${d.animo ? `<span class="big-emoji">${ANIMO_EMOJI[d.animo]}</span>` : ''}
      <span>${esc(d.texto || 'Entrada sin texto')}${String(d.texto || '').length >= 240 ? '…' : ''}</span></a>` : ''}
    ${resumen.length ? `<div class="day-stats">${resumen.join('')}</div>` : ''}
    ${evs.length ? evs.map(e => `
      <a class="up-row" href="${e.link}" ${e.externo ? 'target="_blank" rel="noopener"' : ''}>
        <i class="dot-c" style="background:${e.color}"></i>
        <span class="up-title">${esc(e.titulo)}<small class="muted">${e.detalle ? ' · ' + esc(e.detalle) : ''}</small></span>
        <span class="up-src">${FUENTES[e.fuente].icon}</span>
      </a>`).join('') : (!d && !resumen.length ? '<p class="muted small">Sin registros este día.</p>' : '')}`;
}
