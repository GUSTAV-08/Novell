/**
 * Чистая логика конвейера изображений (покрыта тестами в tests/images.test.mjs).
 */
import { slugify } from '../../src/lib/slug.js';

const IMAGE_EXT = /\.(jpe?g|png|webp|avif|tiff?)$/i;

/** Профили по верхней папке art/: какие ширины готовить и с каким качеством. */
const PROFILES = {
  map: { widths: [640, 1200, 2000], quality: 86 },
  ui: { widths: [960, 1600], quality: 72 },
  default: { widths: [400, 800, 1400], quality: 78 },
};

export function profileFor(id) {
  return PROFILES[id.split('/')[0]] ?? PROFILES.default;
}

/**
 * Ступени ширины для srcset: целевые ширины, заметно меньшие оригинала; если какая-то ступень
 * почти равна оригиналу или больше него — вместо неё отдаётся сам оригинал.
 */
export function planWidths(originalWidth, targets) {
  const limit = originalWidth * 0.9;
  const sorted = [...targets].sort((a, b) => a - b);
  const widths = sorted.filter((t) => t < limit);
  if (sorted.some((t) => t >= limit)) widths.push(originalWidth);
  return widths;
}

/** "characters/draynord-portrait.jpg" → "characters/draynord-portrait"; служебное (_…) и не-картинки → null. */
export function imageIdFromPath(relPath) {
  const parts = relPath.split('/');
  if (parts.some((part) => part.startsWith('_'))) return null;
  if (!IMAGE_EXT.test(relPath)) return null;
  const file = parts.pop().replace(IMAGE_EXT, '');
  return [...parts.map(slugify), slugify(file)].join('/');
}
