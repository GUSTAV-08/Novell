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
  assert.doesNotMatch(page, /шутка/);
  assert.match(page, /<span class="sp-locked">Спойлер<\/span>/);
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

/* ---------- Анкеты, Кодекс, галерея, разделы ---------- */

const HERO = JSON.stringify({
  id: 'hero', name: 'Герой', role: 'Главный герой', teaser: 'Главный герой.', quote: 'Вперёд!', portrait: 'characters/hero',
  stats: { race: 'Человек', age: '16 лет' },
  biography: 'Вырос ||sp:5|в замке||, а потом ушёл.',
  weapons: [{ name: 'Топор отца' }, { name: 'Секира', unlockChapter: 'future' }],
  relations: [{ id: 'friend', relation: 'Друг' }, { id: 'villain', relation: 'Тайный враг', unlockChapter: 5 }],
  trivia: ['Любит снег.'],
  secrets: ['Он — ||наследник||.'],
});

test('анкета: тизер, факты, связи и интересное — без закрытого и без тайн', () => {
  const r = build({ 'content/characters/hero.json': HERO, 'content/characters/villain.json': JSON.stringify({ id: 'villain', name: 'Злодей' }) });
  const page = r.files['s/characters/hero.html'];
  assert.match(page, /<h1>Герой<\/h1>/);
  assert.match(page, /Главный герой\./);
  assert.match(page, /Вперёд!/);
  assert.match(page, /<dt>Раса<\/dt><dd>Человек<\/dd>/);
  assert.match(page, /<a href="friend\.html">Друг<\/a>/);
  assert.doesNotMatch(page, /villain\.html|Тайный враг/, 'закрытая связь не выводится');
  assert.doesNotMatch(page, /в замке/);
  assert.match(page, /<span class="sp-locked">Скрыто до Главы 5<\/span>/);
  assert.match(page, /Топор отца/);
  assert.doesNotMatch(page, /Секира/, 'закрытое оружие не выводится');
  assert.match(page, /Любит снег\./);
  assert.doesNotMatch(page, /наследник/, 'тайны не выводятся');
  assert.match(page, /<img [^>]*src="\.\.\/\.\.\/assets\/img\/characters\/hero-400\.webp"/);
  assert.ok(page.includes("location.replace('../../#/characters/hero')"));
  // Обратная связь: у друга — ссылка на героя
  assert.match(r.files['s/characters/friend.html'], /<a href="hero\.html">Герой<\/a>/);
});

test('статья Кодекса: текст, ссылки на анкеты и главы', () => {
  const page = build().files['s/codex/myths/dragon.html'];
  assert.match(page, /<h1>Дракон<\/h1>/);
  assert.match(page, /Описание <a class="md-link" href="\.\.\/\.\.\/characters\/hero\.html">Герой<\/a>/);
  assert.match(page, /<a href="\.\.\/\.\.\/read\/1\/1\.html">Глава 1\. Кадр<\/a>/);
  assert.match(page, /href="\.\.\/\.\.\/codex\/myths\.html"|href="\.\.\/myths\.html"/);
});

test('закрытая статья: только заголовок и подсказка, noindex и не в sitemap', () => {
  const r = build({ 'content/codex/myths/secret.md': '---\ntitle: Тайна\nunlockChapter: 5\n---\nСекретный текст.\n' });
  const page = r.files['s/codex/myths/secret.html'];
  assert.match(page, /<h1>Тайна<\/h1>/);
  assert.doesNotMatch(page, /Секретный текст/);
  assert.match(page, /<meta name="robots" content="noindex, follow">/);
  assert.match(page, /Статья откроется в приложении после Главы 5\./);
  assert.doesNotMatch(r.files['sitemap.xml'], /secret\.html/);
  assert.doesNotMatch(r.files['s/codex/myths.html'], /Секретный текст/);
  assert.match(r.files['s/codex/myths.html'], /href="myths\/secret\.html">Тайна<\/a>/);
});

test('разделы Кодекса: оглавление Кодекса и категория — переход в приложение на свой маршрут', () => {
  const r = build();
  const category = r.files['s/codex/myths.html'];
  assert.ok(category.includes("location.replace('../../#/codex/myths')"));
  assert.match(category, /<h1>Мифы<\/h1>/);
  assert.match(category, /href="myths\/dragon\.html">Дракон<\/a>/);
  const hub = r.files['s/codex.html'];
  assert.ok(hub.includes("location.replace('../#/codex')"));
  assert.match(hub, /href="codex\/myths\.html">Мифы<\/a>/);
});

test('галерея: арт с крупной картинкой и srcset, ссылки на главу; раздел — сетка превью', () => {
  const r = build();
  const page = r.files['s/gallery/art.html'];
  assert.match(page, /<img [^>]*src="\.\.\/\.\.\/assets\/img\/scenes\/art-1400\.webp"[^>]*srcset="/);
  assert.match(page, /<a href="\.\.\/read\/1\/1\.html">Глава 1\. Кадр<\/a>/);
  const hub = r.files['s/gallery.html'];
  assert.ok(hub.includes("location.replace('../#/gallery')"));
  assert.match(hub, /<a href="gallery\/art\.html">/);
  assert.match(hub, /<img [^>]*src="\.\.\/assets\/img\/scenes\/art-400\.webp"/);
});

test('раздел персонажей: все анкеты со ссылками', () => {
  const hub = build().files['s/characters.html'];
  assert.ok(hub.includes("location.replace('../#/characters')"));
  assert.match(hub, /href="characters\/hero\.html">Герой<\/a>/);
  assert.match(hub, /href="characters\/friend\.html">Друг<\/a>/);
});
