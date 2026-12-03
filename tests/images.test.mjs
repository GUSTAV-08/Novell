import test from 'node:test';
import assert from 'node:assert/strict';
import { planWidths, imageIdFromPath, profileFor, socialCardPlan, staleImages } from '../src/lib/imageplan.js';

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

test('карточка для соцсетей: широкие кадры обрезаются по рамке, остальные вписываются на размытый фон', () => {
  assert.deepEqual(socialCardPlan('map/general', 1918, 1077), { fit: 'cover' });
  assert.deepEqual(socialCardPlan('covers/yggdrasil-sunset', 1536, 1024), { fit: 'contain' });
  assert.deepEqual(socialCardPlan('characters/kaern-hero', 450, 600), { fit: 'contain' });
});

test('карточка для соцсетей не нужна служебным картинкам оформления', () => {
  assert.equal(socialCardPlan('ui/mountains', 1536, 1024), null);
});

test('какие арты надо обработать: новые, изменённые, без файлов, удалённые', () => {
  const previous = { 'a': { fp: '1', widths: [400] }, 'b': { fp: '2', widths: [400] }, 'gone': { fp: '3', widths: [400] }, 'c': { fp: '4', widths: [400] } };
  const entries = [{ id: 'a', fp: '1' }, { id: 'b', fp: 'X' }, { id: 'c', fp: '4' }, { id: 'new', fp: '5' }];
  assert.deepEqual(staleImages(entries, previous, (id) => id !== 'c').sort(), ['b', 'c', 'gone', 'new']);
  assert.deepEqual(staleImages([{ id: 'a', fp: '1' }], { a: { fp: '1', widths: [400] } }, () => true), []);
});

test('файл одной из ширин пропал — арт надо обработать заново', () => {
  const previous = { a: { fp: '1', widths: [400, 800] } };
  assert.deepEqual(staleImages([{ id: 'a', fp: '1' }], previous, (id, width) => width !== 800), ['a']);
});

test('нет карточки для соцсетей — тоже надо обработать (оформлению ui/ карточка не нужна)', () => {
  const previous = {
    'scenes/a': { fp: '1', w: 1600, h: 900, widths: [400], og: true },
    'scenes/b': { fp: '2', w: 1600, h: 900, widths: [400] },
    'scenes/c': { fp: '3', w: 1600, h: 900, widths: [400], og: true },
    'ui/d': { fp: '4', w: 1600, h: 900, widths: [960] },
  };
  const entries = Object.entries(previous).map(([id, { fp }]) => ({ id, fp }));
  assert.deepEqual(staleImages(entries, previous, () => true, (id) => id !== 'scenes/c').sort(), ['scenes/b', 'scenes/c']);
});

test('запись манифеста без списка ширин (битая) — арт обрабатывается заново', () => {
  assert.deepEqual(staleImages([{ id: 'a', fp: '1' }], { a: { fp: '1' } }, () => true), ['a']);
});
