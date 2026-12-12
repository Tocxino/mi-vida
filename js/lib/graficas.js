import { fechaCorta } from '../utils.js';

/**
 * Gráfica de línea en SVG.
 * series: [{ puntos: [{ x: 'yyyy-MM-dd', y: número }], color, punteada, puntos_visibles }]
 * opciones: { alto, meta, unidad, decimales }
 */
export function lineaSVG(series, { alto = 220, meta = null, unidad = '', decimales = 1 } = {}) {
  const todos = series.flatMap(s => s.puntos);
  if (!todos.length) return '<p class="muted small">Aún no hay datos para graficar.</p>';
  const W = 640, H = alto, pl = 44, pr = 14, pt = 14, pb = 26;
  const xs = [...new Set(todos.map(p => p.x))].sort();
  const t = x => new Date(x + 'T12:00:00').getTime();
  const x0 = t(xs[0]), x1 = t(xs[xs.length - 1]) || x0 + 1;
  let yMin = Math.min(...todos.map(p => p.y), meta ?? Infinity);
  let yMax = Math.max(...todos.map(p => p.y), meta ?? -Infinity);
  const pad = (yMax - yMin) * 0.12 || Math.max(1, Math.abs(yMax) * 0.05);
  yMin -= pad; yMax += pad;
  const X = x => pl + (x1 === x0 ? (W - pl - pr) / 2 : ((t(x) - x0) / (x1 - x0)) * (W - pl - pr));
  const Y = y => pt + (1 - (y - yMin) / (yMax - yMin)) * (H - pt - pb);
  const fmt = v => v.toFixed(decimales);

  const lineasY = [0, 0.25, 0.5, 0.75, 1].map(k => {
    const v = yMin + (yMax - yMin) * (1 - k);
    const y = pt + k * (H - pt - pb);
    return `<line x1="${pl}" x2="${W - pr}" y1="${y}" y2="${y}" class="gr-grid"/><text x="${pl - 6}" y="${y + 4}" class="gr-lbl" text-anchor="end">${fmt(v)}</text>`;
  }).join('');
  const etiquetasX = [xs[0], xs[Math.floor(xs.length / 2)], xs[xs.length - 1]].filter((v, i, a) => a.indexOf(v) === i)
    .map(x => `<text x="${X(x)}" y="${H - 6}" class="gr-lbl" text-anchor="middle">${fechaCorta(x)}</text>`).join('');
  const lineaMeta = meta !== null && meta !== undefined
    ? `<line x1="${pl}" x2="${W - pr}" y1="${Y(meta)}" y2="${Y(meta)}" class="gr-meta"/><text x="${W - pr}" y="${Y(meta) - 5}" class="gr-lbl" text-anchor="end">meta ${fmt(meta)}${unidad}</text>` : '';
  const capas = series.map(s => {
    if (!s.puntos.length) return '';
    const d = s.puntos.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ');
    const puntos = s.puntos_visibles === false ? '' : s.puntos.map(p =>
      `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="3.5" style="fill:${s.color}"><title>${fechaCorta(p.x)}: ${fmt(p.y)}${unidad}</title></circle>`).join('');
    return `<path d="${d}" style="stroke:${s.color}" class="gr-line ${s.punteada ? 'dash' : ''}"/>${puntos}`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="grafica" role="img">${lineasY}${lineaMeta}${capas}${etiquetasX}</svg>`;
}

/** Barras HTML simples: datos [{ etiqueta, valor, titulo }] */
export function barrasHTML(datos, { meta = null, color = 'var(--ok)', unidad = '' } = {}) {
  if (!datos.length) return '<p class="muted small">Aún no hay datos.</p>';
  const max = Math.max(meta ? meta * 1.15 : 0, ...datos.map(d => d.valor), 1);
  return `
    <div class="kcal-chart ${datos.length > 14 ? 'dense' : ''}">
      <div class="kbars">
        ${meta ? `<div class="meta-line" style="bottom:${(meta / max) * 100}%"><span>meta ${meta}${unidad}</span></div>` : ''}
        ${datos.map(d => `<div class="kcol" title="${d.titulo || d.etiqueta}: ${d.valor}${unidad}">
          <div class="kbar" style="height:${(d.valor / max) * 100}%;background:${meta && d.valor >= meta ? 'var(--ok)' : color}"></div></div>`).join('')}
      </div>
      <div class="klabels">${datos.map(d => `<span>${d.etiqueta}</span>`).join('')}</div>
    </div>`;
}
