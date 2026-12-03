/**
 * Анонимная статистика посещений через GoatCounter — без cookie и чужих скриптов.
 * Сайт сам отправляет запрос на «пиксель» https://<код>.goatcounter.com/count:
 *   p — путь страницы или имя события, t — заголовок, r — откуда пришёл читатель,
 *   e=true — это событие (например, скачивание книги), rnd — «против кэша» (GoatCounter его не читает).
 * Параметры /count, по документации GoatCounter, стабильны.
 * Здесь — чистые функции (адрес запроса и правила, когда считать); отправка — в src/core/analytics.js.
 */

// Код сайта в GoatCounter — его поддомен: латиница в нижнем регистре, цифры и дефис (не по краям)
const CODE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export const isGoatCounterCode = (code) => typeof code === 'string' && CODE.test(code);

/**
 * @param {{ code: string, path: string, title?: string, referrer?: string, event?: boolean, rnd?: string }} hit
 * @returns {string | null} адрес запроса или null, если код или путь не годятся
 */
export function countUrl({ code, path, title = '', referrer = '', event = false, rnd = Math.random().toString(36).slice(2, 9) }) {
  if (!isGoatCounterCode(code) || !path) return null;
  const params = new URLSearchParams({ p: path });
  if (title) params.set('t', title);
  if (referrer) params.set('r', referrer);
  if (event) params.set('e', 'true');
  params.set('rnd', rnd);
  return `https://${code}.goatcounter.com/count?${params}`;
}

/**
 * Считать ли переход: только на адресе сайта (не в локальном предпросмотре), с кодом,
 * со включённой статистикой, не в админке и не в браузере под управлением программы
 * (автопроверки сайта и Lighthouse не должны попадать в статистику).
 */
export function shouldCount({ code, enabled, host, siteHost, route = '', bot = false }) {
  return isGoatCounterCode(code) && enabled !== false && Boolean(siteHost) && host === siteHost
    && !String(route).startsWith('admin') && !bot;
}

/** «https://gustav-08.github.io/Novell/» → «gustav-08.github.io» (с портом, если он есть). */
export function siteHostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

/**
 * Код из того, что вставил автор: «freydr», «freydr.goatcounter.com» или адрес панели.
 * @returns {string | null} код; '' — поле пустое (статистика выключена); null — не похоже на код
 */
export function parseGoatCounterCode(input) {
  const text = String(input ?? '').trim().toLowerCase();
  if (!text) return '';
  const host = /^(?:https?:\/\/)?([^/?#]+)\/?.*$/.exec(text)?.[1] ?? '';
  const code = host.endsWith('.goatcounter.com') ? host.slice(0, -'.goatcounter.com'.length) : host;
  return isGoatCounterCode(code) ? code : null;
}

/** Панель статистики автора. */
export const dashboardUrl = (code) => (isGoatCounterCode(code) ? `https://${code}.goatcounter.com/` : null);
