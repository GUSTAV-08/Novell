/**
 * Полноэкранный просмотр иллюстрации. Закрывается крестиком, Esc или касанием вне картинки.
 * Используется читалкой; галерея (этап 4) расширит его листанием.
 */
import { loadStyle } from '../core/dom.js';
import { largestUrl, imageInfo } from '../core/images.js';
import { icons } from './icons.js';

let dialog = null;

function ensureDialog() {
  if (dialog) return dialog;
  dialog = document.createElement('dialog');
  dialog.className = 'lightbox';
  dialog.setAttribute('aria-label', 'Иллюстрация');
  dialog.innerHTML = `
    <figure class="lightbox-figure">
      <img class="lightbox-image" alt="" decoding="async">
      <figcaption class="lightbox-caption"></figcaption>
    </figure>
    <button class="icon-button lightbox-close" type="button" aria-label="Закрыть">${icons.close}</button>`;
  dialog.querySelector('.lightbox-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (!event.target.closest('.lightbox-image, .lightbox-close')) dialog.close();
  });
  document.body.append(dialog);
  return dialog;
}

export async function openImage(id, { caption = '' } = {}) {
  await loadStyle('src/styles/lightbox.css');
  const box = ensureDialog();
  const image = box.querySelector('.lightbox-image');
  const info = imageInfo(id);
  image.removeAttribute('src');
  image.style.backgroundColor = info?.color ?? '';
  image.style.backgroundImage = info?.lqip ? `url(${info.lqip})` : '';
  if (info) {
    image.width = info.w;
    image.height = info.h;
  }
  image.src = largestUrl(id) ?? '';
  image.alt = caption;
  box.querySelector('.lightbox-caption').textContent = caption;
  box.showModal();
}
