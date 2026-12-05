/**
 * Подготовка арта в браузере — то же, что npm run images делает через sharp:
 * WebP нескольких ширин, крошечное размытое превью, основной цвет и карточка 1200×630
 * для соцсетей. Оригинал сохраняется в art/, чтобы npm run images видел его как обычно.
 */
import { planWidths, profileFor, socialCardPlan, SOCIAL_CARD, fingerprintSalt } from '../lib/imageplan.js';
import { bytesToBase64 } from './github.js';

export const MAX_UPLOAD = 25 * 1024 * 1024;
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export const ART_FOLDERS = [
  { value: 'scenes', label: 'Сцены и иллюстрации к главам' },
  { value: 'characters', label: 'Персонажи и концепт-арты' },
  { value: 'covers', label: 'Обложки' },
];

function makeCanvas(width, height) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function encode(canvas, type, quality) {
  if (canvas.convertToBlob) return canvas.convertToBlob({ type, quality });
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Не удалось закодировать картинку'))), type, quality);
  });
}

const blobBytes = async (blob) => new Uint8Array(await blob.arrayBuffer());

/** Уменьшение шагами по 2× — мелкие детали не «рассыпаются», как при одном резком шаге. */
function resized(source, width, height) {
  let current = source;
  let w = source.width;
  let h = source.height;
  while (w / 2 >= width && h / 2 >= height) {
    const next = makeCanvas(Math.round(w / 2), Math.round(h / 2));
    const ctx = next.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(current, 0, 0, next.width, next.height);
    current = next;
    w = next.width;
    h = next.height;
  }
  const out = makeCanvas(width, height);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(current, 0, 0, width, height);
  return out;
}

let webp = null;
/** Safari до сих пор не умеет кодировать WebP — проверяем заранее. */
export function webpSupported() {
  webp ??= (async () => {
    try {
      const canvas = makeCanvas(2, 2);
      canvas.getContext('2d').fillRect(0, 0, 2, 2);
      return (await encode(canvas, 'image/webp', 0.8)).type === 'image/webp';
    } catch {
      return false;
    }
  })();
  return webp;
}

function averageColor(source) {
  const small = resized(source, Math.max(1, Math.min(32, source.width)), Math.max(1, Math.min(32, source.height)));
  const pixel = makeCanvas(1, 1);
  const ctx = pixel.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, 0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Карточка для соцсетей: кадр по рамке или картинка целиком поверх размытой копии. */
async function socialCard(source, plan) {
  const { width: W, height: H, quality } = SOCIAL_CARD;
  const card = makeCanvas(W, H);
  const ctx = card.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#0c1017';
  ctx.fillRect(0, 0, W, H);
  const cover = Math.max(W / source.width, H / source.height);
  const coverW = Math.round(source.width * cover);
  const coverH = Math.round(source.height * cover);
  if (plan.fit === 'cover') {
    ctx.drawImage(resized(source, coverW, coverH), Math.round((W - coverW) / 2), Math.round((H - coverH) / 2));
  } else {
    const backdrop = resized(source, coverW, coverH);
    if ('filter' in ctx) {
      ctx.filter = 'blur(28px) brightness(0.42)';
      ctx.drawImage(backdrop, Math.round((W - coverW) / 2), Math.round((H - coverH) / 2));
      ctx.filter = 'none';
    } else {
      ctx.drawImage(backdrop, Math.round((W - coverW) / 2), Math.round((H - coverH) / 2));
      ctx.fillStyle = 'rgb(0 0 0 / 0.6)';
      ctx.fillRect(0, 0, W, H);
    }
    const fit = Math.min(W / source.width, H / source.height);
    const w = Math.round(source.width * fit);
    const h = Math.round(source.height * fit);
    ctx.drawImage(resized(source, w, h), Math.round((W - w) / 2), Math.round((H - h) / 2));
  }
  return encode(card, 'image/jpeg', quality / 100);
}

async function sha1Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-1', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function extensionOf(file) {
  return TYPES[file.type] ?? (/\.(jpe?g|png|webp)$/i.exec(file.name ?? '')?.[1].toLowerCase().replace('jpeg', 'jpg')) ?? null;
}

/** JPG, PNG или WebP по первым байтам: переименованный не-картинкой файл сервер всё равно не обработает. */
function looksLikeImage(bytes) {
  const starts = (...sig) => sig.every((b, i) => bytes[i] === b);
  return starts(0xff, 0xd8, 0xff) // JPEG
    || starts(0x89, 0x50, 0x4e, 0x47) // PNG
    || (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50); // RIFF…WEBP
}

/**
 * @param {File} file
 * @param {string} id — id картинки, например «scenes/first-sea»
 * @param {{ onStatus?: (text: string) => void, webp?: boolean }} [options] — webp: умеет ли браузер
 *   кодировать WebP (по умолчанию проверяется). Не умеет (Safari) — уходит только оригинал,
 *   а лёгкие версии и карточку делает автосборка на GitHub (tools/autobuild.mjs → npm run images).
 * @returns {Promise<{ entry: object | null, uploads: { path: string, bytes: Uint8Array }[], deferred?: true }>}
 */
export async function prepareArt(file, id, { onStatus, webp } = {}) {
  if (file.size > MAX_UPLOAD) throw new Error('Файл больше 25 МБ. Уменьшите его (например, сохраните как JPG) и загрузите снова.');
  const ext = extensionOf(file);
  if (!ext) throw new Error('Нужна картинка в формате JPG, PNG или WebP.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!(webp ?? (await webpSupported()))) {
    if (!looksLikeImage(bytes)) throw new Error('Файл не похож на картинку JPG, PNG или WebP. Проверьте его или сохраните заново как JPG.');
    return { entry: null, uploads: [{ path: `art/${id}.${ext}`, bytes }], deferred: true };
  }
  onStatus?.('Готовим картинку…');
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Браузер не смог открыть эту картинку. Проверьте файл или сохраните его заново как JPG.');
  }
  const { width, height } = bitmap;
  const profile = profileFor(id);
  const widths = planWidths(width, profile.widths);
  const uploads = [{ path: `art/${id}.${ext}`, bytes }];
  for (const w of widths) {
    onStatus?.(`Сжимаем: ширина ${w} px…`);
    const h = Math.max(1, Math.round((height * w) / width));
    uploads.push({ path: `assets/img/${id}-${w}.webp`, bytes: await blobBytes(await encode(resized(bitmap, w, h), 'image/webp', profile.quality / 100)) });
  }
  const tiny = await encode(resized(bitmap, 16, Math.max(1, Math.round((height * 16) / width))), 'image/webp', 0.4);
  const plan = socialCardPlan(id, width, height);
  if (plan) {
    onStatus?.('Делаем карточку для соцсетей…');
    uploads.push({ path: `${SOCIAL_CARD.dir}${id}.jpg`, bytes: await blobBytes(await socialCard(bitmap, plan)) });
  }
  const salt = new TextEncoder().encode(fingerprintSalt(profile));
  const stamped = new Uint8Array(bytes.length + salt.length);
  stamped.set(bytes);
  stamped.set(salt, bytes.length);
  const entry = {
    w: width,
    h: height,
    widths,
    color: averageColor(bitmap),
    lqip: `data:image/webp;base64,${bytesToBase64(await blobBytes(tiny))}`,
    fp: (await sha1Hex(stamped)).slice(0, 10),
    ...(plan ? { og: true } : {}),
  };
  bitmap.close?.();
  return { entry, uploads };
}

const ORIGINAL = /^art\/(.+)\.(jpe?g|png|webp|avif|tiff?)$/i;
const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const originalOf = (id) => new RegExp(`^art/${escapeRe(id)}\\.(jpe?g|png|webp|avif|tiff?)$`, 'i');

/** Файлы картинки в репозитории: оригинал, ширины и карточка — чтобы убрать старые при замене или удалении. */
export function imageFiles(id, treePaths) {
  const escaped = escapeRe(id);
  const patterns = [
    originalOf(id),
    new RegExp(`^assets/img/${escaped}-\\d+\\.webp$`),
    new RegExp(`^${SOCIAL_CARD.dir}${escaped}\\.jpg$`),
  ];
  return [...treePaths].filter((path) => patterns.some((re) => re.test(path)));
}

/**
 * Замена картинки из Safari: убрать только прежний оригинал с другим расширением.
 * WebP и карточка остаются на сайте, пока сервер не подготовит новые из нового оригинала.
 */
export function deferredRemovals(id, treePaths, newPaths) {
  const keep = new Set(newPaths);
  const original = originalOf(id);
  return [...treePaths].filter((path) => original.test(path) && !keep.has(path));
}

/** Занятые id картинок: обработанные (манифест) и ещё ждущие сервера (оригинал в art/ уже есть). */
export function takenImageIds(manifest, treePaths) {
  const ids = new Set(Object.keys(manifest?.images ?? {}));
  for (const path of treePaths) {
    const match = ORIGINAL.exec(path);
    if (match) ids.add(match[1]);
  }
  return ids;
}
