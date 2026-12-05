/**
 * Анонсы новых глав: какие главы уже объявлены (data/announced.json — пишет tools/autobuild.mjs),
 * сообщения для Telegram-канала и адреса для IndexNow (Яндекс, Bing). Отправляет tools/announce.mjs
 * после выкладки сайта. Чистая логика покрыта тестами в tests/announce.test.mjs.
 *
 * Правила: черновики и запланированные главы не объявляются; первый запуск (нет состояния) только
 * запоминает вышедшие главы; сбой отправки не роняет запуск, а глава всё равно считается объявленной
 * (лучше пропустить анонс, чем прислать его дважды).
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseFrontMatter } from '../../src/lib/frontmatter.js';
import { excerpt } from '../../src/lib/content.js';
import { parseTelegramChannel } from '../../src/lib/social.js';
import { indexNowKey } from '../../src/lib/static-pages.js';

export const ANNOUNCED_PATH = 'data/announced.json';
/** Больше глав за раз — одно общее сообщение, а не лента из десятка. */
const MAX_SEPARATE = 5;
const EXCERPT_LENGTH = 280;
const TIMEOUT = 15000;

const headingOf = (chapter) => [chapter.label, chapter.title].filter(Boolean).join('. ');

/** «том/глава» вышедших глав (не черновик, не запланирована) — в порядке книги. */
export function publishedKeys(book) {
  return (book?.volumes ?? []).flatMap((volume) => (volume.chapters ?? [])
    .filter((chapter) => !chapter.draft && !chapter.scheduled)
    .map((chapter) => `${volume.number}/${chapter.id}`));
}

const validState = (state) => Array.isArray(state?.chapters) && state.chapters.every((key) => typeof key === 'string');

/**
 * Что объявить. Нет или битое состояние — первый запуск: запомнить все вышедшие, ничего не объявлять.
 * Новое состояние — зеркало вышедших: удалённая (например, пробная) глава уходит из него.
 * @returns {{ state: { chapters: string[] }, fresh: string[], initial: boolean, changed: boolean }}
 */
export function announcePlan(book, state) {
  const published = publishedKeys(book);
  if (!validState(state)) return { state: { chapters: published }, fresh: [], initial: true, changed: true };
  const known = new Set(state.chapters);
  const fresh = published.filter((key) => !known.has(key));
  const changed = published.length !== state.chapters.length || published.some((key, i) => key !== state.chapters[i]);
  return { state: { chapters: published }, fresh, initial: false, changed };
}

/** Главы по ключам «том/глава» вместе с томом; неизвестные пропускаются. */
function locate(book, keys) {
  const byKey = new Map((book?.volumes ?? []).flatMap((volume) => (volume.chapters ?? []).map((chapter) => [`${volume.number}/${chapter.id}`, { volume, chapter }])));
  return keys.map((key) => ({ key, ...byKey.get(key) })).filter((item) => item.chapter);
}

const siteUrl = (site) => String(site?.url ?? '').replace(/\/?$/, '/');
const chapterUrl = (site, key) => `${siteUrl(site)}s/read/${key}.html`;
/** Telegram (parse_mode HTML) понимает только &lt; &gt; &amp; &quot;. */
const tg = (text) => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Сообщения для канала: до MAX_SEPARATE глав — по сообщению на главу (название, том, отрывок без спойлеров,
 * ссылка на страницу главы — Telegram покажет её превью), больше — одно общее со ссылкой на оглавление.
 * @returns {{ text: string, url: string }[]}
 */
export function telegramMessages({ site, book, chapters, excerpts = new Map() }) {
  const items = locate(book, chapters);
  if (!items.length) return [];
  if (items.length > MAX_SEPARATE) {
    const url = `${siteUrl(site)}s/read.html`;
    const list = items.slice(0, MAX_SEPARATE).map(({ chapter }) => `• ${tg(headingOf(chapter))}`);
    const more = items.length - MAX_SEPARATE;
    return [{
      url,
      text: [
        `<b>Вышло новых глав: ${items.length}</b>`,
        tg(site.title),
        '',
        ...list,
        ...(more ? [`и ещё ${more}`] : []),
        '',
        `<a href="${tg(url)}">Оглавление →</a>`,
      ].join('\n'),
    }];
  }
  return items.map(({ key, volume, chapter }) => {
    const url = chapterUrl(site, key);
    const text = excerpts.get(key);
    return {
      url,
      text: [
        `<b>${tg(headingOf(chapter))}</b>`,
        `${tg(volume.title)} · ${tg(site.title)}`,
        ...(text ? ['', tg(text)] : []),
        '',
        `<a href="${tg(url)}">Читать главу →</a>`,
      ].join('\n'),
    };
  });
}

/**
 * Адреса для IndexNow (только страницы s/ — там лежит ключ): первый запуск — все из sitemap.xml;
 * иначе — новые главы, предыдущие им (у них появилась ссылка «следующая») и оглавление.
 */
export function indexNowUrls({ site, book, chapters, initial, sitemap }) {
  const scope = `${siteUrl(site)}s/`;
  if (initial) {
    return [...String(sitemap ?? '').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&')).filter((url) => url.startsWith(scope));
  }
  const fresh = locate(book, chapters).map(({ key }) => key);
  if (!fresh.length) return [];
  const order = publishedKeys(book);
  const previous = fresh.map((key) => order[order.indexOf(key) - 1]).filter((key) => key && !fresh.includes(key));
  return [...new Set([...fresh, ...previous])].map((key) => chapterUrl(site, key)).concat(`${scope}read.html`);
}

/* ---------------- Отправка (после выкладки) ---------------- */

function parseAnnounce(value) {
  try {
    const data = JSON.parse(String(value ?? ''));
    if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.chapters) || !data.chapters.every((k) => typeof k === 'string')) return null;
    return { initial: data.initial === true, chapters: data.chapters };
  } catch {
    return null;
  }
}

const readJson = (root, rel) => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
const readText = (root, rel) => (fs.existsSync(path.join(root, rel)) ? fs.readFileSync(path.join(root, rel), 'utf8') : '');

/** Отрывки глав без спойлеров — из файлов глав (в data/book.json текста нет). */
function chapterExcerpts(root, book, keys) {
  const map = new Map();
  for (const { key, chapter } of locate(book, keys)) {
    try {
      const text = excerpt(parseFrontMatter(readText(root, chapter.file)).body, EXCERPT_LENGTH);
      if (text) map.set(key, text);
    } catch {
      // без отрывка: анонс всё равно уйдёт с названием и ссылкой
    }
  }
  return map;
}

const TELEGRAM_HINTS = {
  401: 'токен не подходит (бот удалён или токен перевыпущен) — получите новый в @BotFather и обновите секрет TELEGRAM_BOT_TOKEN',
  403: 'бот не может писать в канал — он администратор канала с правом публиковать сообщения?',
  429: 'Telegram просит подождать (слишком много сообщений подряд)',
};

async function sendTelegram({ token, chat, messages, fetch, done }) {
  let sent = 0;
  for (const { text, url } of messages) {
    let response;
    let data = null;
    try {
      response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML', link_preview_options: { url, prefer_large_media: true } }),
        signal: AbortSignal.timeout(TIMEOUT),
      });
      data = await response.json().catch(() => null);
    } catch {
      return `⚠ Telegram: нет связи с api.telegram.org — отправлено ${sent} из ${messages.length}. Глава всё равно считается объявленной.`;
    }
    if (!response.ok || data?.ok !== true) {
      const code = data?.error_code ?? response.status;
      const description = String(data?.description ?? '');
      const hint = /chat not found/i.test(description)
        ? 'канал не найден — проверьте ссылку в админке (блок «Telegram») или переменную TELEGRAM_CHAT_ID'
        : TELEGRAM_HINTS[code] ?? `Telegram ответил ${code}${description ? `: ${description}` : ''}`;
      return `⚠ Telegram: ${hint}. Отправлено ${sent} из ${messages.length}.`;
    }
    sent += 1;
  }
  return `✓ Telegram: ${done ?? (sent === 1 ? 'анонс отправлен' : `отправлено анонсов: ${sent}`)} в ${chat}.`;
}

/** Проверочное сообщение (ручной запуск с галочкой «Проверочное сообщение в Telegram»). */
export function telegramTestMessage(site) {
  const url = siteUrl(site);
  return {
    url,
    text: ['<b>Проверка анонсов</b>', `${tg(site.title)}: бот подключён — о новых главах он будет сообщать здесь сам.`, '', `<a href="${tg(url)}">Сайт книги →</a>`].join('\n'),
  };
}

const INDEXNOW_HINTS = {
  400: 'неверный запрос',
  403: 'ключ не найден на сайте (файл s/<ключ>.txt ещё не выложен?) — адреса уйдут со следующим анонсом',
  422: 'адреса не относятся к сайту или ключ не совпадает',
  429: 'слишком частые запросы — поисковики найдут страницы по sitemap.xml',
};

async function sendIndexNow({ site, urls, fetch }) {
  const key = indexNowKey(site.url);
  const host = new URL(siteUrl(site)).host;
  let response;
  try {
    response = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host, key, keyLocation: `${siteUrl(site)}s/${key}.txt`, urlList: urls }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
  } catch {
    return '⚠ IndexNow: нет связи с api.indexnow.org — поисковики найдут страницы по sitemap.xml.';
  }
  if (response.status === 200 || response.status === 202) return `✓ IndexNow: Яндекс и Bing узнали о страницах (${urls.length}).`;
  return `⚠ IndexNow: ${INDEXNOW_HINTS[response.status] ?? `ответ ${response.status}`}.`;
}

/**
 * Анонсы после выкладки. env.ANNOUNCE — JSON { initial, chapters } из job «Сборка»; токен бота —
 * env.TELEGRAM_BOT_TOKEN, канал — env.TELEGRAM_CHAT_ID или content/site.json → telegram;
 * env.TELEGRAM_TEST === 'true' — проверочное сообщение, если новых глав нет (анонс главы проверит бота и так).
 * Никогда не бросает исключений; токен в журнал и итог не попадает.
 * @returns {Promise<{ telegram: string, indexNow: string }>}
 */
export async function runAnnounce({ root, env = {}, fetch = globalThis.fetch, log = console.log }) {
  const token = String(env.TELEGRAM_BOT_TOKEN ?? '').trim();
  const hide = (text) => (token ? String(text).split(token).join('***') : String(text));
  const result = { telegram: 'Telegram: нечего объявлять.', indexNow: 'IndexNow: нечего отправлять.' };
  const finish = () => {
    result.telegram = hide(result.telegram);
    result.indexNow = hide(result.indexNow);
    log(`- ${result.telegram}`);
    log(`- ${result.indexNow}`);
    return result;
  };
  const parsed = parseAnnounce(env.ANNOUNCE);
  const plan = parsed && (parsed.initial || parsed.chapters.length) ? parsed : null;
  const test = String(env.TELEGRAM_TEST ?? '').trim() === 'true';
  if (!plan && !test) return finish();
  try {
    const book = readJson(root, 'data/book.json');
    const site = readJson(root, 'data/site.json');
    if (!site?.url) {
      result.indexNow = '⚠ IndexNow: в content/site.json нет url сайта.';
      result.telegram = '⚠ Telegram: в content/site.json нет url сайта — ссылку на главу не собрать.';
      return finish();
    }
    /** Отправить в канал, если бот и канал настроены; иначе — подсказка. */
    const toChannel = async (messages, done) => {
      if (!token) return 'Telegram: не настроен (нет секрета TELEGRAM_BOT_TOKEN) — как включить анонсы: админка, блок «Telegram».';
      const channel = parseTelegramChannel(site.telegram);
      const chat = String(env.TELEGRAM_CHAT_ID ?? '').trim() || (channel ? `@${channel}` : '');
      if (!chat) return '⚠ Telegram: бот есть, а канал не задан — укажите его в админке (блок «Telegram») или в переменной TELEGRAM_CHAT_ID.';
      return messages.length ? sendTelegram({ token, chat, messages, fetch, done }) : 'Telegram: глав для анонса нет в data/book.json.';
    };
    // Telegram: анонс новых глав; проверочное сообщение — когда объявлять нечего (и в первый запуск)
    if (plan && !plan.initial) {
      result.telegram = await toChannel(telegramMessages({ site, book, chapters: plan.chapters, excerpts: chapterExcerpts(root, book, plan.chapters) }));
    } else if (test) {
      result.telegram = await toChannel([telegramTestMessage(site)], 'проверочное сообщение отправлено');
    } else {
      result.telegram = 'Telegram: первый запуск — вышедшие главы запомнены, анонсы пойдут со следующей новой главы.';
    }
    if (!plan) return finish();
    // IndexNow
    const urls = indexNowUrls({ site, book, chapters: plan.chapters, initial: plan.initial, sitemap: readText(root, 'sitemap.xml') });
    if (urls.length) result.indexNow = await sendIndexNow({ site, urls, fetch });
  } catch (error) {
    const reason = `анонс прервался: ${error.message}`;
    if (!result.telegram.startsWith('✓')) result.telegram = `⚠ Telegram: ${reason}`;
    result.indexNow = `⚠ IndexNow: ${reason}`;
  }
  return finish();
}
