/**
 * «Скачать том»: EPUB и FB2 собираются прямо в браузере читателя (без сервера).
 * Главы берутся теми же запросами, что и в читалке (без сети — из сохранённых),
 * иллюстрации переводятся из WebP в JPEG — его понимают все читалки.
 */
import { getJSON, getText } from '../core/data.js';
import { loadImageManifest, imageInfo, IMAGE_ROOT } from '../core/images.js';
import { parseBlocks } from '../lib/markdown.js';
import { buildEpub, buildFb2 } from '../lib/ebook.js';
import { createZip } from '../lib/zip.js';
import { slugify } from '../lib/slug.js';

const MAX_IMAGE_WIDTH = 1200;

async function pool(items, size, worker) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index], index);
    }
  }));
  return results;
}

/** Картинка сайта (WebP) → JPEG нужной ширины; не получилось (нет сети) — null, книга соберётся без неё. */
async function imageAsJpeg(id, file) {
  const info = imageInfo(id);
  if (!info) return null;
  const width = [...info.widths].reverse().find((w) => w <= MAX_IMAGE_WIDTH) ?? info.widths[0];
  try {
    const response = await fetch(`${IMAGE_ROOT}${id}-${width}.webp${info.fp ? `?v=${info.fp}` : ''}`);
    if (!response.ok) return null;
    const bitmap = await createImageBitmap(await response.blob());
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close?.();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    return blob ? { file, bytes: new Uint8Array(await blob.arrayBuffer()), mediaType: 'image/jpeg' } : null;
  } catch {
    return null;
  }
}

const fileId = (id) => `img-${id.replace(/[^a-z0-9]+/gi, '-')}.jpg`;

/**
 * @param {object} volume — том из data/book.json
 * @param {'epub' | 'fb2'} format
 * @param {{ onProgress?: (text: string) => void }} [options]
 * @returns {Promise<{ blob: Blob, name: string, missingImages: number }>}
 */
export async function buildVolumeFile(volume, format, { onProgress } = {}) {
  const [site, gallery] = await Promise.all([getJSON('site'), getJSON('gallery'), loadImageManifest()]);
  const chapters = volume.chapters.filter((c) => !c.draft);
  let done = 0;
  const texts = await pool(chapters, 6, async (chapter) => {
    const text = await getText(chapter.file, chapter.hash);
    done += 1;
    onProgress?.(`Главы: ${done} из ${chapters.length}`);
    return text;
  });
  const parsed = chapters.map((chapter, i) => ({ id: chapter.id, label: chapter.label, title: chapter.title, blocks: parseBlocks(texts[i]) }));

  // Иллюстрации из текста глав: ![[id]] → арт галереи → JPEG
  const byId = new Map(gallery.items.map((item) => [item.id, item]));
  const refs = [...new Set(parsed.flatMap((c) => c.blocks.filter((b) => b.type === 'figure' && b.ref).map((b) => b.ref)))].filter((ref) => byId.has(ref));
  onProgress?.('Готовим иллюстрации…');
  const figures = {};
  const images = [];
  let missing = 0;
  for (const ref of refs) {
    const item = byId.get(ref);
    const image = await imageAsJpeg(item.image, fileId(item.image));
    if (!image) {
      missing += 1;
      continue;
    }
    if (!images.some((i) => i.file === image.file)) images.push(image);
    figures[ref] = { file: image.file, caption: item.title };
  }
  const cover = volume.cover ? await imageAsJpeg(volume.cover, 'cover.jpg') : null;

  const meta = {
    title: site.title,
    volumeTitle: volume.title,
    volumeNumber: volume.number,
    author: site.author,
    annotation: volume.description ?? site.annotation,
    url: site.url,
    date: new Date(),
  };
  onProgress?.('Собираем файл…');
  const book = { meta, chapters: parsed, figures, images, cover };
  // Латиницей: кириллицу в именах скачиваемых файлов некоторые браузеры заменяют на «download»
  const name = `${slugify(site.title)}-tom-${volume.number}.${format}`;
  const blob = format === 'epub'
    ? new Blob([createZip(buildEpub(book), { date: meta.date })], { type: 'application/epub+zip' })
    : new Blob([buildFb2(book)], { type: 'application/x-fictionbook+xml' });
  return { blob, name, missingImages: missing };
}

export function saveFile(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
