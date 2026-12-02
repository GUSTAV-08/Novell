import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHash, compileRoute, matchRoute } from '../src/core/router.js';
import { createStore } from '../src/core/store.js';
import { imageAttrs } from '../src/core/images.js';

/* ---------- Маршруты ---------- */

test('parseHash: путь и параметры запроса', () => {
  assert.deepEqual(parseHash('#/read/1/12?p=40'), { path: '/read/1/12', query: { p: '40' } });
  assert.deepEqual(parseHash(''), { path: '/', query: {} });
  assert.deepEqual(parseHash('#'), { path: '/', query: {} });
  assert.deepEqual(parseHash('#/characters/'), { path: '/characters', query: {} });
});

test('parseHash: кириллица в адресе декодируется', () => {
  assert.deepEqual(parseHash('#/search?q=%D0%B2%D0%BE%D0%BB%D0%BA'), { path: '/search', query: { q: 'волк' } });
});

const ROUTES = [
  { name: 'home', ...compileRoute('/') },
  { name: 'chapter', ...compileRoute('/read/:volume/:chapter') },
  { name: 'toc', ...compileRoute('/read') },
  { name: 'character', ...compileRoute('/characters/:id') },
];

test('matchRoute: находит маршрут и параметры', () => {
  const match = matchRoute(ROUTES, '/read/1/12a');
  assert.equal(match.route.name, 'chapter');
  assert.deepEqual(match.params, { volume: '1', chapter: '12a' });
  assert.equal(matchRoute(ROUTES, '/').route.name, 'home');
  assert.equal(matchRoute(ROUTES, '/read').route.name, 'toc');
});

test('matchRoute: неизвестный путь — null', () => {
  assert.equal(matchRoute(ROUTES, '/nope'), null);
  assert.equal(matchRoute(ROUTES, '/characters/a/b'), null);
});

/* ---------- Хранилище ---------- */

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

const DEFAULTS = { mode: null, reader: { fontSize: 19, theme: 'obsidian' } };

test('store: значения по умолчанию и сохранение', () => {
  const storage = memoryStorage();
  const store = createStore({ storage, key: 'k', defaults: DEFAULTS, debounce: 0 });
  assert.equal(store.get('reader.fontSize'), 19);
  store.set('reader.fontSize', 21);
  store.flush();
  const reloaded = createStore({ storage, key: 'k', defaults: DEFAULTS, debounce: 0 });
  assert.equal(reloaded.get('reader.fontSize'), 21);
  assert.equal(reloaded.get('reader.theme'), 'obsidian');
});

test('store: испорченные или чужие данные не ломают настройки', () => {
  const storage = memoryStorage();
  storage.setItem('k', '{"reader":{"fontSize":"огромный","theme":"sepia"},"junk":1}');
  const store = createStore({ storage, key: 'k', defaults: DEFAULTS });
  assert.equal(store.get('reader.fontSize'), 19, 'тип не совпал — берём значение по умолчанию');
  assert.equal(store.get('reader.theme'), 'sepia');
  assert.equal(store.get('junk'), undefined);

  storage.setItem('k', 'не json');
  assert.equal(createStore({ storage, key: 'k', defaults: DEFAULTS }).get('reader.theme'), 'obsidian');
});

test('store: недоступный localStorage — работаем в памяти', () => {
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  const store = createStore({ storage: broken, key: 'k', defaults: DEFAULTS, debounce: 0 });
  store.set('mode', 'lite');
  store.flush();
  assert.equal(store.get('mode'), 'lite');
});

test('store: подписчики получают изменения', () => {
  const store = createStore({ storage: memoryStorage(), key: 'k', defaults: DEFAULTS });
  const seen = [];
  const off = store.subscribe((path, value) => seen.push([path, value]));
  store.set('mode', 'standard');
  off();
  store.set('mode', 'lite');
  assert.deepEqual(seen, [['mode', 'standard']]);
});

/* ---------- Изображения ---------- */

const MANIFEST = {
  'characters/draynord-portrait': { w: 1086, h: 1448, widths: [400, 800, 1086], color: '#101822', lqip: 'data:image/webp;base64,AAA' },
};

test('imageAttrs: srcset, размеры и самая маленькая версия как src', () => {
  assert.deepEqual(imageAttrs(MANIFEST, 'characters/draynord-portrait'), {
    src: 'assets/img/characters/draynord-portrait-400.webp',
    srcset: 'assets/img/characters/draynord-portrait-400.webp 400w, assets/img/characters/draynord-portrait-800.webp 800w, assets/img/characters/draynord-portrait-1086.webp 1086w',
    width: 1086,
    height: 1448,
    color: '#101822',
    lqip: 'data:image/webp;base64,AAA',
  });
});

test('imageAttrs: ограничение ширины для экономии трафика', () => {
  const attrs = imageAttrs(MANIFEST, 'characters/draynord-portrait', { maxWidth: 800 });
  assert.equal(attrs.srcset, 'assets/img/characters/draynord-portrait-400.webp 400w, assets/img/characters/draynord-portrait-800.webp 800w');
});

test('imageAttrs: неизвестная картинка — null', () => {
  assert.equal(imageAttrs(MANIFEST, 'nope'), null);
});

test('imageAttrs: отпечаток картинки в адресе — заменённый арт не застревает в кэше', () => {
  const manifest = { 'scenes/x': { w: 800, h: 600, widths: [400, 800], color: '#000', fp: 'ab12cd34ef' } };
  const attrs = imageAttrs(manifest, 'scenes/x');
  assert.equal(attrs.src, 'assets/img/scenes/x-400.webp?v=ab12cd34ef');
  assert.equal(attrs.srcset, 'assets/img/scenes/x-400.webp?v=ab12cd34ef 400w, assets/img/scenes/x-800.webp?v=ab12cd34ef 800w');
});
