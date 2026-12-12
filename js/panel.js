import { api } from '../api.js';
import { getUser } from '../auth.js';
import { preparar, telarana, rangoPeriodo, eventos, eventosGcal, progreso, puntajeEconomia, AREAS, rutinasDelDia, rutinaHecha, objetivosDia, semanaFisico, metasFisico } from '../lib/metricas.js';
import { radarSVG } from '../lib/radar.js';
import { idsFotos } from '../lib/tabla.js';
import { cartera, esMio, MIO } from '../lib/cartera.js';
import {
  AREAS as COLORES, esc, today, addDays, monthStart, monthEnd, weekStart, fechaLarga, fechaCorta, cap, mxn, pct, diasEntre, driveImg
} from '../utils.js';

const ANIMO_COLOR = { 1: '#ff5d5d', 2: '#ff9f5a', 3: '#f5c542', 4: '#9be36d', 5: '#3ecf8e' };
const ANIMO_EMOJI = { 1: '😞', 2: '😕', 3: '😐', 4: '🙂', 5: '😄' };
const SEM = { rojo: '#ff5d5d', amarillo: '#f5c542', verde: '#3ecf8e' };
const TIPOS_ENT = { 'Película': '🎬', 'Serie': '📺', 'Libro': '📚', 'Videojuego': '🎮', 'Otro': '✨' };

export async function render(container) {
  const hoy = today();
  const [data, gcal] = await Promise.all([
    api('todo.data'),
    api('gcal.list', { desde: hoy, hasta: addDays(hoy, 8) }).catch(() => null)  // si falla, el panel sigue
  ]);
  const ctx = preparar(data);
  ctx.gcal = gcal;
  container.innerHTML = panel(ctx);
}

function saludo() {
  const h = new Date().getHours();
  const nombre = getUser()?.given_name || '';
  return `${h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches'}${nombre ? ', ' + esc(nombre) : ''}`;
}

const card = (titulo, link, cuerpo, extra = '') =>
  `<section class="card pcard ${extra}"><a class="pcard-head" href="${link}"><h3>${titulo}</h3><span>Ver ›</span></a>${cuerpo}</section>`;

function panel(ctx) {
  const hoy = today();
  return `
    <div class="hello"><h2>${saludo()}</h2><span class="muted">${esc(cap(fechaLarga(hoy)))}</span></div>
    <div class="pgrid">
      ${cardTelarana(ctx)}
      ${cardHabitos(ctx)}
      ${cardFisico(ctx)}
      ${cardPendientes(ctx)}
      ${cardProximos(ctx)}
      ${cardDiario(ctx)}
      ${cardDinero(ctx)}
      ${cardAlimentacion(ctx)}
      ${cardEntretenimiento(ctx)}
      ${cardRecuerdos(ctx)}
    </div>`;
}

function cardTelarana(ctx) {
  const { a, b } = rangoPeriodo('mes', 0);
  const t = telarana(ctx, a, b);
  const vals = AREAS.map(x => t[x].score);
  const v = vals.filter(x => x !== null);
  const prom = v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
  return card('🕸️ Telaraña del mes', '#/telarana', `
    <div class="p-radar">${radarSVG(AREAS, [{ values: vals, color: '#7c9cff' }], { size: 300, colores: COLORES })}</div>
    <div class="p-center"><span class="muted small">Promedio general</span> <b class="p-big">${prom === null ? '—' : prom.toFixed(1)}</b><span class="muted">/10</span></div>`, 'span-2-row');
}

function cardHabitos(ctx) {
  const hoy = today();
  const activos = ctx.habitos.filter(h => h.activo);
  const diarios = activos.filter(h => h.frecuencia === 'diario');
  const hechos = diarios.filter(h => progreso(ctx, h, hoy).done);
  const faltan = diarios.filter(h => !progreso(ctx, h, hoy).done);
  const otros = activos.filter(h => h.frecuencia !== 'diario').map(h => ({ h, p: progreso(ctx, h, hoy) }));
  const p = diarios.length ? hechos.length / diarios.length : 0;
  return card('🎯 Hábitos de hoy', '#/habitos', diarios.length || otros.length ? `
    <div class="summary">
      <div class="ring" style="--p:${p}"><span>${Math.round(p * 100)}%</span></div>
      <div><strong>${hechos.length} de ${diarios.length}</strong><div class="muted small">diarios cumplidos</div></div>
    </div>
    ${faltan.length ? `<div class="p-list">${faltan.slice(0, 6).map(h => `<span class="p-item"><i class="dot-c" style="background:${COLORES[h.area]}"></i>${esc(h.nombre)}</span>`).join('')}
      ${faltan.length > 6 ? `<span class="muted small">y ${faltan.length - 6} más…</span>` : ''}</div>` : '<p class="pos small">¡Todos los diarios cumplidos! 🎉</p>'}
    ${otros.length ? `<div class="p-mini">${otros.slice(0, 4).map(({ h, p: x }) => `
      <div class="p-prog" style="--c:${COLORES[h.area]}"><span>${esc(h.nombre)} <small class="muted">${x.sum}/${h.meta} ${h.frecuencia === 'semanal' ? 'sem.' : 'mes'}</small></span>
      <div class="bar"><span style="width:${x.pct * 100}%"></span></div></div>`).join('')}</div>` : ''}`
    : '<p class="muted">Aún no tienes hábitos.</p>');
}

function cardFisico(ctx) {
  const hoy = today();
  const m = metasFisico(ctx.config);
  const rut = rutinasDelDia(ctx, hoy);
  const reg = ctx.fisicoDiario.find(x => x.fecha === hoy) || { pasos: 0, agua_l: 0, estiramiento: false };
  const od = objetivosDia(ctx, hoy, m);
  const sem = semanaFisico(ctx, weekStart(hoy), m);
  const peso = ctx.diario.find(d => d.fecha === hoy)?.peso;
  const ico = { 'Gimnasio': '🏋️', 'Correr': '🏃', 'Básquetbol': '🏀', 'Otro': '⚡' };
  return card('🏋️ Físico de hoy', '#/fisico', `
    ${peso ? `<div class="small">⚖️ Peso de hoy: <b>${Number(peso).toFixed(1)} kg</b></div>` : '<div class="banner warn-banner small">⚖️ Falta registrar tu peso de hoy</div>'}
    <div class="p-list col">${rut.length ? rut.map(r => `<span class="p-item">${ico[r.tipo]} ${esc(r.nombre)}
      <small class="${rutinaHecha(ctx, r, hoy) ? 'pos' : 'muted'}">${rutinaHecha(ctx, r, hoy) ? '✓ hecha' : 'pendiente'}</small></span>`).join('') : '<span class="muted small">Hoy es día de descanso 😴</span>'}</div>
    <div class="p-mini">
      <div class="p-prog" style="--c:#7c9cff"><span>👟 Pasos <small class="muted">${(reg.pasos || 0).toLocaleString('es-MX')}/${m.pasos.toLocaleString('es-MX')}</small></span><div class="bar"><span style="width:${Math.min(1, reg.pasos / m.pasos) * 100}%"></span></div></div>
      <div class="p-prog" style="--c:#4cc9f0"><span>💧 Agua <small class="muted">${reg.agua_l || 0}/${m.agua} L</small></span><div class="bar"><span style="width:${Math.min(1, reg.agua_l / m.agua) * 100}%"></span></div></div>
    </div>
    <div class="muted small">${m.estiramiento ? (reg.estiramiento ? '🧘 Estiramiento ✓ · ' : '🧘 Estiramiento pendiente · ') : ''}Semana: 🏋️ ${sem.gym}/${m.gym} · 🏀 ${sem.basquet}/${m.basquet} · 🏃 ${sem.km.toFixed(1)}/${m.km} km${od ? ` · objetivos de hoy ${Math.round(od.score * 100)}%` : ''}</div>`);
}

function cardPendientes(ctx) {
  const hoy = today();
  const pend = ctx.pendientes.filter(p => p.estado === 'pendiente');
  const orden = { rojo: 0, amarillo: 1, verde: 2 };
  pend.sort((a, b) => orden[a.semaforo] - orden[b.semaforo] || (a.fecha_limite || '9999').localeCompare(b.fecha_limite || '9999'));
  const vencidos = pend.filter(p => p.fecha_limite && p.fecha_limite <= hoy).length;
  const hechosHoy = ctx.pendientes.filter(p => p.estado === 'cumplido' && p.fecha_cumplido === hoy).length;
  return card('🚦 Pendientes', '#/pendientes', `
    <div class="sem-count">
      ${Object.entries(SEM).map(([k, c]) => `<span><i class="sem-dot" style="--s:${c}"></i>${pend.filter(p => p.semaforo === k).length}</span>`).join('')}
      ${vencidos ? `<span class="neg">⚠ ${vencidos} vencido(s)</span>` : ''}
      <span class="muted">✓ ${hechosHoy} hoy</span>
    </div>
    <div class="p-list col">${pend.slice(0, 5).map(p => `
      <span class="p-item"><i class="sem-dot" style="--s:${SEM[p.semaforo]}"></i>${esc(p.tarea)}
      ${p.fecha_limite ? `<small class="${p.fecha_limite <= hoy ? 'neg' : 'muted'}">${p.fecha_limite === hoy ? 'hoy' : fechaCorta(p.fecha_limite)}</small>` : ''}</span>`).join('') || '<span class="muted">Sin pendientes 🎉</span>'}
    ${pend.length > 5 ? `<span class="muted small">y ${pend.length - 5} más…</span>` : ''}</div>`);
}

function cardProximos(ctx) {
  const hoy = today();
  const evs = [...eventos(ctx, hoy, addDays(hoy, 7)).filter(e => !e.hecho), ...eventosGcal(ctx.gcal || [], hoy, addDays(hoy, 7))]
    .sort((x, y) => x.fecha.localeCompare(y.fecha) || (x.orden || '99').localeCompare(y.orden || '99'));
  return card('📅 Próximos 7 días', '#/calendario', evs.length ? `<div class="p-list col">${evs.slice(0, 9).map(e => `
    <span class="p-item"><b class="p-date">${e.fecha === hoy ? 'Hoy' : e.fecha === addDays(hoy, 1) ? 'Mañana' : fechaCorta(e.fecha)}</b>
    <i class="dot-c" style="background:${e.color}"></i>${esc(e.titulo)}</span>`).join('')}</div>`
    : '<p class="muted small">Nada programado esta semana.</p>');
}

function cardDiario(ctx) {
  const hoy = today();
  const map = new Map(ctx.diario.map(d => [d.fecha, d]));
  const hoyD = map.get(hoy);
  let racha = 0;
  for (let f = map.has(hoy) ? hoy : addDays(hoy, -1); map.has(f); f = addDays(f, -1)) racha++;
  const dias = [];
  for (let i = 13; i >= 0; i--) {
    const f = addDays(hoy, -i), d = map.get(f);
    dias.push(`<span class="strip-day" style="${d?.animo ? `background:${ANIMO_COLOR[d.animo]}` : d ? 'background:var(--accent)' : ''}" title="${fechaCorta(f)}"></span>`);
  }
  return card('📔 Diario', '#/diario', `
    ${hoyD ? `<p class="small">${hoyD.animo ? ANIMO_EMOJI[hoyD.animo] + ' ' : ''}${esc(String(hoyD.texto || '').slice(0, 140) || 'Entrada de hoy guardada')}${String(hoyD.texto || '').length > 140 ? '…' : ''}</p>`
      : '<a class="btn small primary" href="#/diario">✍️ Escribir la entrada de hoy</a>'}
    <div class="strip">${dias.join('')}</div>
    <div class="muted small">Últimos 14 días · racha de <b>${racha}</b> día(s) escribiendo</div>`);
}

function cardDinero(ctx) {
  const hoy = today();
  const a = monthStart(hoy), b = monthEnd(hoy);
  const list = ctx.dinero.filter(m => m.fecha >= a && m.fecha <= b && esMio(m));
  const ing = list.filter(m => m.tipo === 'ingreso').reduce((s, m) => s + m.monto, 0);
  const gas = list.filter(m => m.tipo === 'gasto').reduce((s, m) => s + m.monto, 0);
  const lim = ctx.presupuesto.reduce((s, p) => s + p.limite_mensual, 0);
  const ultima = [...ctx.dinero, ...ctx.transferencias].reduce((mx, m) => (m.fecha > mx ? m.fecha : mx), '');
  const sinReg = ultima ? diasEntre(ultima, hoy) : null;
  const eco = puntajeEconomia(ctx, hoy);
  const fondos = ctx.fondos.length ? ctx.fondos : [{ id: MIO, nombre: 'Mío', color: '#7c9cff', activo: true }];
  const cart = cartera({ cuentas: ctx.cuentas, fondos, movs: ctx.dinero, transferencias: ctx.transferencias, inversiones: ctx.inversiones, invMovs: ctx.invMovs, vals: ctx.valuaciones });
  const mio = cart.fondos.find(f => f.fondo.id === MIO);
  const otros = cart.fondos.filter(f => f.fondo.id !== MIO && (f.fondo.activo || Math.abs(f.total) > 0.005));
  return card('💰 Dinero del mes', '#/dinero', `
    ${sinReg === null || sinReg > 7 ? `<div class="banner warn-banner small">⏰ ${sinReg === null ? 'Aún no registras movimientos' : `${sinReg} días sin registrar`}</div>` : ''}
    <div class="p-nums">
      <div><span class="muted small">Ingresos</span><b class="pos">${mxn(ing, true)}</b></div>
      <div><span class="muted small">Gastos</span><b class="neg">${mxn(gas, true)}</b></div>
      <div><span class="muted small">Balance</span><b class="${ing - gas >= 0 ? 'pos' : 'neg'}">${mxn(ing - gas, true)}</b></div>
    </div>
    ${lim ? `<div class="p-prog ${gas > lim ? 'over' : gas > lim * 0.8 ? 'near' : 'ok'}"><span>Presupuesto <small class="muted">${pct(gas / lim, 0)} de ${mxn(lim, true)}</small></span>
      <div class="bar"><span style="width:${Math.min(1, gas / lim) * 100}%"></span></div></div>` : ''}
    <div class="p-nums">
      ${eco ? `<div><span class="muted small">Puntaje Economía</span><b>${eco.total.toFixed(1)}/10</b></div>` : ''}
      ${ctx.cuentas.length || ctx.inversiones.length ? `<div><span class="muted small">Tu patrimonio</span><b class="${mio?.total < 0 ? 'neg' : ''}">${mxn(mio?.total || 0, true)}</b></div>` : ''}
    </div>
    ${otros.length ? `<div class="p-list col">${otros.map(f => `<span class="p-item"><i class="dot-c" style="background:${f.fondo.color}"></i>${esc(f.fondo.nombre)}
      <small class="muted">${mxn(f.total, true)} · ${f.liquido + f.invertido > 0 ? Math.round(f.invertido / (f.liquido + f.invertido) * 100) : 0}% invertido</small></span>`).join('')}</div>` : ''}`);
}

function cardAlimentacion(ctx) {
  const hoy = today();
  const list = ctx.alimentacion.filter(x => x.fecha === hoy);
  const t = list.reduce((s, x) => ({ kcal: s.kcal + x.kcal, proteina: s.proteina + x.proteina, carbos: s.carbos + x.carbos, grasa: s.grasa + x.grasa }), { kcal: 0, proteina: 0, carbos: 0, grasa: 0 });
  const meta = Number(ctx.config.meta_kcal_diaria) || 0;
  const macros = [['proteina', 'Proteína', '#7c9cff', 'meta_proteina'], ['carbos', 'Carbos', '#f5c542', 'meta_carbos'], ['grasa', 'Grasa', '#f472b6', 'meta_grasa']];
  return card('🍽️ Alimentación de hoy', '#/alimentacion', `
    <div class="p-nums"><div><span class="muted small">Calorías</span><b class="p-big">${Math.round(t.kcal)}</b><span class="muted small">${meta ? `de ${meta} kcal` : 'kcal'}</span></div></div>
    ${meta ? `<div class="bar"><span style="width:${Math.min(1, t.kcal / meta) * 100}%;background:${t.kcal > meta ? '#f5a524' : 'var(--ok)'}"></span></div>` : ''}
    <div class="p-mini">${macros.map(([k, l, c, mk]) => {
      const m = Number(ctx.config[mk]) || 0;
      return `<div class="p-prog" style="--c:${c}"><span>${l} <small class="muted">${Math.round(t[k])}${m ? '/' + m : ''} g</small></span>
        <div class="bar"><span style="width:${m ? Math.min(1, t[k] / m) * 100 : 0}%"></span></div></div>`;
    }).join('')}</div>
    ${!list.length ? '<p class="muted small">Aún no registras comidas hoy.</p>' : ''}`);
}

function cardEntretenimiento(ctx) {
  const curso = ctx.entretenimiento.filter(x => x.estado === 'en curso');
  const ult = ctx.entretenimiento.filter(x => x.estado === 'terminado').sort((a, b) => b.fecha_fin.localeCompare(a.fecha_fin)).slice(0, 3);
  return card('🎬 Entretenimiento', '#/entretenimiento', `
    ${curso.length ? `<div class="muted small">En curso</div><div class="p-list col">${curso.slice(0, 4).map(x => `<span class="p-item">${TIPOS_ENT[x.tipo]} ${esc(x.titulo)}</span>`).join('')}</div>` : ''}
    ${ult.length ? `<div class="muted small" style="margin-top:8px">Terminados recientemente</div><div class="p-list col">${ult.map(x => `<span class="p-item">${TIPOS_ENT[x.tipo]} ${esc(x.titulo)} ${x.calificacion !== '' ? `<small class="rating">★ ${x.calificacion}</small>` : ''}</span>`).join('')}</div>` : ''}
    ${!curso.length && !ult.length ? '<p class="muted small">Agrega lo que estás viendo, leyendo o jugando.</p>' : ''}`);
}

function cardRecuerdos(ctx) {
  const fotos = [
    ...ctx.fotos.flatMap(x => idsFotos(x).slice(0, 1).map(id => ({ id, fecha: x.fecha, titulo: x.titulo, link: '#/fotos' }))),
    ...ctx.diario.filter(d => d.foto_id).map(d => ({ id: d.foto_id, fecha: d.fecha, titulo: 'Diario', link: '#/diario' }))
  ].sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 6);
  return card('📍 Recuerdos recientes', '#/fotos', fotos.length ? `<div class="p-photos">${fotos.map(f => `
    <a href="${f.link}" class="p-photo" title="${esc(f.titulo)} · ${fechaCorta(f.fecha)}">
      <img src="${driveImg(f.id, 300)}" alt="" loading="lazy" referrerpolicy="no-referrer"><span>${fechaCorta(f.fecha)}</span></a>`).join('')}</div>`
    : '<p class="muted small">Tus fotos del diario y de lugares aparecerán aquí.</p>', 'span-2');
}
