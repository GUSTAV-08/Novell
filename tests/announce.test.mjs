import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { publishedKeys, announcePlan, telegramMessages, indexNowUrls, runAnnounce } from '../tools/lib/announce.mjs';
import { indexNowKey } from '../src/lib/static-pages.js';

const URL_BASE = 'https://example.github.io/Novell/';
const SITE = { title: 'Хроники Фрейдра', url: URL_BASE, telegram: 'https://t.me/freydr_chronicles' };
const ch = (id, title = `Название ${id}`, extra = {}) => ({
  id: String(id), label: id === 0 ? 'Пролог' : `Глава ${id}`, title, file: `content/book/vol-1/${String(id).padStart(3, '0')}-x.md`, ...extra,
});
const bookOf = (...chapters) => ({ volumes: [{ number: 1, title: 'Том I', chapters }] });

/* ---------- Состояние: какие главы уже объявлены ---------- */

test('вышедшие главы — «том/глава» по порядку книги, без черновиков и запланированных', () => {
  const book = {
    volumes: [
      { number: 1, title: 'Том I', chapters: [ch(0), ch(1), ch(2, 'Черновик', { draft: true }), ch(3, 'Позже', { scheduled: true })] },
      { number: 2, title: 'Том II', chapters: [ch(1)] },
    ],
  };
  assert.deepEqual(publishedKeys(book), ['1/0', '1/1', '2/1']);
  assert.deepEqual(publishedKeys(null), []);
});

test('первый запуск (нет или битое состояние): запомнить все вышедшие, ничего не объявлять', () => {
  const book = bookOf(ch(0), ch(1), ch(2));
  for (const state of [null, undefined, 'мусор', {}, { chapters: 'x' }, { chapters: [1, 2] }]) {
    const plan = announcePlan(book, state);
    assert.equal(plan.initial, true, JSON.stringify(state));
    assert.deepEqual(plan.fresh, []);
    assert.deepEqual(plan.state, { chapters: ['1/0', '1/1', '1/2'] });
    assert.equal(plan.changed, true);
  }
});

test('новая глава — объявить; повтор с тем же состоянием — ничего', () => {
  const book = bookOf(ch(0), ch(1), ch(2));
  const plan = announcePlan(book, { chapters: ['1/0', '1/1'] });
  assert.equal(plan.initial, false);
  assert.deepEqual(plan.fresh, ['1/2']);
  assert.deepEqual(plan.state, { chapters: ['1/0', '1/1', '1/2'] });
  assert.equal(plan.changed, true);
  const again = announcePlan(book, plan.state);
  assert.deepEqual(again.fresh, []);
  assert.equal(again.changed, false);
});

test('пробная глава вышла и удалена — настоящая глава с тем же номером всё равно объявляется', () => {
  let state = { chapters: ['1/0', '1/1'] };
  let plan = announcePlan(bookOf(ch(0), ch(1), ch(2, 'Проба')), state);
  assert.deepEqual(plan.fresh, ['1/2']);
  state = plan.state;
  plan = announcePlan(bookOf(ch(0), ch(1)), state);
  assert.deepEqual(plan.fresh, []);
  assert.deepEqual(plan.state.chapters, ['1/0', '1/1'], 'состояние — зеркало вышедших: удалённая глава уходит');
  assert.equal(plan.changed, true);
  state = plan.state;
  plan = announcePlan(bookOf(ch(0), ch(1), ch(2, 'Настоящая')), state);
  assert.deepEqual(plan.fresh, ['1/2']);
});

test('черновик и запланированная глава не объявляются', () => {
  const plan = announcePlan(bookOf(ch(0), ch(1), ch(2, 'Черновик', { draft: true }), ch(3, 'Позже', { scheduled: true })), { chapters: ['1/0', '1/1'] });
  assert.deepEqual(plan.fresh, []);
  assert.equal(plan.changed, false);
});

/* ---------- Сообщения в Telegram ---------- */

test('сообщение о главе: название, том, отрывок и ссылка — HTML экранирован', () => {
  const book = bookOf(ch(0), ch(1, 'Кадр <тег> & «ёлочки»'));
  const [message, ...rest] = telegramMessages({ site: SITE, book, chapters: ['1/1'], excerpts: new Map([['1/1', 'Отрывок <b>не тег</b> & ещё']]) });
  assert.equal(rest.length, 0);
  assert.equal(message.url, `${URL_BASE}s/read/1/1.html`);
  assert.match(message.text, /^<b>Глава 1\. Кадр &lt;тег&gt; &amp; «ёлочки»<\/b>\n/);
  assert.match(message.text, /Том I · Хроники Фрейдра/);
  assert.match(message.text, /Отрывок &lt;b&gt;не тег&lt;\/b&gt; &amp; ещё/);
  assert.match(message.text, /<a href="https:\/\/example\.github\.io\/Novell\/s\/read\/1\/1\.html">Читать главу →<\/a>$/);
});

test('до 5 глав — по сообщению на главу; больше — одно общее со ссылкой на оглавление', () => {
  const book = bookOf(...Array.from({ length: 8 }, (_, i) => ch(i + 1)));
  const keys = publishedKeys(book);
  const five = telegramMessages({ site: SITE, book, chapters: keys.slice(0, 5), excerpts: new Map() });
  assert.deepEqual(five.map((m) => m.url), keys.slice(0, 5).map((k) => `${URL_BASE}s/read/${k}.html`));
  const [one, ...rest] = telegramMessages({ site: SITE, book, chapters: keys, excerpts: new Map() });
  assert.equal(rest.length, 0);
  assert.match(one.text, /^<b>Вышло новых глав: 8<\/b>/);
  assert.equal((one.text.match(/^• /gm) ?? []).length, 5);
  assert.match(one.text, /и ещё 3/);
  assert.equal(one.url, `${URL_BASE}s/read.html`);
  // неизвестная глава (удалили между сборкой и анонсом) пропускается
  assert.equal(telegramMessages({ site: SITE, book, chapters: ['9/9'], excerpts: new Map() }).length, 0);
});

/* ---------- IndexNow ---------- */

const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${URL_BASE}</loc></url>
  <url><loc>${URL_BASE}s/read.html</loc></url>
  <url><loc>${URL_BASE}s/read/1/1.html</loc><lastmod>2026-12-03</lastmod></url>
  <url><loc>${URL_BASE}s/characters/hero.html</loc></url>
</urlset>
`;

test('IndexNow: первый запуск — все страницы s/ из sitemap; потом — новые главы, предыдущие им и оглавление', () => {
  const book = { volumes: [{ number: 1, title: 'Том I', chapters: [ch(0), ch(1), ch(2)] }, { number: 2, title: 'Том II', chapters: [ch(1)] }] };
  assert.deepEqual(indexNowUrls({ site: SITE, book, chapters: [], initial: true, sitemap: SITEMAP }), [
    `${URL_BASE}s/read.html`, `${URL_BASE}s/read/1/1.html`, `${URL_BASE}s/characters/hero.html`,
  ]);
  assert.deepEqual(indexNowUrls({ site: SITE, book, chapters: ['1/2', '2/1'], initial: false, sitemap: SITEMAP }), [
    `${URL_BASE}s/read/1/2.html`, `${URL_BASE}s/read/2/1.html`, `${URL_BASE}s/read/1/1.html`, `${URL_BASE}s/read.html`,
  ]);
  assert.deepEqual(indexNowUrls({ site: SITE, book, chapters: [], initial: false, sitemap: SITEMAP }), []);
});

/* ---------- Запуск после выкладки ---------- */

const TOKEN = '123456789:SECRET-token_value';

function siteRoot({ site = SITE } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'announce-'));
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  write('data/book.json', JSON.stringify(bookOf(ch(0, 'Начало'), ch(1, 'Кадр'), ch(2, 'Тайна'))));
  write('data/site.json', JSON.stringify(site));
  write('sitemap.xml', SITEMAP);
  write('content/book/vol-1/002-x.md', '---\npublishedAt: 2026-12-11T18:00+05:00\n---\n# Глава 2. Тайна\n\nСнег падал на ||sp:3|гномью секиру|| крыши лагеря.\n');
  return root;
}

function fakeFetch(handler) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), body: init.body ? JSON.parse(init.body) : null });
    return handler(String(url));
  };
  return { fetch, calls };
}
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fine = (url) => (url.includes('api.telegram.org') ? json(200, { ok: true, result: {} }) : new Response('', { status: 202 }));
const ANNOUNCE = JSON.stringify({ initial: false, chapters: ['1/2'] });

async function run(env, handler = fine, options = {}) {
  const { fetch, calls } = fakeFetch(handler);
  const lines = [];
  const result = await runAnnounce({ root: siteRoot(options), env, fetch, log: (line) => lines.push(line) });
  return { result, calls, log: lines.join('\n') };
}

test('анонс: Telegram — по сообщению на главу с превью страницы, IndexNow — новые адреса', async () => {
  const { result, calls, log } = await run({ ANNOUNCE, TELEGRAM_BOT_TOKEN: TOKEN });
  const tg = calls.find((c) => c.url.includes('api.telegram.org'));
  assert.equal(tg.url, `https://api.telegram.org/bot${TOKEN}/sendMessage`);
  assert.equal(tg.body.chat_id, '@freydr_chronicles');
  assert.equal(tg.body.parse_mode, 'HTML');
  assert.deepEqual(tg.body.link_preview_options, { url: `${URL_BASE}s/read/1/2.html`, prefer_large_media: true });
  assert.match(tg.body.text, /^<b>Глава 2\. Тайна<\/b>/);
  assert.match(tg.body.text, /Снег падал на … крыши лагеря\./);
  assert.doesNotMatch(tg.body.text, /секир/, 'спойлер не уходит в канал');
  const key = indexNowKey(URL_BASE);
  const indexNow = calls.find((c) => c.url === 'https://api.indexnow.org/indexnow');
  assert.deepEqual(indexNow.body, {
    host: 'example.github.io', key, keyLocation: `${URL_BASE}s/${key}.txt`,
    urlList: [`${URL_BASE}s/read/1/2.html`, `${URL_BASE}s/read/1/1.html`, `${URL_BASE}s/read.html`],
  });
  assert.match(result.telegram, /^✓/);
  assert.match(result.indexNow, /^✓/);
  assert.ok(!log.includes(TOKEN), 'токен не попадает в журнал');
});

test('анонс: без токена — Telegram «не настроен», IndexNow всё равно отправлен', async () => {
  const { result, calls } = await run({ ANNOUNCE });
  assert.ok(!calls.some((c) => c.url.includes('api.telegram.org')));
  assert.match(result.telegram, /не настроен/);
  assert.ok(calls.some((c) => c.url === 'https://api.indexnow.org/indexnow'));
  assert.match(result.indexNow, /^✓/);
});

test('анонс: закрытый канал из TELEGRAM_CHAT_ID; без канала — подсказка', async () => {
  const { calls } = await run({ ANNOUNCE, TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: '-1001234567890' });
  assert.equal(calls.find((c) => c.url.includes('api.telegram.org')).body.chat_id, '-1001234567890');
  const none = await run({ ANNOUNCE, TELEGRAM_BOT_TOKEN: TOKEN }, fine, { site: { ...SITE, telegram: '' } });
  assert.ok(!none.calls.some((c) => c.url.includes('api.telegram.org')));
  assert.match(none.result.telegram, /^⚠.*канал/);
});

test('анонс: 403 от Telegram — подсказка про администратора канала; токен не в журнале', async () => {
  const { result, log } = await run({ ANNOUNCE, TELEGRAM_BOT_TOKEN: TOKEN }, (url) => (url.includes('api.telegram.org')
    ? json(403, { ok: false, error_code: 403, description: 'Forbidden: bot is not a member of the channel chat' })
    : new Response('', { status: 200 })));
  assert.match(result.telegram, /^⚠/);
  assert.match(result.telegram, /администратор канала/);
  assert.match(result.indexNow, /^✓/);
  assert.ok(!log.includes(TOKEN) && !result.telegram.includes(TOKEN));
});

test('анонс: нет связи — предупреждения, без исключений и без токена в тексте', async () => {
  const { result, log } = await run({ ANNOUNCE, TELEGRAM_BOT_TOKEN: TOKEN }, (url) => {
    throw new TypeError(`fetch failed: ${url}`);
  });
  assert.match(result.telegram, /^⚠/);
  assert.match(result.indexNow, /^⚠/);
  assert.ok(!log.includes(TOKEN) && !result.telegram.includes(TOKEN) && !result.indexNow.includes(TOKEN), log);
});

test('анонс: первый запуск — в Telegram ничего, поисковикам — все страницы s/', async () => {
  const { result, calls } = await run({ ANNOUNCE: JSON.stringify({ initial: true, chapters: [] }), TELEGRAM_BOT_TOKEN: TOKEN });
  assert.ok(!calls.some((c) => c.url.includes('api.telegram.org')));
  assert.match(result.telegram, /первый запуск/);
  assert.deepEqual(calls.find((c) => c.url === 'https://api.indexnow.org/indexnow').body.urlList, [`${URL_BASE}s/read.html`, `${URL_BASE}s/read/1/1.html`, `${URL_BASE}s/characters/hero.html`]);
});

test('анонс: ANNOUNCE пустой или битый — ничего не отправляется', async () => {
  for (const value of [undefined, '', '{битый', '{"chapters":"1/2"}', '[]', 'null']) {
    const { calls, result } = await run({ ANNOUNCE: value, TELEGRAM_BOT_TOKEN: TOKEN });
    assert.equal(calls.length, 0, String(value));
    assert.match(result.telegram, /нечего/, String(value));
  }
});

test('анонс: токен скрыт, даже если Telegram вернул его в описании ошибки', async () => {
  const { result, log } = await run({ ANNOUNCE, TELEGRAM_BOT_TOKEN: TOKEN }, (url) => (url.includes('api.telegram.org')
    ? json(400, { ok: false, error_code: 400, description: `Bad Request: can't parse bot${TOKEN}` })
    : new Response('', { status: 202 })));
  assert.match(result.telegram, /^⚠ Telegram: Telegram ответил 400: Bad Request/);
  assert.ok(!result.telegram.includes(TOKEN) && !log.includes(TOKEN), result.telegram);
  assert.match(result.telegram, /\*\*\*/);
});

test('проверка бота (ручной запуск с галочкой): одно проверочное сообщение, без IndexNow', async () => {
  const { result, calls } = await run({ ANNOUNCE: '', TELEGRAM_TEST: 'true', TELEGRAM_BOT_TOKEN: TOKEN });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.chat_id, '@freydr_chronicles');
  assert.match(calls[0].body.text, /^<b>Проверка анонсов<\/b>/);
  assert.deepEqual(calls[0].body.link_preview_options, { url: URL_BASE, prefer_large_media: true });
  assert.match(result.telegram, /^✓ Telegram: проверочное сообщение отправлено/);
  // Без токена — подсказка; галочка не снята — ничего не отправлено
  assert.match((await run({ ANNOUNCE: '', TELEGRAM_TEST: 'true' })).result.telegram, /не настроен/);
  assert.equal((await run({ ANNOUNCE: '', TELEGRAM_TEST: 'false', TELEGRAM_BOT_TOKEN: TOKEN })).calls.length, 0);
});

test('проверка бота вместе с новой главой: уходит анонс главы, а не проверка', async () => {
  const { calls } = await run({ ANNOUNCE, TELEGRAM_TEST: 'true', TELEGRAM_BOT_TOKEN: TOKEN });
  const tg = calls.filter((c) => c.url.includes('api.telegram.org'));
  assert.equal(tg.length, 1);
  assert.match(tg[0].body.text, /^<b>Глава 2\. Тайна<\/b>/);
});

test('проверка бота в первый запуск анонсов: проверочное сообщение уходит, поисковикам — все страницы', async () => {
  const { result, calls } = await run({ ANNOUNCE: JSON.stringify({ initial: true, chapters: [] }), TELEGRAM_TEST: 'true', TELEGRAM_BOT_TOKEN: TOKEN });
  const tg = calls.filter((c) => c.url.includes('api.telegram.org'));
  assert.equal(tg.length, 1);
  assert.match(tg[0].body.text, /^<b>Проверка анонсов<\/b>/);
  assert.match(result.telegram, /^✓ Telegram: проверочное сообщение отправлено/);
  assert.equal(calls.find((c) => c.url === 'https://api.indexnow.org/indexnow').body.urlList.length, 3);
});
