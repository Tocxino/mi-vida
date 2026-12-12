/**
 * Gráfica de telaraña (radar) en SVG.
 * labels: ['Mente', ...]  series: [{ values: [0–10 | null], color, nombre }]
 */
export function radarSVG(labels, series, { size = 340, max = 10, colores = {} } = {}) {
  const c = size / 2, r = size / 2 - 58;
  const N = labels.length;
  const ang = i => -Math.PI / 2 + (i * 2 * Math.PI) / N;
  const pt = (i, v) => [c + Math.cos(ang(i)) * r * (v / max), c + Math.sin(ang(i)) * r * (v / max)];
  const poly = vals => vals.map((v, i) => pt(i, v ?? 0).map(x => x.toFixed(1)).join(',')).join(' ');

  const anillos = [2, 4, 6, 8, 10].map(v =>
    `<polygon points="${poly(labels.map(() => v))}" class="rd-ring"/>`).join('');
  const ejes = labels.map((_, i) => { const [x, y] = pt(i, max); return `<line x1="${c}" y1="${c}" x2="${x}" y2="${y}" class="rd-axis"/>`; }).join('');
  const etiquetas = labels.map((l, i) => {
    const [x, y] = pt(i, max * 1.2);
    const v = series[0]?.values[i];
    const anchor = Math.abs(x - c) < 10 ? 'middle' : x > c ? 'start' : 'end';
    return `<text x="${x}" y="${y}" text-anchor="${anchor}" class="rd-label" style="fill:${colores[l] || 'currentColor'}">${l}</text>
      <text x="${x}" y="${y + 16}" text-anchor="${anchor}" class="rd-val">${v === null || v === undefined ? '—' : v.toFixed(1)}</text>`;
  }).join('');
  const capas = [...series].reverse().map((s, k) => {
    const principal = k === series.length - 1;
    return `<polygon points="${poly(s.values)}" style="fill:${s.color};fill-opacity:${principal ? 0.28 : 0.08};stroke:${s.color};stroke-width:${principal ? 2.5 : 1.5}" ${principal ? '' : 'stroke-dasharray="5 4"'}/>
      ${principal ? s.values.map((v, i) => { const [x, y] = pt(i, v ?? 0); return `<circle cx="${x}" cy="${y}" r="4" style="fill:${s.color}"/>`; }).join('') : ''}`;
  }).join('');

  return `<svg viewBox="0 0 ${size} ${size}" class="radar" role="img" aria-label="Telaraña de áreas de vida">
    ${anillos}${ejes}${capas}${etiquetas}</svg>`;
}
