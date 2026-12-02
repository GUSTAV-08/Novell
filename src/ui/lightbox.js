/**
 * Полноэкранный просмотр иллюстраций: одна картинка или серия (галерея) с листанием
 * стрелками, клавишами ← → и свайпом. Закрывается крестиком, Esc или касанием вне картинки.
 */
import { loadStyle } from '../core/dom.js';
import { largestUrl, imageInfo } from '../core/images.js';
import { escapeHtml } from '../lib/markdown.js';
import { wrapIndex } from '../lib/gallery.js';
import { icons } from './icons.js';

let dialog = null;
let session = null; // { items, index, onChange, onClose }

function show(index) {
  const { items } = session;
  session.index = wrapIndex(index, items.length);
  const item = items[session.index];
  const image = dialog.querySelector('.lightbox-image');
  const info = imageInfo(item.image);
  image.removeAttribute('src');
  image.style.backgroundColor = info?.color ?? '';
  image.style.backgroundImage = info?.lqip ? `url(${info.lqip})` : '';
  if (info) {
    image.width = info.w;
    image.height = info.h;
  }
  image.src = largestUrl(item.image) ?? '';
  image.alt = item.title ?? '';
  const links = (item.links ?? []).map((l) => `<a href="${escapeHtml(l.href)}">${escapeHtml(l.text)}</a>`).join('');
  dialog.querySelector('.lightbox-caption').innerHTML = `
    ${item.label ? `<span class="lightbox-label">${escapeHtml(item.label)}</span>` : ''}
    <span class="lightbox-title">${escapeHtml(item.title ?? '')}</span>
    ${links ? `<span class="lightbox-links">${links}</span>` : ''}`;
  const many = items.length > 1;
  dialog.classList.toggle('is-sequence', many);
  dialog.querySelector('.lightbox-counter').textContent = many ? `${session.index + 1} из ${items.length}` : '';
  dialog.querySelector('.lightbox-share').hidden = !session.shareable;
  // Соседние картинки — заранее, чтобы листание было мгновенным
  if (many) {
    [session.index + 1, session.index - 1].forEach((i) => {
      const url = largestUrl(items[wrapIndex(i, items.length)].image);
      if (url) new Image().src = url;
    });
  }
  session.onChange?.(item, session.index);
}

const step = (delta) => session && session.items.length > 1 && show(session.index + delta);

function ensureDialog() {
  if (dialog) return dialog;
  dialog = document.createElement('dialog');
  dialog.className = 'lightbox';
  dialog.setAttribute('aria-label', 'Просмотр иллюстрации');
  dialog.innerHTML = `
    <figure class="lightbox-figure">
      <img class="lightbox-image" alt="" decoding="async">
      <figcaption class="lightbox-caption"></figcaption>
    </figure>
    <p class="lightbox-counter" aria-live="polite"></p>
    <button class="icon-button lightbox-nav lightbox-prev" type="button" aria-label="Предыдущая">${icons.back}</button>
    <button class="icon-button lightbox-nav lightbox-next" type="button" aria-label="Следующая">${icons.forward}</button>
    <button class="icon-button lightbox-share" type="button" data-share aria-label="Поделиться артом" hidden>${icons.share}</button>
    <button class="icon-button lightbox-close" type="button" aria-label="Закрыть">${icons.close}</button>`;
  dialog.querySelector('.lightbox-close').addEventListener('click', () => dialog.close());
  dialog.querySelector('.lightbox-prev').addEventListener('click', () => step(-1));
  dialog.querySelector('.lightbox-next').addEventListener('click', () => step(1));
  dialog.addEventListener('click', (event) => {
    if (event.target.closest('.lightbox-links a')) {
      dialog.close(); // переход по ссылке на главу или героя
      return;
    }
    if (!event.target.closest('.lightbox-image, .lightbox-caption, .icon-button')) dialog.close();
  });
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowRight') step(1);
    else if (event.key === 'ArrowLeft') step(-1);
  });
  let touch = null;
  dialog.addEventListener('touchstart', (event) => {
    touch = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY, t: performance.now() } : null;
  }, { passive: true });
  dialog.addEventListener('touchend', (event) => {
    if (!touch) return;
    const dx = event.changedTouches[0].clientX - touch.x;
    const dy = event.changedTouches[0].clientY - touch.y;
    if (Math.abs(dx) > 60 && Math.abs(dy) < Math.abs(dx) * 0.6 && performance.now() - touch.t < 700) step(dx < 0 ? 1 : -1);
    touch = null;
  }, { passive: true });
  dialog.addEventListener('close', () => {
    const done = session?.onClose;
    session = null;
    done?.();
  });
  document.body.append(dialog);
  return dialog;
}

/**
 * @param {{ image: string, title?: string, label?: string, links?: {href: string, text: string}[] }[]} items
 * @param {number} index
 * @param {{ onChange?: Function, onClose?: Function, shareable?: boolean }} [handlers] — shareable: у каждой
 *   картинки свой адрес (#/gallery/<id>), и её можно отправить ссылкой
 */
export async function openSequence(items, index = 0, { onChange, onClose, shareable = false } = {}) {
  if (!items.length) return;
  await loadStyle('src/styles/lightbox.css');
  ensureDialog();
  session = { items, index, onChange, onClose, shareable };
  show(index);
  if (!dialog.open) dialog.showModal();
}

export function openImage(id, { caption = '' } = {}) {
  return openSequence([{ image: id, title: caption }], 0);
}

export function closeLightbox() {
  if (dialog?.open) dialog.close();
}
