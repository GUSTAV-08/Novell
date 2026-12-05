/**
 * Чистая логика читалки (покрыта тестами в tests/reader.test.mjs).
 */
import { formatChapterHeading } from './book.js';

export const chapterKey = (volume, chapter) => `${volume}/${chapter}`;

/**
 * Глава, её место в книге и соседи — в том числе через границу томов.
 * @returns {{ volume, chapter, index: number, total: number, prev: {volume, chapter} | null, next: {volume, chapter} | null } | null}
 */
export function locateChapter(book, volumeNumber, chapterId) {
  const flat = book.volumes.flatMap((volume) => volume.chapters.map((chapter) => ({ volume, chapter })));
  const index = flat.findIndex(({ volume, chapter }) => volume.number === Number(volumeNumber) && chapter.id === String(chapterId));
  if (index === -1) return null;
  return {
    ...flat[index],
    index,
    total: flat.length,
    prev: flat[index - 1] ?? null,
    next: flat[index + 1] ?? null,
  };
}

/** Подпись соседней главы для «Предыдущая / Следующая»: глава из другого тома — с названием тома. */
export function neighbourTitle(at, target) {
  const heading = formatChapterHeading(target.chapter);
  return target.volume.number === at.volume.number ? heading : `${target.volume.title} · ${heading}`;
}

/** Состояние главы по сохранённому прогрессу: новая, начата (с процентом) или прочитана. */
export function readingState(entry) {
  if (entry?.done) return { state: 'done', percent: 100 };
  const percent = Math.round((entry?.ratio ?? 0) * 100);
  if (!entry || (entry.ratio ?? 0) < 0.02) return { state: 'new', percent: 0 };
  return { state: 'progress', percent };
}

const SWIPE_MIN_DISTANCE = 80;
const SWIPE_MAX_TIME = 700;
const EDGE_ZONE = 24;

/**
 * Горизонтальный свайп по тексту: влево — следующая глава, вправо — предыдущая.
 * Жесты от самого края экрана не трогаем — ими браузер и система делают «назад».
 */
export function swipeAction({ dx, dy, dt, startX, viewportWidth }) {
  if (startX < EDGE_ZONE || startX > viewportWidth - EDGE_ZONE) return null;
  if (dt > SWIPE_MAX_TIME || Math.abs(dx) < SWIPE_MIN_DISTANCE) return null;
  if (Math.abs(dy) > Math.abs(dx) * 0.5) return null;
  return dx < 0 ? 'next' : 'prev';
}

/** Индекс последнего абзаца, начало которого не ниже позиции y (двоичный поиск). */
export function paragraphAt(offsets, y) {
  let low = 0;
  let high = offsets.length - 1;
  let found = 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (offsets[mid] <= y) {
      found = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return found;
}

/** Буквица уместна, только если абзац начинается с буквы (не с тире, кавычки или разметки). */
export function startsWithLetter(text) {
  return /^\p{L}/u.test(String(text));
}

/**
 * Куда ведёт «Продолжить чтение»: в начатую главу (с процентом) или,
 * если последняя открытая глава дочитана, — в следующую (fresh: true).
 */
export function continueTarget(book, progress) {
  const last = progress?.last;
  const at = last ? locateChapter(book, last.volume, last.chapter) : null;
  if (!at) return null;
  const entry = progress.chapters?.[chapterKey(at.volume.number, at.chapter.id)];
  if (entry?.done && at.next) return { volume: at.next.volume, chapter: at.next.chapter, percent: 0, fresh: true };
  return { volume: at.volume, chapter: at.chapter, percent: readingState(entry).percent, fresh: false };
}
