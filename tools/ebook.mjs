#!/usr/bin/env node
/**
 * Том в EPUB и FB2 без браузера — для проверки в Actions (workflow «Проверки», epubcheck):
 *
 *   node tools/ebook.mjs <папка> [номер тома]   — пишет khroniki-freydra-tom-1.epub и .fb2
 *
 * Сборка та же, что у кнопки «Скачать том» на сайте (src/ui/ebook-export.js): главы тома из data/book.json
 * и content/, иллюстрации из галереи, обложка тома, те же имена файлов. Вместо настоящих картинок —
 * JPEG 1×1: проверяется устройство книги, а не арт.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseBlocks } from '../src/lib/markdown.js';
import { buildEpub, buildFb2 } from '../src/lib/ebook.js';
import { createZip } from '../src/lib/zip.js';
import { slugify } from '../src/lib/slug.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Настоящий JPEG 1×1 (белый пиксель). */
const PLACEHOLDER_JPEG = Uint8Array.from(Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKAAD//Z',
  'base64',
));

/** Как fileId в src/ui/ebook-export.js — имена файлов картинок внутри книги совпадают. */
const fileId = (id) => `img-${id.replace(/[^a-z0-9]+/gi, '-')}.jpg`;

/**
 * @param {{ root?: string, volume?: number, date?: Date }} [options]
 * @returns {Promise<{ epub: Uint8Array, fb2: string, name: string }>} name — без расширения
 */
export async function buildVolumeFiles({ root = ROOT, volume: number = 1, date = new Date() } = {}) {
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const json = (rel) => JSON.parse(read(rel));
  const [site, book, gallery, manifest] = ['data/site.json', 'data/book.json', 'data/gallery.json', 'data/images.json'].map(json);
  const volume = book.volumes.find((v) => v.number === number);
  if (!volume) throw new Error(`В data/book.json нет тома ${number}`);
  const image = (id, file) => (manifest.images?.[id] ? { file, bytes: PLACEHOLDER_JPEG, mediaType: 'image/jpeg' } : null);

  const chapters = volume.chapters.filter((c) => !c.draft)
    .map((c) => ({ id: c.id, label: c.label, title: c.title, blocks: parseBlocks(read(c.file)) }));
  const byId = new Map(gallery.items.map((item) => [item.id, item]));
  const refs = [...new Set(chapters.flatMap((c) => c.blocks.filter((b) => b.type === 'figure' && b.ref).map((b) => b.ref)))].filter((ref) => byId.has(ref));
  const figures = {};
  const images = [];
  for (const ref of refs) {
    const item = byId.get(ref);
    const picture = image(item.image, fileId(item.image));
    if (!picture) continue;
    if (!images.some((i) => i.file === picture.file)) images.push(picture);
    figures[ref] = { file: picture.file, caption: item.title };
  }
  const cover = volume.cover ? image(volume.cover, 'cover.jpg') : null;
  const meta = {
    title: site.title,
    volumeTitle: volume.title,
    volumeNumber: volume.number,
    author: site.author,
    annotation: volume.description ?? site.annotation,
    url: site.url,
    date,
  };
  const parts = { meta, chapters, figures, images, cover };
  return {
    epub: createZip(buildEpub(parts), { date }),
    fb2: buildFb2(parts),
    name: `${slugify(site.title)}-tom-${volume.number}`,
  };
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const [out, volume = '1'] = process.argv.slice(2);
  if (!out) {
    console.error('Укажите папку: node tools/ebook.mjs <папка> [номер тома]');
    process.exit(1);
  }
  const { epub, fb2, name } = await buildVolumeFiles({ volume: Number(volume) });
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, `${name}.epub`), epub);
  fs.writeFileSync(path.join(out, `${name}.fb2`), fb2);
  console.log(`✓ ${name}.epub (${(epub.length / 1024).toFixed(0)} КБ) и ${name}.fb2 → ${out}`);
}
