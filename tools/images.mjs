#!/usr/bin/env node
/**
 * Подготовка изображений: art/ (оригиналы) → assets/img/*.webp + data/images.json.
 *
 *   npm install      — один раз (ставит sharp)
 *   npm run images   — обработать новые и изменённые картинки
 *
 * Для каждой картинки делается несколько ширин (srcset), крошечное превью для плавной
 * подгрузки и основной цвет. Неизменённые файлы пропускаются, лишние — удаляются.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { planWidths, imageIdFromPath, profileFor } from './lib/images.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ART = path.join(ROOT, 'art');
const OUT = path.join(ROOT, 'assets/img');
const MANIFEST = path.join(ROOT, 'data/images.json');
const DERIVED = path.join(ART, '_derived.json');
const PIPELINE_VERSION = 3; // увеличить, если поменялись параметры кодирования — всё пересоберётся

let sharp;
try {
  ({ default: sharp } = await import('sharp'));
} catch {
  console.error('Не найден пакет sharp. Выполните один раз «npm install» и повторите «npm run images».');
  process.exit(1);
}

function walk(dir, base = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    return entry.isDirectory() ? walk(path.join(dir, entry.name), rel) : [rel];
  });
}

const sha1 = (data) => crypto.createHash('sha1').update(data).digest('hex').slice(0, 10);

function collectSources() {
  const sources = new Map();
  const errors = [];
  for (const rel of walk(ART)) {
    const id = imageIdFromPath(rel);
    if (!id) continue;
    if (sources.has(id)) errors.push(`Два файла дают один id «${id}»: ${sources.get(id).rel} и ${rel}`);
    sources.set(id, { id, rel, file: path.join(ART, rel) });
  }
  if (fs.existsSync(DERIVED)) {
    const { images = {} } = JSON.parse(fs.readFileSync(DERIVED, 'utf8'));
    for (const [id, spec] of Object.entries(images)) {
      const file = path.join(ART, spec.from);
      if (!fs.existsSync(file)) errors.push(`art/_derived.json: «${id}» ссылается на несуществующий ${spec.from}`);
      else if (sources.has(id)) errors.push(`art/_derived.json: id «${id}» уже занят файлом ${sources.get(id).rel}`);
      else sources.set(id, { id, rel: spec.from, file, crop: spec.crop });
    }
  }
  return { sources: [...sources.values()].sort((a, b) => a.id.localeCompare(b.id)), errors };
}

function pipelineFor(source) {
  let image = sharp(source.file).rotate();
  if (source.crop) {
    const [left, top, width, height] = source.crop;
    image = image.extract({ left, top, width, height });
  }
  return image;
}

async function processImage(source, fingerprint) {
  const profile = profileFor(source.id);
  const base = await pipelineFor(source).toBuffer({ resolveWithObject: true });
  const { width, height } = base.info;
  const widths = planWidths(width, profile.widths);
  fs.mkdirSync(path.dirname(path.join(OUT, source.id)), { recursive: true });
  for (const w of widths) {
    await sharp(base.data).resize({ width: w }).webp({ quality: profile.quality, effort: 5 }).toFile(path.join(OUT, `${source.id}-${w}.webp`));
  }
  const tiny = await sharp(base.data).resize({ width: 16 }).webp({ quality: 40 }).toBuffer();
  const { dominant } = await sharp(base.data).stats();
  const color = `#${[dominant.r, dominant.g, dominant.b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
  return { w: width, h: height, widths, color, lqip: `data:image/webp;base64,${tiny.toString('base64')}`, fp: fingerprint };
}

const { sources, errors } = collectSources();
if (errors.length) {
  errors.forEach((e) => console.error(`  ✖ ${e}`));
  process.exit(1);
}

const previous = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, 'utf8')).images ?? {} : {};
const images = {};
let processed = 0;
for (const source of sources) {
  const profile = profileFor(source.id);
  const fingerprint = sha1(Buffer.concat([
    fs.readFileSync(source.file),
    Buffer.from(JSON.stringify({ crop: source.crop ?? null, profile, v: PIPELINE_VERSION })),
  ]));
  const old = previous[source.id];
  const outputsExist = old?.widths?.every((w) => fs.existsSync(path.join(OUT, `${source.id}-${w}.webp`)));
  if (old && old.fp === fingerprint && outputsExist) {
    images[source.id] = old;
    continue;
  }
  images[source.id] = await processImage(source, fingerprint);
  processed += 1;
  console.log(`  ✓ ${source.id} (${images[source.id].w}×${images[source.id].h} → ${images[source.id].widths.join(', ')})`);
}

// Удаляем устаревшие файлы, которых больше нет в манифесте.
const expected = new Set(Object.entries(images).flatMap(([id, entry]) => entry.widths.map((w) => `${id}-${w}.webp`)));
let removed = 0;
if (fs.existsSync(OUT)) {
  for (const rel of walk(OUT)) {
    if (!expected.has(rel)) {
      fs.rmSync(path.join(OUT, rel));
      removed += 1;
    }
  }
}

fs.mkdirSync(path.dirname(MANIFEST), { recursive: true });
fs.writeFileSync(MANIFEST, `${JSON.stringify({ images })}\n`);

const bytes = (files) => files.reduce((sum, f) => sum + fs.statSync(f).size, 0);
const sourceBytes = bytes([...new Set(sources.map((s) => s.file))]);
const outputBytes = bytes([...expected].map((rel) => path.join(OUT, rel)));
console.log(`Изображений: ${sources.length} (обработано заново: ${processed}, удалено устаревших файлов: ${removed}).`);
console.log(`Оригиналы: ${(sourceBytes / 1048576).toFixed(1)} МБ → все версии для сайта: ${(outputBytes / 1048576).toFixed(1)} МБ.`);
