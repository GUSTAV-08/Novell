import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIndexes, hashText } from '../src/lib/indexer.js';

const SITE = { title: 'Хроники Фрейдра', titleLatin: 'The Freydr Chronicles', author: 'Gustav', annotation: 'Аннотация.', url: 'https://example.github.io/Novell/', socialImage: 'assets/og/cover.jpg' };

function fixture(overrides = {}) {
  return new Map(Object.entries({
    'content/site.json': JSON.stringify(SITE),
    'content/book/vol-1/volume.json': JSON.stringify({ number: 1, title: 'Том I', status: 'ongoing' }),
    'content/book/vol-1/000-prolog.md': '# Пролог. Начало\n\nПервый абзац пролога.\n',
    'content/book/vol-1/001-glava.md': '# Глава 1. Кадр\n\nТекст главы с "кавычками" и <тегом>.\n![[art]]\n',
    'content/characters/hero.json': JSON.stringify({ id: 'hero', name: 'Герой', teaser: 'Главный герой.', portrait: 'characters/hero', relations: [{ id: 'friend', relation: 'Друг' }] }),
    'content/characters/friend.json': JSON.stringify({ id: 'friend', name: 'Друг' }),
    'content/codex/categories.json': JSON.stringify({ categories: [{ id: 'myths', title: 'Мифы' }] }),
    'content/codex/myths/dragon.md': '---\ntitle: Дракон\nsources: ["1/1"]\n---\nОписание [[Герой]].\n',
    'content/gallery/gallery.json': JSON.stringify({ items: [{ id: 'art', title: 'Арт', label: 'Сцена', kind: 'scene', image: 'scenes/art', volume: 1, chapter: 1 }] }),
    'content/map/map.json': JSON.stringify({ title: 'Карта', layers: [{ id: 'base', name: 'Основная', image: 'map/base' }] }),
    ...overrides,
  }));
}

const IMAGES = { images: { 'characters/hero': { w: 600, h: 800, widths: [400, 600], og: true }, 'scenes/art': { w: 1600, h: 900, widths: [400, 800, 1400] }, 'map/base': { w: 1000, h: 500, widths: [640, 1000] } } };

test('хэш: детерминированный, 8 шестнадцатеричных знаков, чувствителен к тексту', () => {
  assert.match(hashText('абв'), /^[0-9a-f]{8}$/);
  assert.equal(hashText('абв'), hashText('абв'));
  assert.notEqual(hashText('абв'), hashText('абг'));
});

test('сборка из файлов в памяти: индексы и счётчики', () => {
  const r = buildIndexes(fixture(), { imageManifest: IMAGES });
  assert.deepEqual(r.errors, []);
  assert.equal(r.outputs['book.json'].volumes[0].chapters.length, 2);
  assert.deepEqual(r.outputs['book.json'].volumes[0].chapters[1].figures, ['art']);
  assert.deepEqual(r.outputs['characters.json'].characters.find((c) => c.id === 'friend').relatedBy, [{ id: 'hero', relation: 'Друг' }]);
  assert.equal(r.outputs['codex.json'].articles[0].sources[0].title, 'Кадр');
  assert.equal(r.outputs['gallery.json'].items[0].chapterTitle, 'Кадр');
  assert.equal(r.counts.chapters, 2);
  assert.ok(r.files['data/book.json'].endsWith('\n'));
});

test('ошибка в контенте останавливает сборку с понятным сообщением', () => {
  const r = buildIndexes(fixture({ 'content/characters/friend.json': '{ битый' }), { imageManifest: IMAGES });
  assert.ok(r.errors.some((e) => e.startsWith('content/characters/friend.json: не читается как JSON')));
});

test('страницы-превью для соцсетей: заголовок, описание, картинка, переход в приложение', () => {
  const r = buildIndexes(fixture(), { imageManifest: IMAGES });
  const page = r.files['s/read/1/1.html'];
  assert.ok(page, 'страница главы');
  assert.match(page, /<meta property="og:title" content="Глава 1\. Кадр — Хроники Фрейдра">/);
  assert.match(page, /<meta property="og:description" content="Текст главы с «кавычками» и &lt;тегом&gt;\.">/);
  assert.match(page, /<meta property="og:image" content="https:\/\/example\.github\.io\/Novell\/assets\/og\/cover\.jpg">/);
  assert.match(page, /<link rel="canonical" href="https:\/\/example\.github\.io\/Novell\/s\/read\/1\/1\.html">/);
  assert.match(page, /location\.replace\('\.\.\/\.\.\/\.\.\/#\/read\/1\/1'\)/);
  assert.doesNotMatch(page, /http-equiv="refresh"/, 'краулеры не должны уходить на главную');
  const hero = r.files['s/characters/hero.html'];
  assert.match(hero, /<meta property="og:image" content="https:\/\/example\.github\.io\/Novell\/assets\/og\/characters\/hero\.jpg">/);
  assert.match(hero, /<meta property="og:description" content="Главный герой\.">/);
  assert.ok(r.files['s/codex/myths/dragon.html']);
  assert.ok(r.files['s/gallery/art.html']);
});

test('sitemap перечисляет главную и страницы-превью', () => {
  const r = buildIndexes(fixture(), { imageManifest: IMAGES });
  assert.match(r.files['sitemap.xml'], /<loc>https:\/\/example\.github\.io\/Novell\/<\/loc>/);
  assert.match(r.files['sitemap.xml'], /<loc>https:\/\/example\.github\.io\/Novell\/s\/read\/1\/1\.html<\/loc>/);
});

test('блок Open Graph в index.html обновляется между маркерами', () => {
  const indexHtml = '<head>\n<!-- og:start -->старое<!-- og:end -->\n</head>';
  const r = buildIndexes(fixture(), { imageManifest: IMAGES, indexHtml });
  const html = r.files['index.html'];
  assert.match(html, /<!-- og:start -->[\s\S]*<meta property="og:url" content="https:\/\/example\.github\.io\/Novell\/">[\s\S]*<!-- og:end -->/);
  assert.doesNotMatch(html, /старое/);
});

test('описание превью не раскрывает спойлеры', () => {
  const r = buildIndexes(fixture({ 'content/characters/friend.json': JSON.stringify({ id: 'friend', name: 'Друг', teaser: 'Тайный ||предатель|| ордена.' }) }), { imageManifest: IMAGES });
  assert.match(r.files['s/characters/friend.html'], /content="Тайный … ордена\."/);
  assert.doesNotMatch(r.files['s/characters/friend.html'], /предатель/);
});

test('без url сайта превью не создаются, но индексы собираются', () => {
  const { url, ...site } = SITE;
  const r = buildIndexes(fixture({ 'content/site.json': JSON.stringify(site) }), { imageManifest: IMAGES });
  assert.deepEqual(r.errors, []);
  assert.ok(r.files['data/book.json']);
  assert.ok(!Object.keys(r.files).some((f) => f.startsWith('s/')));
  assert.ok(r.warnings.some((w) => w.includes('нет url сайта')));
});

test('версия сборки меняется при обновлении манифеста картинок', () => {
  const a = buildIndexes(fixture(), { imageManifest: IMAGES });
  const b = buildIndexes(fixture(), { imageManifest: { images: { ...IMAGES.images, 'scenes/new': { w: 10, h: 10, widths: [10] } } } });
  assert.notEqual(a.outputs['build.json'].version, b.outputs['build.json'].version);
});
