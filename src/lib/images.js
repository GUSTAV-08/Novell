/**
 * Адаптивные картинки — чистая часть: адреса WebP-версий из манифеста data/images.json.
 * Общая для приложения (src/core/images.js) и сборщика статических страниц.
 */

export const IMAGE_ROOT = 'assets/img/';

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
