#!/usr/bin/env node
/**
 * Одноразовая чистка экспортов Azgaar: на картах 2–5 остались кнопки интерфейса генератора
 * (▶, «Install», «?»/«□») и полоса «Height: …» внизу.
 *
 * Кнопки убираются «бесшовным клонированием» (Poisson blending): текстура берётся из соседнего
 * чистого участка, а тон подстраивается под края — без заметных прямоугольников на градиенте фона.
 * Полоса высоты обрезается.
 *
 * Оригиналы не трогаются: art/map/_original/map-N.png → art/map/<слой>.png
 *   node tools/legacy/clean-maps.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, 'art/map/_original');
const OUT = path.join(ROOT, 'art/map');
const MARGIN = 14; // ореол кнопок шире самой кнопки
const ITERATIONS = 800;
const OMEGA = 1.9; // коэффициент верхней релаксации — быстрее сходится

// Координаты кнопок найдены по цвету интерфейса Azgaar; dx — откуда взять чистую текстуру (сдвиг по X).
// У кнопки ▶ нет ореола — отступ меньше, чтобы зона не задела берег.
const PLAY = { x: 14, y: 14, w: 40, h: 50, margin: 8, dx: 62 };
const PLAY_SMALL = { x: 8, y: 8, w: 46, h: 56, dx: 66 };
const BOTTOM_RIGHT = { x: 1820, y: 902, w: 64, h: 120, dx: -100 };
const MAPS = [
  { n: 1, id: 'political' },
  // «Install» на картах 2 и 5: слева суша, поэтому текстуру берём снизу (dy).
  { n: 2, id: 'general', patches: [PLAY, BOTTOM_RIGHT, { x: 1799, y: 17, w: 104, h: 59, dy: 92 }] },
  { n: 3, id: 'physical', cropBottom: 42, patches: [PLAY_SMALL, BOTTOM_RIGHT, { x: 1810, y: 12, w: 96, h: 58, dx: -130 }] },
  { n: 4, id: 'provinces', cropBottom: 42, patches: [PLAY_SMALL, BOTTOM_RIGHT, { x: 1810, y: 12, w: 96, h: 58, dx: -130 }] },
  { n: 5, id: 'simple', cropBottom: 42, patches: [PLAY, { x: 1803, y: 21, w: 96, h: 51, dy: 92 }, { x: 1802, y: 902, w: 82, h: 150, dx: -110 }] },
  { n: 6, id: 'climate' },
  { n: 7, id: 'military' },
];

/** Решает уравнение Пуассона внутри прямоугольника: градиенты — от источника, края — от исходной картинки. */
function seamlessClone(image, box) {
  const { data, width, height, channels } = image;
  const margin = box.margin ?? MARGIN;
  const x0 = Math.max(0, box.x - margin);
  const y0 = Math.max(0, box.y - margin);
  const w = Math.min(width - x0, box.x - x0 + box.w + margin);
  const h = Math.min(height - y0, box.y - y0 + box.h + margin);
  const dx = box.dx ?? 0;
  const dy = box.dy ?? 0;
  const at = (x, y, c) => (y * width + x) * channels + c;

  for (let c = 0; c < channels; c += 1) {
    const f = new Float32Array(w * h);
    const g = new Float32Array(w * h);
    let borderDiff = 0;
    let borderCount = 0;
    for (let yy = 0; yy < h; yy += 1) {
      for (let xx = 0; xx < w; xx += 1) {
        const i = yy * w + xx;
        f[i] = data[at(x0 + xx, y0 + yy, c)];
        g[i] = data[at(x0 + xx + dx, y0 + yy + dy, c)];
        if (xx === 0 || yy === 0 || xx === w - 1 || yy === h - 1) {
          borderDiff += f[i] - g[i];
          borderCount += 1;
        }
      }
    }
    // Старт: источник + средняя разница по краю — так итерации сходятся быстрее.
    const offset = borderDiff / borderCount;
    for (let yy = 1; yy < h - 1; yy += 1) {
      for (let xx = 1; xx < w - 1; xx += 1) f[yy * w + xx] = g[yy * w + xx] + offset;
    }
    for (let iteration = 0; iteration < ITERATIONS; iteration += 1) {
      for (let yy = 1; yy < h - 1; yy += 1) {
        for (let xx = 1; xx < w - 1; xx += 1) {
          const i = yy * w + xx;
          const neighbours = f[i - 1] + f[i + 1] + f[i - w] + f[i + w];
          const laplacian = 4 * g[i] - (g[i - 1] + g[i + 1] + g[i - w] + g[i + w]);
          f[i] += OMEGA * ((neighbours + laplacian) / 4 - f[i]);
        }
      }
    }
    for (let yy = 1; yy < h - 1; yy += 1) {
      for (let xx = 1; xx < w - 1; xx += 1) {
        data[at(x0 + xx, y0 + yy, c)] = Math.max(0, Math.min(255, Math.round(f[yy * w + xx])));
      }
    }
  }
}

for (const map of MAPS) {
  const file = path.join(SRC, `map-${map.n}.png`);
  const out = path.join(OUT, `${map.id}.png`);
  if (!map.patches && !map.cropBottom) {
    // Чистить нечего — копируем байт в байт (git хранит одинаковые файлы один раз).
    fs.copyFileSync(file, out);
    console.log(`map-${map.n}.png → art/map/${map.id}.png (без изменений)`);
    continue;
  }
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const image = { data, width: info.width, height: info.height, channels: info.channels };
  for (const patch of map.patches ?? []) seamlessClone(image, patch);
  let pipeline = sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } });
  if (map.cropBottom) pipeline = pipeline.extract({ left: 0, top: 0, width: info.width, height: info.height - map.cropBottom });
  await pipeline.png({ compressionLevel: 9 }).toFile(out);
  const result = await sharp(out).metadata();
  console.log(`map-${map.n}.png → art/map/${map.id}.png (${result.width}×${result.height}, убрано элементов интерфейса: ${(map.patches ?? []).length})`);
}
fs.writeFileSync(path.join(OUT, '_original/README.txt'), 'Исходные экспорты Azgaar без изменений. Очищенные версии — уровнем выше (tools/legacy/clean-maps.mjs).\n');
