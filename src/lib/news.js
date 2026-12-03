/**
 * Новинки: даты публикации глав и отметка «Новая» (tests/news.test.mjs).
 *
 * «Новая» — глава, которую читатель ещё не открывал и которая
 *   • вышла за последние RECENT_DAYS дней (по дате publishedAt), или
 *   • появилась на сайте после его прошлого визита (не дольше UNSEEN_DAYS дней).
 */
export const RECENT_DAYS = 7;
export const UNSEEN_DAYS = 30;
const DAY = 86400000;

/** «2026-12-03» или «2026-12-03T18:30» (время по UTC) → Date; иначе null. */
export function parsePublishDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const [, y, m, d, hh = '00', mm = '00'] = match;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm)));
  // 2026-13-40 «переполнится» в другую дату — такую не принимаем
  if (date.getUTCFullYear() !== Number(y) || date.getUTCMonth() !== Number(m) - 1 || date.getUTCDate() !== Number(d)) return null;
  return date;
}

/** Вышла за последние days календарных дней (сегодня и неделю назад — ещё «свежая»). */
export function isRecent(publishedAt, now = Date.now(), days = RECENT_DAYS) {
  const date = parsePublishDate(publishedAt);
  if (!date) return false;
  const today = Math.floor(now / DAY) * DAY;
  return today - date.getTime() <= days * DAY;
}

/**
 * Какие главы читатель видит впервые. При первом визите все главы считаются знакомыми;
 * глава, появившаяся позже, отмечается и остаётся новой до открытия (но не дольше UNSEEN_DAYS).
 * @param {{ known?: string[], firstSeen?: Record<string, number> } | null} state — из хранилища
 * @param {string[]} keys — главы сейчас («1/12»)
 * @returns {{ state: { known: string[], firstSeen: Record<string, number> }, unseen: Set<string> }}
 */
export function trackNewChapters(state, keys, now = Date.now()) {
  const firstVisit = !Array.isArray(state?.known);
  const known = new Set(state?.known ?? []);
  const firstSeen = { ...(state?.firstSeen ?? {}) };
  const present = new Set(keys);
  for (const key of keys) {
    if (!firstVisit && !known.has(key) && firstSeen[key] === undefined) firstSeen[key] = now;
  }
  for (const [key, at] of Object.entries(firstSeen)) {
    if (!present.has(key) || now - at > UNSEEN_DAYS * DAY) delete firstSeen[key];
  }
  return { state: { known: [...keys], firstSeen }, unseen: new Set(Object.keys(firstSeen)) };
}

export function isNewChapter({ key, publishedAt, opened, unseen, now = Date.now() }) {
  if (opened) return false;
  return isRecent(publishedAt, now) || Boolean(unseen?.has(key));
}

/** «3 декабря» / «3 декабря 2025» — дата для подписи у главы. */
export function formatPublishDate(value, now = Date.now()) {
  const date = parsePublishDate(value);
  if (!date) return '';
  const sameYear = date.getUTCFullYear() === new Date(now).getUTCFullYear();
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'UTC' });
}
