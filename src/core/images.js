/**
 * Адаптивные изображения: srcset из манифеста data/images.json, цветная подложка и
 * размытое превью, пока грузится картинка. В Лайт-режиме — только небольшие версии.
 */
import { getJSON } from './data.js';
import { escapeHtml } from '../lib/markdown.js';

export const IMAGE_ROOT = 'assets/img/';
const LITE_MAX_WIDTH = 800;

/** Чистая функция: атрибуты для <img> по id картинки. */
export function imageAttrs(manifest, id, { maxWidth = Infinity } = {}) {
  const entry = manifest?.[id];
  if (!entry) return null;
  const widths = entry.widths.filter((w, i) => i === 0 || w <= maxWidth);
  // ?v=отпечаток: заменённая картинка с тем же id получает новый адрес (кэш браузера и офлайн-копия)
  const url = (w) => `${IMAGE_ROOT}${id}-${w}.webp${entry.fp ? `?v=${entry.fp}` : ''}`;
  return {
    src: url(widths[0]),
    srcset: widths.map((w) => `${url(w)} ${w}w`).join(', '),
    width: entry.w,
    height: entry.h,
    color: entry.color,
    lqip: entry.lqip,
  };
}

let manifest = null;

export async function loadImageManifest() {
  if (!manifest) manifest = (await getJSON('images')).images ?? {};
  return manifest;
}

export const isLite = () => document.documentElement.dataset.mode === 'lite';

/** Самая крупная доступная версия — для лайтбокса и фона. */
export function largestUrl(id) {
  const attrs = imageAttrs(manifest, id, { maxWidth: isLite() ? LITE_MAX_WIDTH : Infinity });
  return attrs ? attrs.srcset.split(', ').at(-1).split(' ')[0] : null;
}

export function imageInfo(id) {
  return manifest?.[id] ?? null;
}

/**
 * HTML-строка <img>. Требует загруженного манифеста (loadImageManifest).
 * @param {string} id
 * @param {{ alt?: string, sizes?: string, className?: string, eager?: boolean, style?: string }} [options]
 */
export function imageTag(id, { alt = '', sizes = '100vw', className = '', eager = false, style = '' } = {}) {
  const lite = isLite();
  const attrs = imageAttrs(manifest, id, { maxWidth: lite ? LITE_MAX_WIDTH : Infinity });
  if (!attrs) return `<span class="img-missing ${escapeHtml(className)}" role="img" aria-label="${escapeHtml(alt)}"></span>`;
  const placeholder = lite || !attrs.lqip
    ? `background-color:${attrs.color}`
    : `background-color:${attrs.color};background-image:url(${attrs.lqip})`;
  return `<img class="img-blur ${escapeHtml(className)}" src="${attrs.src}" srcset="${attrs.srcset}" sizes="${escapeHtml(sizes)}" width="${attrs.width}" height="${attrs.height}" alt="${escapeHtml(alt)}" loading="${eager ? 'eager' : 'lazy'}" decoding="async"${eager ? ' fetchpriority="high"' : ''} style="${placeholder};${escapeHtml(style)}">`;
}
