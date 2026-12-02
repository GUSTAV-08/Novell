import test from 'node:test';
import assert from 'node:assert/strict';
import { fitView, clampView, zoomAt, centerOf, viewAtCenter } from '../src/lib/viewport.js';
import { galleryKinds, filterGallery, wrapIndex } from '../src/lib/gallery.js';

const BOX = { width: 800, height: 600 };
const MAP = { width: 1600, height: 800 };

test('вписывание: карта целиком по центру', () => {
  assert.deepEqual(fitView(BOX, MAP), { scale: 0.5, x: 0, y: 100 });
});

test('ограничение: масштаб в пределах, карта не уезжает за край', () => {
  const v = clampView({ scale: 2, x: 500, y: -5000 }, BOX, MAP, { min: 0.5, max: 4 });
  assert.deepEqual(v, { scale: 2, x: 0, y: -(1600 - 600) });
  assert.equal(clampView({ scale: 10, x: 0, y: 0 }, BOX, MAP, { min: 0.5, max: 4 }).scale, 4);
});

test('ограничение: если по оси карта меньше окна — центрируется', () => {
  assert.deepEqual(clampView({ scale: 0.5, x: 37, y: 9 }, BOX, MAP, { min: 0.5, max: 4 }), { scale: 0.5, x: 0, y: 100 });
});

test('приближение вокруг точки: точка под курсором остаётся на месте', () => {
  const v = zoomAt({ scale: 1, x: 0, y: 0 }, 2, { x: 100, y: 50 });
  assert.deepEqual(v, { scale: 2, x: -100, y: -50 });
});

test('центр обзора в долях карты и обратно', () => {
  const view = { scale: 1, x: -400, y: -100 };
  const c = centerOf(view, BOX, MAP);
  assert.deepEqual(c, { cx: 0.5, cy: 0.5 });
  assert.deepEqual(viewAtCenter(c, 1, BOX, MAP), view);
});

const ITEMS = [{ id: 'a', kind: 'scene' }, { id: 'b', kind: 'character' }, { id: 'c', kind: 'scene' }];

test('галерея: виды в постоянном порядке и фильтр', () => {
  assert.deepEqual(galleryKinds(ITEMS).map((k) => k.id), ['scene', 'character']);
  assert.deepEqual(galleryKinds(ITEMS)[0], { id: 'scene', label: 'Сцены', count: 2 });
  assert.deepEqual(filterGallery(ITEMS, 'scene').map((i) => i.id), ['a', 'c']);
  assert.equal(filterGallery(ITEMS, '').length, 3);
});

test('галерея: листание по кругу', () => {
  assert.equal(wrapIndex(3, 3), 0);
  assert.equal(wrapIndex(-1, 3), 2);
});
