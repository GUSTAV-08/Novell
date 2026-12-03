/**
 * Защита от спойлеров по прогрессу чтения (tests/spoilers.test.mjs).
 *
 * Ссылка на главу пишется так:
 *   45 или «45»   — глава 45 первого тома;
 *   «2/15»        — том 2, глава 15;
 *   «future»      — события будущих глав (не открывается само, пока автор не укажет главу).
 *
 * Спойлер открывается, когда читатель дочитал эту главу или уже открыл любую из следующих.
 */
export const FUTURE = 'future';

/** @returns {{ volume: number, chapter: string } | { future: true } | null} */
export function parseChapterRef(value) {
  if (value === undefined || value === null) return null;
  const text = String(value).trim().toLowerCase();
  if (!text) return null;
  if (text === FUTURE || text === 'later') return { future: true };
  const match = /^(?:(\d+)\/)?(\d+)([a-z]?)$/.exec(text);
  if (!match) return null;
  return { volume: match[1] ? Number(match[1]) : 1, chapter: `${Number(match[2])}${match[3]}` };
}

/** Каноническая запись: «1/69», «2/15», «future»; непонятное — null. */
export function normalizeRef(value) {
  const ref = parseChapterRef(value);
  if (!ref) return null;
  return ref.future ? FUTURE : `${ref.volume}/${ref.chapter}`;
}

const flatten = (book) => (book?.volumes ?? []).flatMap((volume) => volume.chapters.map((chapter) => ({ volume, chapter })));

/** Индекс последней пройденной главы (по порядку всей книги): дочитанная или предшествующая открытой. -1 — ещё ничего. */
export function readingFrontier(book, progress) {
  let frontier = -1;
  flatten(book).forEach(({ volume, chapter }, index) => {
    const entry = progress?.chapters?.[`${volume.number}/${chapter.id}`];
    if (entry) frontier = Math.max(frontier, entry.done ? index : index - 1);
  });
  return frontier;
}

const GENITIVE = { Глава: 'Главы', Пролог: 'Пролога', Эпилог: 'Эпилога', Интерлюдия: 'Интерлюдии' };

function genitiveLabel(label) {
  const [word, ...rest] = String(label).split(' ');
  return [GENITIVE[word] ?? word, ...rest].join(' ');
}

/** Подпись плашки: «Скрыто до Главы 45», «Скрыто до Главы 1 (Том II)», «Скрыто до Тома 3». */
function lockLabel(ref, book) {
  if (ref.future) return 'Скрыто: события будущих глав';
  const volume = book?.volumes?.find((v) => v.number === ref.volume);
  if (!volume) return `Скрыто до Тома ${ref.volume}`;
  const chapter = volume.chapters.find((c) => c.id === ref.chapter);
  const name = chapter?.label ? genitiveLabel(chapter.label) : `Главы ${ref.chapter}`;
  const several = (book.volumes?.length ?? 0) > 1 || ref.volume !== 1;
  return `Скрыто до ${name}${several && ref.volume !== 1 ? ` (${volume.title})` : ''}`;
}

/**
 * Подпись плашки без учёта прогресса — для страниц, которые видят все (статические страницы s/**):
 * «Скрыто до Главы 69», «Скрыто: события будущих глав»; непонятная ссылка — просто «Скрыто».
 */
export function spoilerLabel(value, book) {
  const ref = parseChapterRef(value);
  return ref ? lockLabel(ref, book) : 'Скрыто';
}

/**
 * Закрыт ли спойлер для этого читателя.
 * @param {unknown} value — ссылка на главу (45, «2/15», «future»)
 * @param {object} book — data/book.json
 * @param {object} progress — прогресс из хранилища читалки ({ chapters: { "1/12": { done, ratio } } })
 * @param {{ enabled?: boolean }} [options] — enabled: false — защита выключена в настройках
 */
export function gateState(value, book, progress, { enabled = true } = {}) {
  const ref = parseChapterRef(value);
  if (!enabled || !ref) return { locked: false };
  if (ref.future) return { locked: true, label: lockLabel(ref, book) };
  const index = flatten(book).findIndex(({ volume, chapter }) => volume.number === ref.volume && chapter.id === ref.chapter);
  const locked = index === -1 || readingFrontier(book, progress) < index;
  return locked ? { locked, label: lockLabel(ref, book) } : { locked: false };
}
