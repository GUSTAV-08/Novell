/**
 * Чистая логика конвейера изображений (покрыта тестами в tests/images.test.mjs).
 * Общая для npm run images (Node + sharp) и загрузки артов в админке (браузер + canvas).
 */
import { slugify } from './slug.js';

const IMAGE_EXT = /\.(jpe?g|png|webp|avif|tiff?)$/i;

/** Профили по верхней папке art/: какие ширины готовить и с каким качеством. */
const PROFILES = {
  map: { widths: [640, 1200, 2000], quality: 86 },
  ui: { widths: [960, 1600], quality: 72 },
  default: { widths: [400, 800, 1400], quality: 78 },
};

/** Увеличить, если поменялись параметры кодирования — npm run images пересоберёт все картинки. */
export const PIPELINE_VERSION = 3;

/**
 * Добавка к байтам оригинала для отпечатка картинки (fp в data/images.json): одинакова
 * в npm run images и в админке, поэтому загруженный через браузер арт не перекодируется повторно.
 */
export const fingerprintSalt = (profile, crop) => JSON.stringify({ crop: crop ?? null, profile, v: PIPELINE_VERSION });

/** Карточка превью для соцсетей: 1200×630, JPEG (WebP понимают не все соцсети). */
export const SOCIAL_CARD = { width: 1200, height: 630, quality: 82, dir: 'assets/og/' };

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

/**
 * Как сделать карточку 1200×630 из картинки: почти такие же широкие кадры обрезаются по рамке,
 * остальные (портреты, обложки) вписываются целиком поверх размытой и затемнённой копии.
 * Служебным картинкам оформления (ui/) карточка не нужна — null.
 */
export function socialCardPlan(id, width, height) {
  if (id.split('/')[0] === 'ui') return null;
  return { fit: width / height >= 1.6 ? 'cover' : 'contain' };
}

/**
 * Какие арты ещё не обработаны (npm run images что-то изменит): новые, изменённые (другой отпечаток),
 * без файлов какой-либо ширины, без карточки для соцсетей (если передан cardExists), а также
 * удалённые из art/ — их записи и файлы надо убрать. Без sharp: хватает отпечатков и наличия файлов.
 *   entries — [{ id, fp }] по текущим оригиналам; previous — images из data/images.json;
 *   outputExists(id, width) и cardExists(id) — есть ли файл на диске.
 */
export function staleImages(entries, previous, outputExists, cardExists = null) {
  const stale = [];
  for (const { id, fp } of entries) {
    const old = previous[id];
    const fresh = old && old.fp === fp && Array.isArray(old.widths) && old.widths.every((width) => outputExists(id, width));
    const card = !cardExists || socialCardPlan(id, old?.w, old?.h) === null || (old?.og === true && cardExists(id));
    if (!fresh || !card) stale.push(id);
  }
  const current = new Set(entries.map((entry) => entry.id));
  return [...stale, ...Object.keys(previous).filter((id) => !current.has(id))];
}
