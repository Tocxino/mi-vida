import { api } from '../api.js';
import { guardar } from '../lib/tabla.js';
import {
  normRutina, normEntreno, normFisDia, metasFisico, rutinasDelDia, objetivosDia, semanaFisico, diaSemana
} from '../lib/metricas.js';
import { lineaSVG, barrasHTML } from '../lib/graficas.js';
import { esc, toast, today, addDays, weekStart, fechaLarga, fechaCorta, cap, parse } from '../utils.js';

const TIPOS = { 'Gimnasio': '🏋️', 'Correr': '🏃', 'Básquetbol': '🏀', 'Otro': '⚡' };
const DIAS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const DIAS_LARGO = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

const S = {
  config: {}, rutinas: [], entrenos: [], dias: [], pesos: [],
  tab: 'hoy', fecha: today(),
  log: null,          // entrenamiento en captura
  rutEdit: null,      // rutina en edición
  ejercicio: '',      // ejercicio seleccionado en Progreso
  loaded: false
};
let root;
let timerDia = null;

// Si se guarda una entrada del diario (puede traer peso), recarga los pesos la próxima vez
document.addEventListener('mv:peso-diario', () => { S.loaded = false; });

const n = v => Number(v) || 0;
const ctx = () => ({ config: S.config, rutinas: S.rutinas, entrenamientos: S.entrenos, fisicoDiario: S.dias });
const metas = () => metasFisico(S.config);
const pesoDe = f => S.pesos.find(p => p.fecha === f)?.peso ?? null;

async function load() {
  const d = await api('fisico.data');
  S.config = d.config || {};
  S.rutinas = d.rutinas.map(normRutina);
  S.entrenos = d.entrenamientos.map(normEntreno);
  S.dias = d.fisicoDiario.map(normFisDia);
  S.pesos = d.pesos.map(p => ({ fecha: String(p.fecha).slice(0, 10), peso: n(p.peso) })).filter(p => p.peso > 0)
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
  S.loaded = true;
}

export async function render(container) {
  root = container;
  if (!S.loaded) await load();
  draw();
}

function draw() {
  const tabs = { hoy: 'Hoy', rutinas: 'Rutinas y objetivos', progreso: 'Progreso' };
  root.innerHTML = `
    <div class="tabs scroll">${Object.entries(tabs).map(([k, v]) =>
      `<button class="tab ${S.tab === k ? 'active' : ''}" data-tab="${k}">${v}</button>`).join('')}</div>
    <div id="fx-body"></div>`;
  root.querySelectorAll('[data-tab]').forEach(b => (b.onclick = () => { S.tab = b.dataset.tab; S.log = null; draw(); }));
  const body = root.querySelector('#fx-body');
  ({ hoy: drawHoy, rutinas: drawRutinas, progreso: drawProgreso })[S.tab](body);
}

/* ===================== HOY ===================== */
function drawHoy(el) {
  if (S.log) return drawLog(el);
  const f = S.fecha;
  const esHoy = f === today();
  const m = metas();
  const reg = S.dias.find(x => x.fecha === f) || { pasos: 0, agua_l: 0, estiramiento: false };
  const rutinas = rutinasDelDia(ctx(), f);
  const delDia = S.entrenos.filter(e => e.fecha === f);
  const extras = delDia.filter(e => !rutinas.some(r => r.id === e.rutina_id));
  const sem = semanaFisico(ctx(), weekStart(f), m);
  const peso = pesoDe(f);
  const pesoAnt = [...S.pesos].reverse().find(p => p.fecha < f);
  const od = objetivosDia(ctx(), f, m);

  el.innerHTML = `
    <div class="daynav">
      <button class="icon-btn" data-d="-1" aria-label="Día anterior">‹</button>
      <div class="daynav-label">
        <strong>${esHoy ? 'Hoy' : esc(cap(fechaLarga(f)))}</strong>
        <span class="muted">${esHoy ? esc(fechaLarga(f)) : '<button class="link" id="to-today">Volver a hoy</button>'}</span>
      </div>
      <button class="icon-btn" data-d="1" ${esHoy ? 'disabled' : ''} aria-label="Día siguiente">›</button>
    </div>

    <div class="fx-top">
      <form class="card peso-card" id="fx-peso">
        <h3 class="card-title">⚖️ Peso</h3>
        ${peso === null ? `<div class="banner warn-banner small">Falta registrar tu peso ${esHoy ? 'de hoy' : 'de este día'}</div>` : ''}
        <div class="peso-row">
          <input name="peso" type="number" step="0.1" min="20" max="400" inputmode="decimal" placeholder="kg" value="${peso ?? ''}">
          <span class="muted">kg</span>
          <button class="btn small">${peso === null ? 'Guardar' : 'Actualizar'}</button>
        </div>
        ${peso !== null && pesoAnt ? `<span class="small ${peso - pesoAnt.peso > 0 ? 'warn' : 'pos'}">${peso - pesoAnt.peso > 0 ? '▲' : peso - pesoAnt.peso < 0 ? '▼' : '='} ${Math.abs(peso - pesoAnt.peso).toFixed(1)} kg vs ${fechaCorta(pesoAnt.fecha)}</span>` : ''}
        <span class="muted small">También se guarda en tu Diario.</span>
      </form>

      <div class="card obj-card">
        <div class="form-head"><h3 class="card-title">🎯 Objetivos diarios</h3>
          <strong class="${od?.score >= 1 ? 'pos' : ''}">${od ? Math.round(od.score * 100) + '%' : '—'}</strong></div>
        <div class="obj">
          <div class="obj-head"><span>👟 Pasos</span><span class="muted small">${(reg.pasos || 0).toLocaleString('es-MX')} / ${m.pasos.toLocaleString('es-MX')}</span></div>
          <div class="bar" style="--c:#7c9cff"><span style="width:${Math.min(1, reg.pasos / m.pasos) * 100}%"></span></div>
          <input class="num wide" type="number" min="0" step="1" inputmode="numeric" data-obj="pasos" value="${reg.pasos || ''}" placeholder="Pasos del día">
        </div>
        <div class="obj">
          <div class="obj-head"><span>💧 Agua</span><span class="muted small">${(reg.agua_l || 0).toFixed(2).replace(/\.?0+$/, '')} / ${m.agua} L</span></div>
          <div class="bar" style="--c:#4cc9f0"><span style="width:${Math.min(1, reg.agua_l / m.agua) * 100}%"></span></div>
          <div class="agua-btns">
            <button class="btn small" data-agua="-0.25">−</button>
            <button class="btn small" data-agua="0.25">+250 ml</button>
            <button class="btn small" data-agua="0.5">+500 ml</button>
            <button class="btn small" data-agua="1">+1 L</button>
          </div>
        </div>
        ${m.estiramiento ? `
        <label class="obj check-line">
          <button type="button" class="check ${reg.estiramiento ? 'on' : ''}" style="--c:#3ecf8e" data-estir>✓</button>
          <span>🧘 Estiramiento completo</span>
        </label>` : ''}
      </div>
    </div>

    <div class="card">
      <h3 class="card-title">${rutinas.length ? `Rutina del ${DIAS_LARGO[diaSemana(f) - 1]}` : 'Día de descanso 😴'}</h3>
      ${rutinas.length ? rutinas.map(r => {
        const e = delDia.find(x => x.rutina_id === r.id);
        return `<div class="rut-day ${e ? 'done' : ''}">
          <div class="rut-info">
            <b>${TIPOS[r.tipo]} ${esc(r.nombre)}</b>
            <span class="muted small">${r.ejercicios.length ? r.ejercicios.map(x => esc(x.nombre)).join(' · ') : r.tipo}</span>
            ${e ? `<span class="small pos">✓ Registrado${resumenEntreno(e)}</span>` : ''}
          </div>
          ${e ? `<button class="btn small ghost" data-ver="${e.id}">Ver / editar</button>`
            : `<button class="btn small primary" data-hacer="${r.id}">Registrar</button>`}
        </div>`;
      }).join('') : '<p class="muted small">Hoy no tienes rutina asignada, así que no cuenta en tu telaraña. Si entrenaste, regístralo como extra.</p>'}
      ${extras.map(e => `
        <div class="rut-day done">
          <div class="rut-info"><b>${TIPOS[e.tipo]} ${esc(e.titulo || e.tipo)}</b><span class="small pos">✓ Extra${resumenEntreno(e)}</span></div>
          <button class="btn small ghost" data-ver="${e.id}">Ver / editar</button>
        </div>`).join('')}
      <div class="extra-btns">
        <span class="muted small">Entrenamiento extra:</span>
        ${Object.entries(TIPOS).map(([t, i]) => `<button class="btn small ghost" data-extra="${t}">${i} ${t}</button>`).join('')}
      </div>
    </div>

    <div class="card">
      <h3 class="card-title">Esta semana</h3>
      ${[['🏋️ Gimnasio', sem.gym, m.gym, ''], ['🏀 Básquetbol', sem.basquet, m.basquet, ''], ['🏃 Correr', +sem.km.toFixed(1), m.km, ' km']].map(([l, v, meta, u]) => `
        <div class="obj">
          <div class="obj-head"><span>${l}</span><span class="small ${v >= meta ? 'pos' : 'muted'}">${v}${u} / ${meta}${u}</span></div>
          <div class="bar" style="--c:${v >= meta ? 'var(--ok)' : 'var(--accent)'}"><span style="width:${meta ? Math.min(1, v / meta) * 100 : 0}%"></span></div>
        </div>`).join('')}
      <div class="week-strip">${[0, 1, 2, 3, 4, 5, 6].map(i => {
        const d = addDays(weekStart(f), i);
        const prog = rutinasDelDia(ctx(), d);
        const hechos = S.entrenos.filter(e => e.fecha === d);
        const cumplido = prog.length && prog.every(r => hechos.some(e => e.rutina_id === r.id));
        const cls = d > today() ? 'future' : cumplido ? 'ok' : prog.length ? (d < today() ? 'miss' : '') : hechos.length ? 'ok' : 'rest';
        return `<button class="ws-day ${cls} ${d === f ? 'sel' : ''}" data-ir="${d}"><span>${DIAS[i]}</span><i>${hechos.map(e => TIPOS[e.tipo]).join('') || (prog.length ? '·' : '')}</i></button>`;
      }).join('')}</div>
    </div>`;

  // Navegación
  el.querySelectorAll('[data-d]').forEach(b => (b.onclick = () => {
    const x = addDays(S.fecha, Number(b.dataset.d));
    if (x <= today()) { S.fecha = x; draw(); }
  }));
  el.querySelector('#to-today')?.addEventListener('click', () => { S.fecha = today(); draw(); });
  el.querySelectorAll('[data-ir]').forEach(b => (b.onclick = () => { if (b.dataset.ir <= today()) { S.fecha = b.dataset.ir; draw(); } }));

  // Peso
  el.querySelector('#fx-peso').onsubmit = async ev => {
    ev.preventDefault();
    const v = n(ev.target.peso.value);
    if (!(v > 20 && v < 400)) return toast('Escribe tu peso en kg', 'error');
    try {
      await api('fisico.peso', { fecha: f, peso: v });
      S.pesos = S.pesos.filter(p => p.fecha !== f).concat({ fecha: f, peso: Math.round(v * 10) / 10 }).sort((a, b) => a.fecha.localeCompare(b.fecha));
      document.dispatchEvent(new CustomEvent('mv:peso', { detail: { fecha: f, peso: Math.round(v * 10) / 10 } }));
      toast('Peso guardado', 'ok');
      draw();
    } catch (e) { toast(e.message, 'error'); }
  };

  // Objetivos diarios (se guardan solos)
  el.querySelectorAll('[data-obj]').forEach(i => (i.onchange = () => setDia({ pasos: Math.max(0, Math.round(n(i.value))) })));
  el.querySelectorAll('[data-agua]').forEach(b => (b.onclick = () => setDia({ agua_l: Math.max(0, Math.round((reg.agua_l + Number(b.dataset.agua)) * 100) / 100) })));
  el.querySelector('[data-estir]')?.addEventListener('click', () => setDia({ estiramiento: !reg.estiramiento }));

  // Entrenamientos
  el.querySelectorAll('[data-hacer]').forEach(b => (b.onclick = () => abrirLog(S.rutinas.find(r => r.id === b.dataset.hacer))));
  el.querySelectorAll('[data-extra]').forEach(b => (b.onclick = () => abrirLog(null, b.dataset.extra)));
  el.querySelectorAll('[data-ver]').forEach(b => (b.onclick = () => {
    const e = S.entrenos.find(x => x.id === b.dataset.ver);
    S.log = JSON.parse(JSON.stringify(e));
    draw();
  }));
}

function resumenEntreno(e) {
  const p = [];
  if (e.distancia_km) p.push(`${e.distancia_km} km`);
  if (e.duracion_min) p.push(`${e.duracion_min} min`);
  const series = e.detalle.reduce((s, x) => s + (x.sets?.length || 0), 0);
  if (series) p.push(`${series} series`);
  return p.length ? ' · ' + p.join(' · ') : '';
}

function setDia(cambio) {
  const f = S.fecha;
  let r = S.dias.find(x => x.fecha === f);
  if (!r) { r = { fecha: f, pasos: 0, agua_l: 0, estiramiento: false }; S.dias.push(r); }
  Object.assign(r, cambio);
  draw();
  clearTimeout(timerDia);
  timerDia = setTimeout(async () => {
    try {
      const saved = normFisDia(await api('fisico.dia', { fecha: f, pasos: r.pasos, agua_l: r.agua_l, estiramiento: r.estiramiento }));
      Object.assign(r, saved);
    } catch (e) { toast('No se guardó: ' + e.message, 'error'); }
  }, 600);
}

/* ----- Captura de entrenamiento ----- */
/** Últimas series registradas de un ejercicio (para precargar) */
function ultimoEjercicio(nombre) {
  const key = nombre.trim().toLowerCase();
  const prev = [...S.entrenos].sort((a, b) => b.fecha.localeCompare(a.fecha))
    .flatMap(e => e.detalle.map(d => ({ ...d, fecha: e.fecha })))
    .find(d => (d.ejercicio || '').trim().toLowerCase() === key && d.sets?.length);
  return prev || null;
}

function abrirLog(rutina, tipo) {
  const t = rutina?.tipo || tipo;
  S.log = {
    fecha: S.fecha, rutina_id: rutina?.id || '', tipo: t, titulo: rutina?.nombre || '',
    duracion_min: '', distancia_km: '', notas: '',
    detalle: (rutina?.ejercicios || []).map(x => {
      const prev = ultimoEjercicio(x.nombre);
      const series = Math.max(1, n(x.series) || prev?.sets.length || 3);
      return {
        ejercicio: x.nombre,
        sets: Array.from({ length: series }, (_, i) => ({
          reps: prev?.sets[i]?.reps ?? x.reps ?? '',
          peso: prev?.sets[i]?.peso ?? x.peso ?? ''
        }))
      };
    })
  };
  draw();
}

function drawLog(el) {
  const L = S.log;
  const conSeries = L.tipo === 'Gimnasio' || L.detalle.length;
  el.innerHTML = `
    <button class="link" id="log-back">‹ Volver</button>
    <form class="card form" id="log-form" style="margin-top:12px">
      <h3 class="card-title">${TIPOS[L.tipo]} ${L.id ? 'Editar' : 'Registrar'} ${esc(L.titulo || L.tipo)} · ${esc(fechaLarga(L.fecha))}</h3>
      ${L.rutina_id ? '' : `<label>Nombre (opcional)<input name="titulo" maxlength="60" value="${esc(L.titulo)}" placeholder="Ej. Partido con amigos"></label>`}
      <div class="row">
        ${L.tipo === 'Correr' ? `<label>Distancia (km)<input name="distancia_km" type="number" min="0" step="0.01" inputmode="decimal" value="${L.distancia_km}"></label>` : ''}
        <label>Duración (min)<input name="duracion_min" type="number" min="0" step="1" inputmode="numeric" value="${L.duracion_min}"></label>
        ${L.tipo === 'Correr' ? `<div class="ritmo muted small" id="ritmo">${ritmo(L)}</div>` : ''}
      </div>

      ${conSeries ? `
        <div class="ej-list">
          ${L.detalle.map((d, i) => `
            <div class="ej-card">
              <div class="ej-head">
                <input class="ej-name" data-ejn="${i}" value="${esc(d.ejercicio)}" placeholder="Ejercicio">
                <button type="button" class="icon-btn small" data-ejdel="${i}" title="Quitar ejercicio">✕</button>
              </div>
              <div class="sets">
                <div class="set-row head"><span>#</span><span>Reps</span><span>Peso (kg)</span><span></span></div>
                ${d.sets.map((s, j) => `
                  <div class="set-row">
                    <span class="muted">${j + 1}</span>
                    <input type="number" min="0" step="1" inputmode="numeric" data-set="${i}.${j}.reps" value="${s.reps}">
                    <input type="number" min="0" step="any" inputmode="decimal" data-set="${i}.${j}.peso" value="${s.peso}">
                    <button type="button" class="icon-btn small" data-setdel="${i}.${j}" title="Quitar serie">−</button>
                  </div>`).join('')}
              </div>
              <button type="button" class="link" data-setadd="${i}">+ Serie</button>
              ${(() => { const p = ultimoEjercicio(d.ejercicio); return p && p.fecha !== L.fecha ? `<p class="hint">Última vez (${fechaCorta(p.fecha)}): ${p.sets.map(s => `${s.reps}×${s.peso || 0}kg`).join(', ')}</p>` : ''; })()}
            </div>`).join('')}
        </div>
        <button type="button" class="btn small ghost" id="ej-add">+ Agregar ejercicio</button>` : ''}

      <label>Notas<input name="notas" maxlength="300" value="${esc(L.notas)}" placeholder="¿Cómo te sentiste?"></label>
      <div class="form-actions">
        ${L.id ? '<button type="button" class="btn ghost danger" id="log-del">Borrar</button>' : ''}
        <button class="btn primary" type="submit">Guardar entrenamiento</button>
      </div>
    </form>`;

  const form = el.querySelector('#log-form');
  const leer = () => {
    const fd = Object.fromEntries(new FormData(form));
    ['titulo', 'duracion_min', 'distancia_km', 'notas'].forEach(k => { if (k in fd) L[k] = fd[k]; });
  };
  el.querySelector('#log-back').onclick = () => { S.log = null; draw(); };
  form.querySelectorAll('[data-ejn]').forEach(i => (i.oninput = () => { L.detalle[+i.dataset.ejn].ejercicio = i.value; }));
  form.querySelectorAll('[data-set]').forEach(i => (i.oninput = () => {
    const [a, b, k] = i.dataset.set.split('.');
    L.detalle[+a].sets[+b][k] = i.value === '' ? '' : Number(i.value);
  }));
  form.querySelectorAll('[data-setadd]').forEach(b => (b.onclick = () => {
    leer();
    const sets = L.detalle[+b.dataset.setadd].sets;
    sets.push({ ...(sets[sets.length - 1] || { reps: '', peso: '' }) });
    draw();
  }));
  form.querySelectorAll('[data-setdel]').forEach(b => (b.onclick = () => {
    leer();
    const [a, j] = b.dataset.setdel.split('.').map(Number);
    L.detalle[a].sets.splice(j, 1);
    if (!L.detalle[a].sets.length) L.detalle.splice(a, 1);
    draw();
  }));
  form.querySelectorAll('[data-ejdel]').forEach(b => (b.onclick = () => { leer(); L.detalle.splice(+b.dataset.ejdel, 1); draw(); }));
  el.querySelector('#ej-add')?.addEventListener('click', () => {
    leer();
    L.detalle.push({ ejercicio: '', sets: [{ reps: '', peso: '' }] });
    draw();
    const ins = root.querySelectorAll('.ej-name');
    ins[ins.length - 1]?.focus();
  });
  form.querySelectorAll('input[name=distancia_km], input[name=duracion_min]').forEach(i => (i.oninput = () => {
    leer();
    const r = root.querySelector('#ritmo');
    if (r) r.textContent = ritmo(L);
  }));
  el.querySelector('#log-del')?.addEventListener('click', async () => {
    if (!confirm('¿Borrar este entrenamiento?')) return;
    try {
      await api('tabla.delete', { tabla: 'Entrenamientos', id: L.id });
      S.entrenos = S.entrenos.filter(x => x.id !== L.id);
      S.log = null;
      toast('Entrenamiento borrado', 'ok');
      draw();
    } catch (e) { toast(e.message, 'error'); }
  });
  form.onsubmit = async ev => {
    ev.preventDefault();
    leer();
    const detalle = L.detalle
      .map(d => ({ ejercicio: String(d.ejercicio || '').trim(), sets: d.sets.filter(s => s.reps !== '' || s.peso !== '').map(s => ({ reps: n(s.reps), peso: n(s.peso) })) }))
      .filter(d => d.ejercicio && d.sets.length);
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const saved = normEntreno(await guardar('Entrenamientos', L.id, {
        fecha: L.fecha, rutina_id: L.rutina_id, tipo: L.tipo, titulo: L.titulo,
        duracion_min: L.duracion_min, distancia_km: L.distancia_km, notas: L.notas, detalle: JSON.stringify(detalle)
      }));
      const i = S.entrenos.findIndex(x => x.id === saved.id);
      if (i >= 0) S.entrenos[i] = saved; else S.entrenos.push(saved);
      S.log = null;
      toast('Entrenamiento guardado 💪', 'ok');
      draw();
    } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
  };
}

function ritmo(L) {
  const km = n(L.distancia_km), min = n(L.duracion_min);
  if (!km || !min) return '';
  const p = min / km;
  return `Ritmo: ${Math.floor(p)}:${String(Math.round((p % 1) * 60)).padStart(2, '0')} min/km`;
}

/* ===================== RUTINAS Y OBJETIVOS ===================== */
function drawRutinas(el) {
  const activas = S.rutinas.filter(r => r.activo);
  const archivadas = S.rutinas.filter(r => !r.activo);
  const R = S.rutEdit;
  const m = metas();
  el.innerHTML = `
    <div class="card">
      <h3 class="card-title">Semana</h3>
      <div class="week-plan">${DIAS_LARGO.map((d, i) => {
        const rs = activas.filter(r => r.dias.includes(i + 1));
        return `<div class="wp-day"><b>${cap(d).slice(0, 3)}</b>${rs.map(r => `<span class="wp-rut">${TIPOS[r.tipo]} ${esc(r.nombre)}</span>`).join('') || '<span class="muted small">Descanso</span>'}</div>`;
      }).join('')}</div>
    </div>

    ${R ? formRutina(R) : '<button class="btn primary" id="rut-new">+ Nueva rutina</button>'}

    <h3 class="group">Mis rutinas</h3>
    <div class="list">${activas.map(rutinaRow).join('') || '<p class="muted">Crea tu primera rutina, por ejemplo "Pierna" los lunes y jueves.</p>'}</div>
    ${archivadas.length ? `<h3 class="group">Archivadas</h3><div class="list">${archivadas.map(rutinaRow).join('')}</div>` : ''}

    <form class="card form" id="obj-form" style="margin-top:20px">
      <h3 class="card-title">Objetivos mínimos</h3>
      <div class="row four">
        <label>Pasos diarios<input name="meta_pasos" type="number" min="0" step="500" value="${m.pasos}"></label>
        <label>Agua diaria (L)<input name="meta_agua_l" type="number" min="0" step="0.25" value="${m.agua}"></label>
        <label class="check-label"><input type="checkbox" name="meta_estiramiento" ${m.estiramiento ? 'checked' : ''}> Estiramiento diario</label>
      </div>
      <div class="row four">
        <label>Gimnasio por semana<input name="meta_gym_semana" type="number" min="0" step="1" value="${m.gym}"></label>
        <label>Básquet por semana<input name="meta_basquet_semana" type="number" min="0" step="1" value="${m.basquet}"></label>
        <label>Km corriendo por semana<input name="meta_km_semana" type="number" min="0" step="0.5" value="${m.km}"></label>
      </div>
      <p class="hint">El área <b>Físico</b> de tu telaraña promedia: rutinas cumplidas en los días que tienen rutina, objetivos diarios, objetivos semanales y cualquier hábito de Físico que conserves. Los días de descanso no cuentan.</p>
      <div class="form-actions"><button class="btn primary">Guardar objetivos</button></div>
    </form>`;

  el.querySelector('#rut-new')?.addEventListener('click', () => {
    S.rutEdit = { nombre: '', tipo: 'Gimnasio', dias: [], ejercicios: [{ nombre: '', series: 3, reps: 10, peso: '' }] };
    draw();
  });
  el.querySelectorAll('[data-redit]').forEach(b => (b.onclick = () => {
    S.rutEdit = JSON.parse(JSON.stringify(S.rutinas.find(r => r.id === b.dataset.redit)));
    draw();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));
  el.querySelectorAll('[data-rarch]').forEach(b => (b.onclick = async () => {
    const r = S.rutinas.find(x => x.id === b.dataset.rarch);
    await guardarRutina({ ...r, activo: !r.activo });
  }));
  if (R) bindRutina(el);

  el.querySelector('#obj-form').onsubmit = async ev => {
    ev.preventDefault();
    const f = ev.target;
    const valores = {
      meta_pasos: n(f.meta_pasos.value), meta_agua_l: n(f.meta_agua_l.value), meta_estiramiento: f.meta_estiramiento.checked ? 1 : 0,
      meta_gym_semana: n(f.meta_gym_semana.value), meta_basquet_semana: n(f.meta_basquet_semana.value), meta_km_semana: n(f.meta_km_semana.value)
    };
    const btn = f.querySelector('button');
    btn.disabled = true;
    try {
      for (const [clave, valor] of Object.entries(valores)) await api('config.set', { clave, valor });
      Object.assign(S.config, valores);
      toast('Objetivos guardados', 'ok');
      draw();
    } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
  };
}

function rutinaRow(r) {
  return `
    <div class="mov ${r.activo ? '' : 'archived'}">
      <span class="rut-ico">${TIPOS[r.tipo]}</span>
      <div class="mov-main">
        <strong>${esc(r.nombre)}</strong>
        <span class="muted small">${r.dias.length ? r.dias.sort().map(d => cap(DIAS_LARGO[d - 1]).slice(0, 3)).join(', ') : 'Sin días asignados'}${r.ejercicios.length ? ` · ${r.ejercicios.length} ejercicio(s)` : ''}</span>
      </div>
      ${r.activo ? `<button class="icon-btn small" data-redit="${r.id}" title="Editar">✎</button>` : ''}
      <button class="btn small ghost" data-rarch="${r.id}">${r.activo ? 'Archivar' : 'Reactivar'}</button>
    </div>`;
}

function formRutina(R) {
  return `
    <form class="card form" id="rut-form">
      <h3 class="card-title">${R.id ? 'Editar rutina' : 'Nueva rutina'}</h3>
      <div class="row">
        <label>Nombre<input name="nombre" required maxlength="50" value="${esc(R.nombre)}" placeholder="Ej. Pierna, Empuje, Fondo 5 km, Básquet"></label>
        <label>Tipo<select name="tipo">${Object.keys(TIPOS).map(t => `<option ${R.tipo === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      </div>
      <div>
        <div class="loc-title">¿Qué días?</div>
        <div class="dias-pick">${DIAS.map((d, i) => `<button type="button" class="${R.dias.includes(i + 1) ? 'on' : ''}" data-dia="${i + 1}" title="${DIAS_LARGO[i]}">${d}</button>`).join('')}</div>
      </div>
      <div>
        <div class="loc-title">Ejercicios ${R.tipo === 'Gimnasio' ? '' : '(opcional)'}</div>
        <div class="ej-plan">
          <div class="ej-plan-row head"><span>Ejercicio</span><span>Series</span><span>Reps</span><span>Peso kg</span><span></span></div>
          ${R.ejercicios.map((x, i) => `
            <div class="ej-plan-row">
              <input data-ej="${i}.nombre" value="${esc(x.nombre)}" placeholder="Ej. Sentadilla">
              <input data-ej="${i}.series" type="number" min="1" step="1" value="${x.series ?? ''}">
              <input data-ej="${i}.reps" type="number" min="0" step="1" value="${x.reps ?? ''}">
              <input data-ej="${i}.peso" type="number" min="0" step="any" value="${x.peso ?? ''}">
              <button type="button" class="icon-btn small" data-ejq="${i}">✕</button>
            </div>`).join('')}
        </div>
        <button type="button" class="link" id="ej-plan-add">+ Agregar ejercicio</button>
      </div>
      <div class="form-actions">
        <button type="button" class="btn ghost" id="rut-cancel">Cancelar</button>
        <button class="btn primary" type="submit">Guardar rutina</button>
      </div>
    </form>`;
}

function bindRutina(el) {
  const R = S.rutEdit;
  const form = el.querySelector('#rut-form');
  const leer = () => { R.nombre = form.nombre.value; R.tipo = form.tipo.value; };
  form.tipo.onchange = () => { leer(); draw(); };
  form.querySelectorAll('[data-dia]').forEach(b => (b.onclick = () => {
    leer();
    const d = Number(b.dataset.dia);
    R.dias = R.dias.includes(d) ? R.dias.filter(x => x !== d) : [...R.dias, d];
    draw();
  }));
  form.querySelectorAll('[data-ej]').forEach(i => (i.oninput = () => {
    const [k, campo] = i.dataset.ej.split('.');
    R.ejercicios[+k][campo] = campo === 'nombre' ? i.value : (i.value === '' ? '' : Number(i.value));
  }));
  form.querySelectorAll('[data-ejq]').forEach(b => (b.onclick = () => { leer(); R.ejercicios.splice(+b.dataset.ejq, 1); draw(); }));
  form.querySelector('#ej-plan-add').onclick = () => {
    leer();
    R.ejercicios.push({ nombre: '', series: 3, reps: 10, peso: '' });
    draw();
    const ins = root.querySelectorAll('[data-ej$=".nombre"]');
    ins[ins.length - 1]?.focus();
  };
  form.querySelector('#rut-cancel').onclick = () => { S.rutEdit = null; draw(); };
  form.onsubmit = async ev => {
    ev.preventDefault();
    leer();
    if (!R.dias.length && !confirm('Esta rutina no tiene días asignados, así que no aparecerá en "Hoy". ¿Guardar así?')) return;
    await guardarRutina({ ...R, activo: R.activo ?? true });
    S.rutEdit = null;
    draw();
  };
}

async function guardarRutina(r) {
  try {
    const saved = normRutina(await guardar('Rutinas', r.id, {
      nombre: r.nombre, tipo: r.tipo, dias: [...r.dias].sort().join(','), activo: r.activo,
      creado: r.creado || today(),
      ejercicios: JSON.stringify(r.ejercicios.filter(x => String(x.nombre || '').trim()))
    }));
    const i = S.rutinas.findIndex(x => x.id === saved.id);
    if (i >= 0) S.rutinas[i] = saved; else S.rutinas.push(saved);
    toast('Rutina guardada', 'ok');
    draw();
  } catch (e) { toast(e.message, 'error'); }
}

/* ===================== PROGRESO ===================== */
function mediaMovil(puntos, dias = 7) {
  return puntos.map(p => {
    const desde = addDays(p.x, -(dias - 1));
    const v = puntos.filter(q => q.x >= desde && q.x <= p.x);
    return { x: p.x, y: v.reduce((s, q) => s + q.y, 0) / v.length };
  });
}

function drawProgreso(el) {
  const hoy = today();
  const pesos = S.pesos.filter(p => p.fecha >= addDays(hoy, -120)).map(p => ({ x: p.fecha, y: p.peso }));
  const ult = S.pesos[S.pesos.length - 1];
  const hace = d => [...S.pesos].reverse().find(p => p.fecha <= addDays(hoy, -d));
  const cambio = d => (ult && hace(d) ? ult.peso - hace(d).peso : null);
  const fmtC = c => (c === null ? '—' : `${c > 0 ? '+' : ''}${c.toFixed(1)} kg`);

  // Ejercicios registrados
  const nombres = [...new Set(S.entrenos.flatMap(e => e.detalle.map(d => d.ejercicio)).filter(Boolean))].sort();
  if (!S.ejercicio || !nombres.includes(S.ejercicio)) S.ejercicio = nombres[0] || '';
  const sesiones = S.entrenos.flatMap(e => e.detalle.filter(d => d.ejercicio === S.ejercicio).map(d => ({ fecha: e.fecha, sets: d.sets })))
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
  const maxPeso = sesiones.map(s => ({ x: s.fecha, y: Math.max(...s.sets.map(x => n(x.peso))) }));
  const volumen = sesiones.map(s => ({ x: s.fecha, y: s.sets.reduce((t, x) => t + n(x.reps) * n(x.peso), 0) }));

  // Km por semana (12 semanas) y pasos (30 días)
  const semanas = [];
  for (let i = 11; i >= 0; i--) {
    const ws = addDays(weekStart(hoy), -7 * i);
    const s = semanaFisico(ctx(), ws);
    semanas.push({ ws, ...s });
  }
  const pasos = [];
  for (let i = 29; i >= 0; i--) {
    const f = addDays(hoy, -i);
    pasos.push({ etiqueta: parse(f).getDate(), titulo: fechaCorta(f), valor: S.dias.find(d => d.fecha === f)?.pasos || 0 });
  }
  const m = metas();

  el.innerHTML = `
    <div class="card">
      <div class="form-head"><h3 class="card-title">⚖️ Peso</h3><span class="muted small">últimos 4 meses · línea punteada = promedio de 7 días</span></div>
      <div class="stats" style="margin-bottom:12px">
        <div><strong>${ult ? ult.peso.toFixed(1) + ' kg' : '—'}</strong><span>${ult ? 'último · ' + fechaCorta(ult.fecha) : 'sin registros'}</span></div>
        <div><strong>${fmtC(cambio(7))}</strong><span>en 7 días</span></div>
        <div><strong>${fmtC(cambio(30))}</strong><span>en 30 días</span></div>
        <div><strong>${pesos.length ? Math.min(...pesos.map(p => p.y)).toFixed(1) + '–' + Math.max(...pesos.map(p => p.y)).toFixed(1) : '—'}</strong><span>rango (kg)</span></div>
      </div>
      ${lineaSVG([{ puntos: pesos, color: '#7c9cff' }, { puntos: mediaMovil(pesos), color: '#f5c542', punteada: true, puntos_visibles: false }], { unidad: ' kg' })}
    </div>

    <div class="card">
      <div class="form-head">
        <h3 class="card-title">🏋️ Progreso por ejercicio</h3>
        ${nombres.length ? `<select id="ej-sel" class="inline-select">${nombres.map(x => `<option ${x === S.ejercicio ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>` : ''}
      </div>
      ${nombres.length ? `
        <div class="mood-legend" style="margin-bottom:8px"><span><i style="background:#3ecf8e"></i>Peso máximo por sesión (kg)</span></div>
        ${lineaSVG([{ puntos: maxPeso, color: '#3ecf8e' }], { unidad: ' kg', alto: 200 })}
        <div class="mood-legend" style="margin:8px 0"><span><i style="background:#b98cff"></i>Volumen por sesión (reps × kg)</span></div>
        ${lineaSVG([{ puntos: volumen, color: '#b98cff' }], { alto: 160, decimales: 0 })}
        <div class="table-wrap"><table class="tbl">
          <thead><tr><th>Fecha</th><th>Series</th><th>Máximo</th><th>Volumen</th></tr></thead>
          <tbody>${[...sesiones].reverse().slice(0, 8).map((s, i) => `<tr><td>${fechaCorta(s.fecha)}</td>
            <td>${s.sets.map(x => `${x.reps}×${x.peso}`).join(', ')}</td><td>${maxPeso[maxPeso.length - 1 - i].y} kg</td><td>${Math.round(volumen[volumen.length - 1 - i].y)}</td></tr>`).join('')}</tbody>
        </table></div>` : '<p class="muted small">Registra entrenamientos con series para ver tu progreso.</p>'}
    </div>

    <div class="card">
      <h3 class="card-title">🏃 Kilómetros por semana</h3>
      ${barrasHTML(semanas.map(s => ({ etiqueta: fechaCorta(s.ws).split(' ')[0], titulo: 'Semana del ' + fechaCorta(s.ws), valor: +s.km.toFixed(1) })), { meta: m.km, unidad: ' km', color: '#7c9cff' })}
    </div>

    <div class="card">
      <h3 class="card-title">📅 Entrenamientos por semana</h3>
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>Semana</th><th>🏋️ Gym</th><th>🏀 Básquet</th><th>🏃 Km</th><th>Cumplimiento</th></tr></thead>
        <tbody>${[...semanas].reverse().slice(0, 8).map(s => `<tr><td>${fechaCorta(s.ws)}</td>
          <td class="${s.gym >= m.gym ? 'pos' : ''}">${s.gym}/${m.gym}</td><td class="${s.basquet >= m.basquet ? 'pos' : ''}">${s.basquet}/${m.basquet}</td>
          <td class="${s.km >= m.km ? 'pos' : ''}">${s.km.toFixed(1)}/${m.km}</td><td>${s.score === null ? '—' : Math.round(s.score * 100) + '%'}</td></tr>`).join('')}</tbody>
      </table></div>
    </div>

    <div class="card">
      <h3 class="card-title">👟 Pasos (30 días)</h3>
      ${barrasHTML(pasos, { meta: m.pasos, color: '#5b6b9a' })}
    </div>`;

  el.querySelector('#ej-sel')?.addEventListener('change', e => { S.ejercicio = e.target.value; draw(); });
}
