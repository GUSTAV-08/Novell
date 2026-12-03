import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIndexes } from '../src/lib/indexer.js';
import { fixture, IMAGES } from './helpers/fixture.mjs';

const build = (overrides, options = {}) => buildIndexes(fixture(overrides), { imageManifest: IMAGES, ...options });
const VOL2 = {
  'content/book/vol-2/volume.json': JSON.stringify({ number: 2, title: 'Том II' }),
  'content/book/vol-2/001-dalee.md': '# Глава 1. Далее\n\nПродолжение.\n',
};

test('глава — полный текст, без переадресации для нового читателя', () => {
  const page = build().files['s/read/1/1.html'];
  assert.match(page, /<h1>Глава 1\. Кадр<\/h1>/);
  assert.match(page, /Текст главы с «кавычками» и &lt;тегом&gt;\./);
  // Вернувшийся читатель (есть хранилище приложения) — сразу в приложение на ту же главу; новый — остаётся
  assert.ok(page.includes("localStorage.getItem('freydr:v2')"));
  assert.ok(page.includes("location.replace('../../../#/read/1/1')"));
  assert.doesNotMatch(page, /<script>location\.replace/);
  assert.match(page, /href="\.\.\/\.\.\/\.\.\/#\/read\/1\/1"/, 'кнопка «Открыть в читалке»');
  assert.match(page, /<link rel="alternate" type="application\/rss\+xml"[^>]*href="\.\.\/\.\.\/\.\.\/feed\.xml"/);
  assert.match(page, /<html lang="ru">/);
});

test('иллюстрация главы — адаптивная картинка с путями от корня сайта', () => {
  const page = build().files['s/read/1/1.html'];
  const img = page.match(/<img [^>]*>/)?.[0] ?? '';
  assert.match(img, /src="\.\.\/\.\.\/\.\.\/assets\/img\/scenes\/art-400\.webp"/);
  assert.match(img, /srcset="\.\.\/\.\.\/\.\.\/assets\/img\/scenes\/art-400\.webp 400w, \.\.\/\.\.\/\.\.\/assets\/img\/scenes\/art-800\.webp 800w, \.\.\/\.\.\/\.\.\/assets\/img\/scenes\/art-1400\.webp 1400w"/);
  assert.match(img, /width="1600" height="900"/);
  assert.match(img, /alt="Арт"/);
  assert.match(img, /loading="lazy"/);
  assert.match(page, /<figcaption>Арт<\/figcaption>/);
});

test('спойлер в главе — только плашка, ссылки [[…]] — на статические страницы', () => {
  const page = build({ 'content/book/vol-1/001-glava.md': '# Глава 1. Кадр\n\nМеч ||sp:future|Бальмунг|| ждёт. Его видел [[Герой]], а ||шутка|| — нет.\n' }).files['s/read/1/1.html'];
  assert.doesNotMatch(page, /Бальмунг/);
  assert.match(page, /<span class="sp-locked">Скрыто: события будущих глав<\/span>/);
  assert.match(page, /<span class="sp" tabindex="0">шутка<\/span>/);
  assert.match(page, /<a class="md-link" href="\.\.\/\.\.\/characters\/hero\.html">Герой<\/a>/);
});

test('соседние главы и оглавление; через границу тома — с названием тома', () => {
  const r = build(VOL2);
  const prologue = r.files['s/read/1/0.html'];
  assert.match(prologue, /<a rel="next" href="1\.html">[^<]*Глава 1\. Кадр/);
  assert.doesNotMatch(prologue, /rel="prev"/);
  const first = r.files['s/read/1/1.html'];
  assert.match(first, /<a rel="prev" href="0\.html">[^<]*Пролог\. Начало/);
  assert.match(first, /href="\.\.\/\.\.\/read\.html"/);
  assert.match(first, /<a rel="next" href="\.\.\/2\/1\.html">[^<]*Том II · Глава 1\. Далее/);
  assert.match(r.files['s/read/2/1.html'], /<a rel="prev" href="\.\.\/1\/1\.html">[^<]*Том I · Глава 1\. Кадр/);
});

test('черновик и запланированная глава — без страниц, даже в drafts', () => {
  const r = build({
    'content/book/vol-1/002-chernovik.md': '---\ndraft: true\n---\n# Глава 2. Черновик\n\nСекрет черновика.\n',
    'content/book/vol-1/003-skoro.md': '---\npublishedAt: 2026-12-11T18:00+05:00\n---\n# Глава 3. Скоро\n\nСекрет будущей главы.\n',
  }, { drafts: true, now: Date.parse('2026-12-04T00:00:00Z') });
  assert.ok(r.files['s/read/1/1.html']);
  assert.equal(r.files['s/read/1/2.html'], undefined);
  assert.equal(r.files['s/read/1/3.html'], undefined);
  assert.doesNotMatch(r.files['s/read/1/1.html'], /rel="next"/, 'последняя вышедшая глава не ведёт к черновику');
  assert.doesNotMatch(r.files['s/read.html'], /Черновик|Скоро/);
  assert.ok(!r.files['sitemap.xml'].includes('s/read/1/2.html') && !r.files['sitemap.xml'].includes('s/read/1/3.html'));
});

test('оглавление: тома, главы, переход в приложение, JSON-LD книги', () => {
  const toc = build(VOL2).files['s/read.html'];
  assert.match(toc, /<h1>Оглавление<\/h1>/);
  assert.match(toc, /Аннотация\./);
  assert.match(toc, /<h2[^>]*>Том I<\/h2>/);
  assert.match(toc, /<h2[^>]*>Том II<\/h2>/);
  assert.match(toc, /href="read\/1\/0\.html">Пролог\. Начало<\/a>/);
  assert.match(toc, /href="read\/1\/1\.html">Глава 1\. Кадр<\/a>/);
  assert.match(toc, /href="read\/2\/1\.html">Глава 1\. Далее<\/a>/);
  assert.ok(toc.includes("location.replace('../#/read')"));
  assert.match(toc, /"@type":"Book"/);
});

test('JSON-LD читается на каждой странице; у главы — Chapter и хлебные крошки', () => {
  const files = build({ 'content/book/vol-1/001-glava.md': '---\npublishedAt: 2026-12-03T18:00+05:00\n---\n# Глава 1. Кадр\n\nТекст </script><script>alert(1)</script>.\n' }).files;
  const pages = Object.entries(files).filter(([path]) => path.startsWith('s/') && path.endsWith('.html'));
  assert.ok(pages.length > 5);
  for (const [path, html] of pages) {
    for (const [, json] of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      assert.doesNotThrow(() => JSON.parse(json), path);
    }
  }
  const chapter = files['s/read/1/1.html'];
  const ld = [...chapter.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const ch = ld.find((x) => x['@type'] === 'Chapter');
  assert.equal(ch.name, 'Глава 1. Кадр');
  assert.equal(ch.url, 'https://example.github.io/Novell/s/read/1/1.html');
  assert.equal(ch.inLanguage, 'ru');
  assert.equal(ch.datePublished, '2026-12-03T13:00:00.000Z');
  assert.equal(ch.isPartOf['@type'], 'Book');
  assert.equal(ch.isPartOf.url, 'https://example.github.io/Novell/');
  const crumbs = ld.find((x) => x['@type'] === 'BreadcrumbList');
  assert.deepEqual(crumbs.itemListElement.map((i) => i.name), ['Хроники Фрейдра', 'Оглавление', 'Глава 1. Кадр']);
  assert.match(chapter, /<time datetime="2026-12-03T13:00:00\.000Z">3 декабря 2026<\/time>/);
  assert.doesNotMatch(chapter, /<\/script><script>alert/);
});
