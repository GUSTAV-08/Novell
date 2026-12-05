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

test('статья со скрытием до главы: поле в индексе, описание превью без раскрытия', () => {
  const r = buildIndexes(fixture({ 'content/codex/myths/dragon.md': '---\ntitle: Дракон\nunlockChapter: 1\n---\nДракон ||sp:1|оказался отцом|| героя.\n' }), { imageManifest: IMAGES });
  assert.deepEqual(r.errors, []);
  const article = r.outputs['codex.json'].articles[0];
  assert.equal(article.unlockChapter, '1/1');
  assert.doesNotMatch(r.files['s/codex/myths/dragon.html'], /отцом/);
  assert.doesNotMatch(r.files['s/codex/myths/dragon.html'], /<meta property="og:description" content="Дракон/);
});

test('непонятная ссылка на главу в спойлере — предупреждение', () => {
  const r = buildIndexes(fixture({
    'content/codex/myths/dragon.md': '---\ntitle: Дракон\nunlockChapter: скоро\n---\nТекст ||sp:abc|тайна||.\n',
    'content/characters/friend.json': JSON.stringify({ id: 'friend', name: 'Друг', relations: [{ id: 'hero', relation: 'Друг', unlockChapter: 'потом' }] }),
  }), { imageManifest: IMAGES });
  assert.ok(r.warnings.some((w) => w.includes('dragon.md') && w.includes('«скоро»')));
  assert.ok(r.warnings.some((w) => w.includes('dragon.md') && w.includes('«abc»')));
  assert.ok(r.warnings.some((w) => w.includes('friend.json') && w.includes('«потом»')));
});

test('дата публикации главы попадает в оглавление; RSS-лента — свежие главы сверху', () => {
  const r = buildIndexes(fixture({
    'content/book/vol-1/000-prolog.md': '---\npublishedAt: 2026-11-20\n---\n# Пролог. Начало\n\nПервый абзац & «пролога».\n',
    'content/book/vol-1/001-glava.md': '---\npublishedAt: 2026-12-03\n---\n# Глава 1. Кадр\n\nТекст главы.\n',
  }), { imageManifest: IMAGES });
  assert.deepEqual(r.errors, []);
  assert.equal(r.outputs['book.json'].volumes[0].chapters[1].publishedAt, '2026-12-03');
  const feed = r.files['feed.xml'];
  assert.match(feed, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<rss version="2\.0" xmlns:atom="http:\/\/www\.w3\.org\/2005\/Atom">/);
  assert.match(feed, /<atom:link href="https:\/\/example\.github\.io\/Novell\/feed\.xml" rel="self" type="application\/rss\+xml"\/>/);
  const titles = [...feed.matchAll(/<item>\s*<title>([^<]+)<\/title>/g)].map((m) => m[1]);
  assert.deepEqual(titles, ['Глава 1. Кадр', 'Пролог. Начало']);
  assert.match(feed, /<link>https:\/\/example\.github\.io\/Novell\/s\/read\/1\/1\.html<\/link>/);
  assert.match(feed, /<pubDate>Thu, 03 Dec 2026 00:00:00 GMT<\/pubDate>/);
  assert.match(feed, /Первый абзац &amp; «пролога»\./);
});

test('неверная дата публикации — предупреждение, глава без даты', () => {
  const r = buildIndexes(fixture({ 'content/book/vol-1/001-glava.md': '---\npublishedAt: 3 декабря\n---\n# Глава 1. Кадр\n\nТекст.\n' }), { imageManifest: IMAGES });
  assert.ok(r.warnings.some((w) => w.includes('001-glava.md') && w.includes('publishedAt')));
  assert.equal(r.outputs['book.json'].volumes[0].chapters[1].publishedAt, undefined);
});

test('в head главной — ссылка на RSS-ленту', () => {
  const r = buildIndexes(fixture(), { imageManifest: IMAGES, indexHtml: '<head>\n<!-- og:start --><!-- og:end -->\n</head>' });
  assert.match(r.files['index.html'], /<link rel="alternate" type="application\/rss\+xml" title="Хроники Фрейдра — новые главы" href="https:\/\/example\.github\.io\/Novell\/feed\.xml">/);
});

/* ---------------- Расписание ---------------- */

const SCHEDULED = '---\npublishedAt: "2026-12-11T18:00+05:00"\n---\n# Глава 2. Тайна\n\nСекретный текст главы.\n';

test('запланированная глава скрыта до времени выхода везде', () => {
  const files = fixture({ 'content/book/vol-1/002-skoro.md': SCHEDULED });
  const before = buildIndexes(files, { imageManifest: IMAGES, now: Date.UTC(2026, 11, 11, 12) });
  assert.deepEqual(before.errors, []);
  const book = before.outputs['book.json'];
  assert.deepEqual(book.volumes[0].chapters.map((c) => c.id), ['0', '1']);
  assert.deepEqual(book.next, { volume: 1, id: '2', label: 'Глава 2', at: '2026-12-11T13:00:00.000Z' });
  assert.ok(!JSON.stringify(book).includes('Тайна'), 'название до выхода не раскрывается');
  assert.equal(before.counts.scheduled, 1);
  assert.equal(before.counts.chapters, 2);
  assert.equal(before.files['s/read/1/2.html'], undefined);
  assert.ok(!before.files['feed.xml'].includes('Тайна'));
  assert.ok(!before.files['sitemap.xml'].includes('read/1/2'));
  assert.ok(!JSON.stringify(before.outputs['search.json']).includes('Тайна'));

  const after = buildIndexes(files, { imageManifest: IMAGES, now: Date.UTC(2026, 11, 11, 13) });
  assert.equal(after.outputs['book.json'].volumes[0].chapters.length, 3);
  assert.equal(after.outputs['book.json'].next, undefined);
  assert.equal(after.counts.scheduled, 0);
  assert.ok(after.files['s/read/1/2.html']);
  assert.ok(after.files['feed.xml'].includes('<pubDate>Fri, 11 Dec 2026 13:00:00 GMT</pubDate>'), 'RSS — точное время выхода');
  assert.notEqual(after.outputs['build.json'].version, before.outputs['build.json'].version);
});

test('предпросмотр с черновиками показывает запланированную главу с пометкой', () => {
  const files = fixture({ 'content/book/vol-1/002-skoro.md': SCHEDULED });
  const preview = buildIndexes(files, { imageManifest: IMAGES, drafts: true, now: Date.UTC(2026, 11, 11, 12) });
  const chapter = preview.outputs['book.json'].volumes[0].chapters.find((c) => c.id === '2');
  assert.equal(chapter.scheduled, true);
  assert.equal(chapter.publishedAt, '2026-12-11T18:00+05:00');
  assert.equal(preview.outputs['book.json'].next.id, '2');
  assert.ok(!preview.files['feed.xml'].includes('Тайна'), 'в RSS — только вышедшие главы');
});

test('ближайшая из нескольких запланированных; черновик с датой — не расписание', () => {
  const files = fixture({
    'content/book/vol-1/002-a.md': '---\npublishedAt: "2026-12-20T18:00+05:00"\n---\n# Глава 2. Позже\n\nТекст.\n',
    'content/book/vol-1/003-b.md': '---\npublishedAt: "2026-12-12T18:00+05:00"\n---\n# Глава 3. Раньше\n\nТекст.\n',
    'content/book/vol-1/004-c.md': '---\npublishedAt: "2026-12-11T18:00+05:00"\ndraft: true\n---\n# Глава 4. Черновик\n\nТекст.\n',
  });
  const r = buildIndexes(files, { imageManifest: IMAGES, now: Date.UTC(2026, 11, 10) });
  assert.equal(r.outputs['book.json'].next.id, '3');
  assert.equal(r.counts.scheduled, 2);
});

test('дата без времени в будущем — глава видна (подпись, не расписание)', () => {
  const files = fixture({ 'content/book/vol-1/002-data.md': '---\npublishedAt: 2099-01-01\n---\n# Глава 2. Дата\n\nТекст.\n' });
  const r = buildIndexes(files, { imageManifest: IMAGES, now: Date.UTC(2026, 11, 10) });
  assert.equal(r.outputs['book.json'].volumes[0].chapters.length, 3);
  assert.equal(r.outputs['book.json'].next, undefined);
});

test('повтор номера с запланированной главой — ошибка сразу, а не в момент выхода', () => {
  const files = fixture({ 'content/book/vol-1/001-dubl.md': '---\npublishedAt: "2026-12-11T18:00+05:00"\n---\n# Глава 1. Дубль\n\nТекст.\n' });
  const r = buildIndexes(files, { imageManifest: IMAGES, now: Date.UTC(2026, 11, 10) });
  assert.ok(r.errors.some((e) => e.includes('два файла с номером главы 1')));
});

test('старое имя поля published тоже понимает расписание', () => {
  const files = fixture({ 'content/book/vol-1/002-skoro.md': '---\npublished: "2026-12-11T18:00+05:00"\n---\n# Глава 2. Тайна\n\nТекст.\n' });
  const r = buildIndexes(files, { imageManifest: IMAGES, now: Date.UTC(2026, 11, 11, 12) });
  assert.equal(r.outputs['book.json'].next?.id, '2');
});

test('арт ждёт обработки на сервере (оригинал в art/, в манифесте нет) — понятное предупреждение, не ошибка', () => {
  const items = [
    { id: 'art', title: 'Арт', kind: 'scene', image: 'scenes/art' },
    { id: 'snow', title: 'Снег', kind: 'scene', image: 'scenes/snow' },
    { id: 'frost', title: 'Иней', kind: 'scene', image: 'scenes/frost' },
    { id: 'lost', title: 'Пропажа', kind: 'scene', image: 'scenes/lost' },
  ];
  const originals = new Set(['art/scenes/snow.jpg', 'art/scenes/frost.PNG']);
  const r = buildIndexes(fixture({ 'content/gallery/gallery.json': JSON.stringify({ items }) }), { imageManifest: IMAGES, exists: (p) => originals.has(p) });
  assert.deepEqual(r.errors, []);
  for (const id of ['scenes/snow', 'scenes/frost']) {
    const warning = r.warnings.find((w) => w.includes(`«${id}»`));
    assert.match(warning, /ещё не обработано — лёгкие версии сделает автосборка на GitHub/, id);
  }
  assert.match(r.warnings.find((w) => w.includes('«scenes/lost»')), /не найдено \(нет в art\//);
  assert.deepEqual(r.outputs['gallery.json'].items.map((i) => i.id), ['art', 'snow', 'frost', 'lost']);
});

test('неверный код GoatCounter в site.json — предупреждение; пустой — статистика просто выключена', () => {
  const withCode = (goatcounter) => buildIndexes(fixture({ 'content/site.json': JSON.stringify({ ...SITE, analytics: { goatcounter } }) }), { imageManifest: IMAGES });
  const bad = withCode('https://My Site');
  assert.deepEqual(bad.errors, []);
  assert.ok(bad.warnings.some((w) => w.includes('analytics.goatcounter') && w.includes('«https://My Site»')));
  for (const ok of ['', 'freydr']) {
    const r = withCode(ok);
    assert.ok(!r.warnings.some((w) => w.includes('analytics')), ok);
    assert.deepEqual(r.outputs['site.json'].analytics, { goatcounter: ok });
  }
});

test('кривой JSON — ошибка с файлом и полем, а не исключение', () => {
  const hero = (extra) => JSON.stringify({ id: 'hero', name: 'Герой', ...extra });
  const cases = [
    ['content/gallery/gallery.json', '{"items":[null]}'],
    ['content/gallery/gallery.json', '{"items":"x"}'],
    ['content/gallery/gallery.json', '[]'],
    ['content/characters/hero.json', hero({ relations: 'elvira' })],
    ['content/characters/hero.json', hero({ name: 5 })],
    ['content/characters/hero.json', hero({ relations: [null] })],
    ['content/characters/hero.json', hero({ aliases: 5 })],
    ['content/characters/hero.json', hero({ trivia: {} })],
    ['content/characters/hero.json', hero({ stats: [] })],
    ['content/characters/hero.json', hero({ power: 'max' })],
    ['content/characters/hero.json', hero({ sheets: [7] })],
    ['content/codex/categories.json', '{"categories":[null]}'],
    ['content/codex/categories.json', '{"categories":{}}'],
    ['content/map/map.json', '{"layers":[5]}'],
    ['content/map/map.json', '{"layers":"base"}'],
  ];
  for (const [file, text] of cases) {
    let r;
    assert.doesNotThrow(() => { r = buildIndexes(fixture({ [file]: text }), { imageManifest: IMAGES }); }, `${file}: ${text}`);
    assert.ok(r.errors.some((e) => e.includes(file)), `${file}: ${text} → ${JSON.stringify(r.errors)}`);
  }
});

test('кривой элемент списка пропускается, остальные собираются', () => {
  const gallery = JSON.stringify({ items: [null, { id: 'art', title: 'Арт', image: 'scenes/art' }] });
  const r = buildIndexes(fixture({ 'content/gallery/gallery.json': gallery }), { imageManifest: IMAGES });
  assert.ok(r.errors.some((e) => e.includes('content/gallery/gallery.json') && e.includes('элемент 1')), JSON.stringify(r.errors));
  assert.deepEqual(r.outputs['gallery.json'].items.map((i) => i.id), ['art']);
});

test('поиск не находит слова из спойлеров (Кодекс и анкеты)', () => {
  const r = buildIndexes(fixture({
    'content/codex/myths/dragon.md': '---\ntitle: Дракон\n---\nТайна ||sp:5|Гномья секира|| хранится.\n',
    'content/characters/friend.json': JSON.stringify({ id: 'friend', name: 'Друг', teaser: 'Тайный ||предатель|| ордена.' }),
  }), { imageManifest: IMAGES });
  const docs = r.outputs['search.json'].docs;
  const article = docs.find((d) => d.type === 'codex' && d.id === 'dragon');
  assert.match(article.text, /тайна/);
  assert.doesNotMatch(article.text, /гномья|секира/);
  const friend = docs.find((d) => d.type === 'character' && d.id === 'friend');
  assert.match(friend.text, /тайный/);
  assert.doesNotMatch(friend.text, /предатель/);
});
