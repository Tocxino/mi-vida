/**
 * Cálculos compartidos entre Telaraña, Panel y Calendario.
 * Todo trabaja sobre la respuesta de la acción 'todo.data'.
 */
import { today, addDays, addMonths, weekStart, monthStart, monthEnd, minDate, maxDate, diasEntre } from '../utils.js';

export const AREAS = ['Mente', 'Físico', 'Social', 'Economía', 'Espiritual'];
const n = v => Number(v) || 0;
const d10 = v => String(v || '').slice(0, 10);
const bool = v => v === true || String(v).toLowerCase() === 'true';

/** Normaliza los datos crudos y arma índices */
export function preparar(d) {
  const ctx = {
    config: d.config || {},
    habitos: d.habitos.map(h => ({ ...h, meta: n(h.meta) || 1, activo: bool(h.activo), creado: d10(h.creado) })),
    reg: new Map(), first: new Map(), last: new Map(),
    pendientes: d.pendientes.map(p => ({ ...p, fecha_creado: d10(p.fecha_creado), fecha_cumplido: d10(p.fecha_cumplido), fecha_limite: d10(p.fecha_limite) })),
    metas: d.metas.map(m => ({ ...m, fecha_limite: d10(m.fecha_limite), fecha_cumplida: d10(m.fecha_cumplida) })),
    diario: d.diario.map(x => ({ ...x, fecha: d10(x.fecha), animo: n(x.animo) })),
    social: d.social.map(x => ({ ...x, fecha: d10(x.fecha) })),
    espiritual: d.espiritual.map(x => ({ ...x, fecha: d10(x.fecha), minutos: n(x.minutos) })),
    entretenimiento: d.entretenimiento.map(x => ({ ...x, fecha_inicio: d10(x.fecha_inicio), fecha_fin: d10(x.fecha_fin) })),
    fotos: d.fotos.map(x => ({ ...x, fecha: d10(x.fecha) })),
    alimentacion: d.alimentacion.map(x => ({ ...x, fecha: d10(x.fecha), kcal: n(x.kcal), proteina: n(x.proteina), carbos: n(x.carbos), grasa: n(x.grasa) })),
    dinero: d.dinero.map(x => ({ ...x, fecha: d10(x.fecha), monto: n(x.monto) })),
    presupuesto: d.presupuesto.map(x => ({ ...x, limite_mensual: n(x.limite_mensual) })),
    inversiones: d.inversiones.map(x => ({ ...x, activo: bool(x.activo) })),
    invMovs: d.invMovs.map(x => ({ ...x, fecha: d10(x.fecha), monto: n(x.monto) })),
    valuaciones: d.valuaciones.map(x => ({ ...x, fecha: d10(x.fecha), valor_mxn: n(x.valor_mxn) }))
  };
  d.habReg.forEach(r => {
    const f = d10(r.fecha);
    ctx.reg.set(`${f}|${r.habito_id}`, n(r.valor));
    if (!ctx.first.get(r.habito_id) || f < ctx.first.get(r.habito_id)) ctx.first.set(r.habito_id, f);
    if (!ctx.last.get(r.habito_id) || f > ctx.last.get(r.habito_id)) ctx.last.set(r.habito_id, f);
  });
  return ctx;
}

/* ---------- Hábitos ---------- */
const pStart = (f, q) => (q === 'diario' ? f : q === 'semanal' ? weekStart(f) : monthStart(f));
const pEnd = (f, q) => (q === 'diario' ? f : q === 'semanal' ? addDays(weekStart(f), 6) : monthEnd(f));
const val = (ctx, f, id) => ctx.reg.get(`${f}|${id}`) || 0;

function sumRange(ctx, id, a, b) {
  let s = 0;
  for (let d = a; d <= b; d = addDays(d, 1)) s += val(ctx, d, id);
  return s;
}
export function progreso(ctx, h, f) {
  const sum = sumRange(ctx, h.id, pStart(f, h.frecuencia), pEnd(f, h.frecuencia));
  return { sum, pct: Math.min(1, sum / h.meta), done: sum >= h.meta };
}
function inicio(ctx, h) {
  const c = h.creado || today();
  const f = ctx.first.get(h.id);
  return f ? minDate(c, f) : c;
}
/** Cumplimiento 0–1 de un hábito en [a, b]. Igual que en el módulo de Hábitos. */
export function tasaHabito(ctx, h, a, b) {
  const hoy = today();
  let fin = minDate(b, hoy);
  if (!h.activo) fin = minDate(fin, ctx.last.get(h.id) || '0000-00-00');
  let f = h.frecuencia === 'mensual' ? pStart(a, 'mensual') : pStart(maxDate(a, inicio(ctx, h)), h.frecuencia);
  const pcts = [];
  while (f <= fin) {
    const p = progreso(ctx, h, f);
    const enCurso = pEnd(f, h.frecuencia) >= hoy;
    if (!(enCurso && !p.done) && pEnd(f, h.frecuencia) >= inicio(ctx, h)) pcts.push(p.pct);
    f = addDays(pEnd(f, h.frecuencia), 1);
  }
  if (h.activo && h.frecuencia === 'mensual' && !pcts.length && a <= hoy) return progreso(ctx, h, minDate(fin, hoy)).pct;
  return pcts.length ? pcts.reduce((x, y) => x + y, 0) / pcts.length : null;
}
export function tasaArea(ctx, area, a, b) {
  const ts = ctx.habitos.filter(h => h.area === area).map(h => tasaHabito(ctx, h, a, b)).filter(t => t !== null);
  return ts.length ? ts.reduce((x, y) => x + y, 0) / ts.length : null;
}

/* ---------- Economía ---------- */
export function puntajeEconomia(ctx, mes) {
  const a = monthStart(mes), b = monthEnd(mes);
  const list = ctx.dinero.filter(m => m.fecha >= a && m.fecha <= b);
  const gastos = list.filter(m => m.tipo === 'gasto').reduce((s, m) => s + m.monto, 0);
  const ingresos = list.filter(m => m.tipo === 'ingreso').reduce((s, m) => s + m.monto, 0);
  const limites = ctx.presupuesto.filter(p => p.limite_mensual > 0);
  const limTotal = limites.reduce((s, p) => s + p.limite_mensual, 0);
  if (!limTotal) return null;
  const porCat = {};
  list.filter(m => m.tipo === 'gasto').forEach(m => (porCat[m.categoria] = (porCat[m.categoria] || 0) + m.monto));
  const esperado = n(ctx.config.ingreso_esperado_mensual);
  const sobre = Math.max(0, gastos / limTotal - 1);
  const excedidas = limites.filter(p => (porCat[p.categoria] || 0) > p.limite_mensual).length;
  const extra = esperado > 0 ? Math.max(0, ingresos / esperado - 1) : 0;
  const base = n(ctx.config.economia_base) || 7;
  const total = base - (sobre * 100) / 5 - 0.5 * excedidas + (extra * 100) / 5;
  return { total: Math.max(0, Math.min(10, total)), sobre, excedidas, extra, gastos, ingresos, limTotal };
}

/* ---------- Telaraña ---------- */
const prom = xs => { const v = xs.filter(x => x !== null && x !== undefined); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const pctTxt = x => (x === null ? '—' : Math.round(x * 100) + '%');

/** Puntaje 0–10 de cada área para el periodo [a, b] */
export function telarana(ctx, a, b) {
  const hoy = today();
  const fin = minDate(b, hoy);
  const transcurridos = a > hoy ? 0 : diasEntre(a, fin) + 1;
  const semanas = Math.max(1, transcurridos) / 7;
  const out = {};

  // Mente: hábitos de Mente + metas con fecha
  const habMente = tasaArea(ctx, 'Mente', a, b);
  const evals = ctx.metas.filter(m => m.area === 'Mente' && m.estado !== 'cancelada').map(m => {
    if (m.estado === 'cumplida' && m.fecha_cumplida >= a && m.fecha_cumplida <= b) return m.fecha_cumplida <= m.fecha_limite ? 1 : 0.5;
    if (m.estado !== 'cumplida' && m.fecha_limite >= a && m.fecha_limite <= fin && m.fecha_limite < hoy) return 0;
    return null;
  }).filter(x => x !== null);
  const metasMente = evals.length ? prom(evals) : null;
  const sMente = prom([habMente, metasMente]);
  out['Mente'] = { score: sMente === null ? null : sMente * 10, partes: [
    { txt: 'Hábitos de Mente', v: pctTxt(habMente) },
    { txt: `Metas con fecha (${evals.length} evaluadas)`, v: pctTxt(metasMente) }
  ] };

  // Físico: hábitos de Físico
  const habFis = tasaArea(ctx, 'Físico', a, b);
  out['Físico'] = { score: habFis === null ? null : habFis * 10, partes: [{ txt: 'Hábitos de Físico', v: pctTxt(habFis) }] };

  // Social: interacciones vs meta + hábitos de Social
  const metaSoc = n(ctx.config.meta_social_semanal) || 2;
  const inter = ctx.social.filter(x => x.fecha >= a && x.fecha <= fin).length;
  const sInter = transcurridos ? Math.min(1, inter / (metaSoc * semanas)) : null;
  const habSoc = tasaArea(ctx, 'Social', a, b);
  const sSoc = prom([sInter, habSoc]);
  out['Social'] = { score: sSoc === null ? null : sSoc * 10, partes: [
    { txt: `Interacciones: ${inter} (meta ${+(metaSoc * semanas).toFixed(1)})`, v: pctTxt(sInter) },
    { txt: 'Hábitos de Social', v: pctTxt(habSoc) }
  ] };

  // Economía: puntaje del mes
  const eco = puntajeEconomia(ctx, fin);
  out['Economía'] = { score: eco ? eco.total : null, partes: eco ? [
    { txt: 'Sobregasto total', v: pctTxt(eco.sobre) },
    { txt: 'Categorías excedidas', v: String(eco.excedidas) },
    { txt: 'Ingreso extra vs esperado', v: pctTxt(eco.extra) }
  ] : [{ txt: 'Define tu presupuesto en Dinero', v: '—' }], nota: 'Se calcula con el mes completo' };

  // Espiritual: 60% ánimo del diario + 40% actividades (registros y hábitos de Espiritual)
  const animos = ctx.diario.filter(x => x.fecha >= a && x.fecha <= fin && x.animo).map(x => (x.animo - 1) / 4);
  const sAnimo = prom(animos);
  const metaEsp = n(ctx.config.meta_espiritual_semanal) || 3;
  const acts = ctx.espiritual.filter(x => x.fecha >= a && x.fecha <= fin).length;
  const sActs = transcurridos ? Math.min(1, acts / (metaEsp * semanas)) : null;
  const habEsp = tasaArea(ctx, 'Espiritual', a, b);
  const sAct = prom([acts || habEsp === null ? sActs : null, habEsp]);
  const sEsp = sAnimo !== null && sAct !== null ? 0.6 * sAnimo + 0.4 * sAct : prom([sAnimo, sAct]);
  out['Espiritual'] = { score: sEsp === null ? null : sEsp * 10, partes: [
    { txt: `Ánimo del diario (${animos.length} días)`, v: pctTxt(sAnimo) },
    { txt: `Actividades: ${acts} (meta ${+(metaEsp * semanas).toFixed(1)})`, v: pctTxt(sActs) },
    { txt: 'Hábitos de Espiritual', v: pctTxt(habEsp) }
  ] };
  return out;
}

/** Rango [a, b] de una semana o mes con desplazamiento desde hoy */
export function rangoPeriodo(tipo, offset = 0) {
  const hoy = today();
  if (tipo === 'semana') { const a = addDays(weekStart(hoy), offset * 7); return { a, b: addDays(a, 6) }; }
  const a = monthStart(addMonths(hoy, offset));
  return { a, b: monthEnd(a) };
}

/* ---------- Eventos para el calendario ---------- */
export const FUENTES = {
  pendiente: { label: 'Pendientes', color: '#ff9f5a', icon: '🚦' },
  meta: { label: 'Metas', color: '#8b7cff', icon: '🎯' },
  evento: { label: 'Fotos y eventos', color: '#4cc9f0', icon: '📍' },
  social: { label: 'Social', color: '#f5a524', icon: '👥' },
  entretenimiento: { label: 'Entretenimiento', color: '#f472b6', icon: '🎬' },
  dinero: { label: 'Recordatorios de dinero', color: '#3ecf8e', icon: '💰' }
};
const SEM_COLOR = { rojo: '#ff5d5d', amarillo: '#f5c542', verde: '#3ecf8e' };

/** Eventos en [a, b] de todos los módulos: { fecha, fuente, titulo, color, detalle, link } */
export function eventos(ctx, a, b) {
  const hoy = today();
  const ev = [];
  const enR = f => f && f >= a && f <= b;

  ctx.pendientes.forEach(p => {
    if (p.estado === 'pendiente' && enR(p.fecha_limite)) ev.push({ fecha: p.fecha_limite, fuente: 'pendiente', titulo: p.tarea, color: SEM_COLOR[p.semaforo], detalle: (p.fecha_limite < hoy ? 'Vencido · ' : 'Fecha límite · ') + p.proyecto, link: '#/pendientes', vencido: p.fecha_limite < hoy });
    if (p.estado === 'cumplido' && enR(p.fecha_cumplido)) ev.push({ fecha: p.fecha_cumplido, fuente: 'pendiente', titulo: '✓ ' + p.tarea, color: '#5b6172', detalle: 'Cumplido · ' + p.proyecto, link: '#/pendientes', hecho: true });
  });
  ctx.metas.forEach(m => {
    if (m.estado === 'en curso' && enR(m.fecha_limite)) ev.push({ fecha: m.fecha_limite, fuente: 'meta', titulo: m.titulo, color: FUENTES.meta.color, detalle: `Fecha límite · ${m.tipo} · ${m.area}`, link: '#/telarana', vencido: m.fecha_limite < hoy });
    if (m.estado === 'cumplida' && enR(m.fecha_cumplida)) ev.push({ fecha: m.fecha_cumplida, fuente: 'meta', titulo: '✓ ' + m.titulo, color: FUENTES.meta.color, detalle: `Meta cumplida · ${m.area}`, link: '#/telarana', hecho: true });
  });
  ctx.fotos.forEach(f => enR(f.fecha) && ev.push({ fecha: f.fecha, fuente: 'evento', titulo: f.titulo, color: FUENTES.evento.color, detalle: [f.evento, f.direccion].filter(Boolean).join(' · '), link: '#/fotos' }));
  ctx.social.forEach(s => enR(s.fecha) && ev.push({ fecha: s.fecha, fuente: 'social', titulo: `${s.tipo}${s.con_quien ? ' con ' + s.con_quien : ''}`, color: FUENTES.social.color, detalle: s.nota, link: '#/telarana' }));
  ctx.entretenimiento.forEach(x => {
    if (enR(x.fecha_fin) && x.estado === 'terminado') ev.push({ fecha: x.fecha_fin, fuente: 'entretenimiento', titulo: 'Terminé: ' + x.titulo, color: FUENTES.entretenimiento.color, detalle: x.tipo + (x.calificacion !== '' ? ` · ★ ${x.calificacion}` : ''), link: '#/entretenimiento' });
    if (enR(x.fecha_inicio)) ev.push({ fecha: x.fecha_inicio, fuente: 'entretenimiento', titulo: 'Empecé: ' + x.titulo, color: FUENTES.entretenimiento.color, detalle: x.tipo, link: '#/entretenimiento' });
  });

  // Recordatorios: valuación de inversiones el último día del mes y captura de dinero cada domingo
  if (ctx.inversiones.some(i => i.activo)) {
    for (let m = monthStart(a); m <= b; m = addMonths(m, 1)) {
      const fin = monthEnd(m);
      if (enR(fin) && fin >= hoy) ev.push({ fecha: fin, fuente: 'dinero', titulo: 'Valuar inversiones', color: FUENTES.dinero.color, detalle: 'Registra el valor de cada instrumento', link: '#/dinero' });
    }
  }
  for (let f = weekStart(a); f <= b; f = addDays(f, 7)) {
    const dom = addDays(f, 6);
    if (enR(dom) && dom >= hoy) ev.push({ fecha: dom, fuente: 'dinero', titulo: 'Actualizar gastos e ingresos', color: FUENTES.dinero.color, detalle: 'Captura semanal de Dinero', link: '#/dinero' });
  }
  return ev.sort((x, y) => x.fecha.localeCompare(y.fecha));
}
