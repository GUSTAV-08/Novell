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

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(Z|[+-]\d{2}:\d{2})?)?$/;

/**
 * «2026-12-03», «2026-12-03T18:30» (время по UTC) или «2026-12-11T18:00+05:00» (время автора
 * с часовым поясом; «Z» — UTC) → Date; иначе null.
 */
export function parsePublishDate(value) {
  const match = DATE_RE.exec(String(value ?? '').trim());
  if (!match) return null;
  const [, y, m, d, hh = '00', mm = '00', zone = 'Z'] = match;
  if (Number(hh) > 23 || Number(mm) > 59) return null;
  const day = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  // 2026-13-40 «переполнится» в другую дату — такую не принимаем
  if (day.getUTCFullYear() !== Number(y) || day.getUTCMonth() !== Number(m) - 1 || day.getUTCDate() !== Number(d)) return null;
  const offset = zone === 'Z' ? 0 : (zone[0] === '-' ? -1 : 1) * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(4, 6)));
  return new Date(day.getTime() + (Number(hh) * 60 + Number(mm) - offset) * 60000);
}

/** Указано ли время выхода (а не только день): только такие даты могут быть расписанием. */
export function hasPublishTime(value) {
  return parsePublishDate(value) !== null && DATE_RE.exec(String(value).trim())[4] !== undefined;
}

/**
 * Глава запланирована: не черновик, у даты есть время, и оно ещё не наступило.
 * Дата без времени — только подпись: иначе автор восточнее UTC, опубликовав главу «сразу»
 * после местной полуночи, получил бы её скрытой до полуночи по UTC.
 */
export function isScheduled({ publishedAt, draft } = {}, now = Date.now()) {
  return draft !== true && hasPublishTime(publishedAt) && parsePublishDate(publishedAt).getTime() > now;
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

/**
 * «3 декабря» / «3 декабря 2025 г.» — дата для подписи у главы. Дата без времени — календарный
 * день как есть; со временем — день по часовому поясу читателя (timeZone; по умолчанию — устройства).
 */
export function formatPublishDate(value, now = Date.now(), { timeZone } = {}) {
  const date = parsePublishDate(value);
  if (!date) return '';
  const zone = hasPublishTime(value) ? timeZone : 'UTC';
  const year = (time) => new Intl.DateTimeFormat('ru-RU', { year: 'numeric', timeZone: zone }).format(time);
  const sameYear = year(date) === year(now);
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }), timeZone: zone });
}

/** Русское число: plural(3, ['глава', 'главы', 'глав']) → «главы». */
export function plural(n, [one, few, many]) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

function inTime(minutes) {
  if (minutes < 60) return minutes === 1 ? 'через минуту' : `через ${minutes} ${plural(minutes, ['минуту', 'минуты', 'минут'])}`;
  if (minutes < 23.5 * 60) {
    const hours = Math.round(minutes / 60);
    return hours === 1 ? 'через час' : `через ${hours} ${plural(hours, ['час', 'часа', 'часов'])}`;
  }
  const days = Math.max(1, Math.round(minutes / 1440));
  return days === 1 ? 'через день' : `через ${days} ${plural(days, ['день', 'дня', 'дней'])}`;
}

/**
 * Строка о следующей главе: book.next ({ at: ISO }) → { when: «пятница, 11 декабря, 18:00»,
 * relative: «через 2 дня», due: время уже прошло (сайт ещё не пересобран) }. Нет главы — null.
 */
export function describeNext(next, now = Date.now(), { timeZone } = {}) {
  const at = Date.parse(next?.at ?? '');
  if (!Number.isFinite(at)) return null;
  // Год — только если глава выйдет в другом году (по часам читателя): «пятница, 1 января 2027 г., 18:00»
  const year = (time) => new Intl.DateTimeFormat('ru-RU', { year: 'numeric', timeZone }).format(time);
  const withYear = year(at) === year(now) ? {} : { year: 'numeric' };
  const day = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', ...withYear, timeZone }).format(at);
  const time = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone }).format(at);
  const due = at <= now;
  return { when: `${day}, ${time}`, relative: due ? '' : inTime(Math.ceil((at - now) / 60000)), due };
}
