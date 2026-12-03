/**
 * Анонимная статистика (GoatCounter): переходы по страницам и скачивания книги.
 * Без cookie и чужих скриптов — один запрос на https://<код>.goatcounter.com/count (см. src/lib/analytics.js).
 * Не считается: админка, запуск не на адресе сайта (локальный предпросмотр), выключатель в настройках,
 * браузер под управлением программы (автопроверки сайта).
 */
import { countUrl, shouldCount, siteHostOf } from '../lib/analytics.js';
import { getJSON } from './data.js';
import { store } from './store.js';

let config = null;
let referrer = document.referrer; // источник отправляется один раз — с первым учтённым переходом
let lastPath = null;

function settings() {
  config ??= getJSON('site')
    .then((site) => ({ code: site?.analytics?.goatcounter ?? '', siteHost: siteHostOf(site?.url) }))
    .catch(() => ({ code: '', siteHost: '' }));
  return config;
}

/** Код GoatCounter, если этот переход нужно учесть, иначе null. */
async function counting(route) {
  const { code, siteHost } = await settings();
  const ok = shouldCount({
    code, enabled: store().get('analytics'), host: location.host, siteHost, route, bot: navigator.webdriver === true,
  });
  return ok ? code : null;
}

/** Откуда пришёл читатель: только с другого сайта (свои перезагрузки — не источник). */
function takeReferrer() {
  const value = referrer;
  referrer = '';
  try {
    return value && new URL(value).host !== location.host ? value : '';
  } catch {
    return '';
  }
}

function send(url) {
  if (!url) return;
  try {
    if (navigator.sendBeacon?.(url)) return;
  } catch { /* например, запрет политикой безопасности — отправим картинкой */ }
  new Image().src = url;
}

/** Переход на страницу — после отрисовки, когда у неё уже правильный заголовок. */
export async function trackPage({ name, path }) {
  if (path === lastPath) return; // та же страница: сменилось только место в главе или окно поверх
  lastPath = path;
  const title = document.title;
  const code = await counting(name);
  if (code) send(countUrl({ code, path, title, referrer: takeReferrer() }));
}

/** Событие, например «download-epub-vol-1» (без «/» в начале — так GoatCounter отличает события). */
export async function trackEvent(name, title = '') {
  const code = await counting('');
  if (code) send(countUrl({ code, path: name, title, event: true }));
}
