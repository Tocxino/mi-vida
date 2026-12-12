import { driveImg } from '../utils.js';

/** Visor de fotos a pantalla completa con flechas */
export function abrirLightbox(ids, i = 0, titulo = '') {
  let idx = i;
  const el = document.createElement('div');
  el.className = 'lightbox';
  const pintar = () => {
    el.innerHTML = `
      <button class="lb-close" aria-label="Cerrar">✕</button>
      ${ids.length > 1 ? '<button class="lb-prev" aria-label="Anterior">‹</button><button class="lb-next" aria-label="Siguiente">›</button>' : ''}
      <figure>
        <img src="${driveImg(ids[idx], 1600)}" alt="" referrerpolicy="no-referrer">
        <figcaption>${titulo ? titulo + ' · ' : ''}${idx + 1} / ${ids.length}
          · <a href="https://drive.google.com/file/d/${ids[idx]}/view" target="_blank" rel="noopener">Abrir en Drive</a></figcaption>
      </figure>`;
    el.querySelector('.lb-close').onclick = cerrar;
    el.querySelector('.lb-prev')?.addEventListener('click', e => { e.stopPropagation(); idx = (idx - 1 + ids.length) % ids.length; pintar(); });
    el.querySelector('.lb-next')?.addEventListener('click', e => { e.stopPropagation(); idx = (idx + 1) % ids.length; pintar(); });
  };
  const tecla = e => {
    if (e.key === 'Escape') cerrar();
    if (e.key === 'ArrowLeft') el.querySelector('.lb-prev')?.click();
    if (e.key === 'ArrowRight') el.querySelector('.lb-next')?.click();
  };
  function cerrar() { el.remove(); document.removeEventListener('keydown', tecla); }
  el.onclick = e => { if (e.target === el) cerrar(); };
  document.addEventListener('keydown', tecla);
  pintar();
  document.body.appendChild(el);
}
