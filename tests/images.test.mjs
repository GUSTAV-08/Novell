import test from 'node:test';
import assert from 'node:assert/strict';
import { planWidths, imageIdFromPath, profileFor } from '../tools/lib/images.mjs';

test('ширины: берутся целевые меньше оригинала, сверху — сам оригинал', () => {
  assert.deepEqual(planWidths(1086, [400, 800, 1400]), [400, 800, 1086]);
});

test('ширины: близкая к оригиналу ступень заменяется оригиналом', () => {
  assert.deepEqual(planWidths(820, [400, 800, 1400]), [400, 820]);
});

test('ширины: если верхняя ступень почти равна оригиналу, отдаётся оригинал', () => {
  assert.deepEqual(planWidths(1536, [400, 800, 1400]), [400, 800, 1536]);
});

test('ширины: большой оригинал не отдаётся целиком', () => {
  assert.deepEqual(planWidths(2000, [400, 800, 1400]), [400, 800, 1400]);
});

test('ширины: маленький оригинал — одна версия', () => {
  assert.deepEqual(planWidths(300, [400, 800, 1400]), [300]);
});

test('id изображения — путь внутри art/ без расширения', () => {
  assert.equal(imageIdFromPath('characters/draynord-portrait.jpg'), 'characters/draynord-portrait');
  assert.equal(imageIdFromPath('map/political.png'), 'map/political');
  assert.equal(imageIdFromPath('covers/Иггдрасиль Закат.JPEG'), 'covers/iggdrasil-zakat');
});

test('служебные файлы и папки с «_» и не-картинки пропускаются', () => {
  assert.equal(imageIdFromPath('map/_original/map-1.png'), null);
  assert.equal(imageIdFromPath('_derived.json'), null);
  assert.equal(imageIdFromPath('characters/notes.txt'), null);
});

test('профиль качества зависит от папки', () => {
  assert.deepEqual(profileFor('map/political').widths, [640, 1200, 2000]);
  assert.deepEqual(profileFor('characters/draynord-portrait').widths, [400, 800, 1400]);
  assert.ok(profileFor('map/political').quality > profileFor('scenes/first-sea').quality);
});
