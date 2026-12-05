import test from 'node:test';
import assert from 'node:assert/strict';
import { locateChapter, readingState, swipeAction, paragraphAt, chapterKey, startsWithLetter, neighbourTitle } from '../src/lib/reader.js';

const BOOK = {
  volumes: [
    { number: 1, title: 'Том I', chapters: [{ id: '0' }, { id: '1' }, { id: '2' }] },
    { number: 2, title: 'Том II', chapters: [{ id: '3' }, { id: '4' }] },
  ],
};

/* ---------- locateChapter ---------- */

test('позиция главы и соседи внутри тома', () => {
  const at = locateChapter(BOOK, 1, '1');
  assert.equal(at.chapter.id, '1');
  assert.equal(at.volume.number, 1);
  assert.equal(at.index, 1);
  assert.equal(at.total, 5);
  assert.deepEqual([at.prev.volume.number, at.prev.chapter.id], [1, '0']);
  assert.deepEqual([at.next.volume.number, at.next.chapter.id], [1, '2']);
});

test('соседи на стыке томов', () => {
  const last = locateChapter(BOOK, 1, '2');
  assert.deepEqual([last.next.volume.number, last.next.chapter.id], [2, '3']);
  const first = locateChapter(BOOK, 2, '3');
  assert.deepEqual([first.prev.volume.number, first.prev.chapter.id], [1, '2']);
});

test('первая и последняя главы книги', () => {
  assert.equal(locateChapter(BOOK, 1, '0').prev, null);
  assert.equal(locateChapter(BOOK, 2, '4').next, null);
});

test('неизвестная глава или том — null', () => {
  assert.equal(locateChapter(BOOK, 1, '99'), null);
  assert.equal(locateChapter(BOOK, 7, '1'), null);
  assert.equal(locateChapter(BOOK, 'abc', '1'), null);
});

test('ключ главы для прогресса', () => {
  assert.equal(chapterKey(1, '12'), '1/12');
});

/* ---------- readingState ---------- */

test('состояние прочтения', () => {
  assert.deepEqual(readingState(undefined), { state: 'new', percent: 0 });
  assert.deepEqual(readingState({ ratio: 0.01 }), { state: 'new', percent: 0 });
  assert.deepEqual(readingState({ ratio: 0.344 }), { state: 'progress', percent: 34 });
  assert.deepEqual(readingState({ ratio: 0.5, done: true }), { state: 'done', percent: 100 });
});

/* ---------- swipeAction ---------- */

const SWIPE = { dy: 8, dt: 260, startX: 200, viewportWidth: 390 };

test('свайп влево — следующая глава, вправо — предыдущая', () => {
  assert.equal(swipeAction({ ...SWIPE, dx: -120 }), 'next');
  assert.equal(swipeAction({ ...SWIPE, dx: 120 }), 'prev');
});

test('короткий, медленный или вертикальный жест — не свайп', () => {
  assert.equal(swipeAction({ ...SWIPE, dx: -50 }), null);
  assert.equal(swipeAction({ ...SWIPE, dx: -120, dt: 900 }), null);
  assert.equal(swipeAction({ ...SWIPE, dx: -120, dy: 90 }), null);
});

test('жест от края экрана оставляем системе («назад» в браузере)', () => {
  assert.equal(swipeAction({ ...SWIPE, dx: 120, startX: 10 }), null);
  assert.equal(swipeAction({ ...SWIPE, dx: -120, startX: 385 }), null);
});

/* ---------- paragraphAt ---------- */

test('абзац по позиции прокрутки', () => {
  const offsets = [100, 180, 300, 420];
  assert.equal(paragraphAt(offsets, 0), 0);
  assert.equal(paragraphAt(offsets, 100), 0);
  assert.equal(paragraphAt(offsets, 299), 1);
  assert.equal(paragraphAt(offsets, 300), 2);
  assert.equal(paragraphAt(offsets, 10000), 3);
  assert.equal(paragraphAt([], 50), 0);
});

/* ---------- startsWithLetter ---------- */

test('буквица только если абзац начинается с буквы', () => {
  assert.equal(startsWithLetter('Тишину больничной палаты'), true);
  assert.equal(startsWithLetter('- Крепкий.'), false);
  assert.equal(startsWithLetter('"...Я младенец."'), false);
  assert.equal(startsWithLetter('*Мысли*'), false);
});

/* ---------- continueTarget ---------- */

test('продолжить: начатая глава с процентом', async () => {
  const { continueTarget } = await import('../src/lib/reader.js');
  const target = continueTarget(BOOK, { last: { volume: 1, chapter: '1' }, chapters: { '1/1': { ratio: 0.4 } } });
  assert.deepEqual([target.volume.number, target.chapter.id, target.percent, target.fresh], [1, '1', 40, false]);
});

test('продолжить: после прочитанной главы — следующая, даже в другом томе', async () => {
  const { continueTarget } = await import('../src/lib/reader.js');
  const target = continueTarget(BOOK, { last: { volume: 1, chapter: '2' }, chapters: { '1/2': { ratio: 1, done: true } } });
  assert.deepEqual([target.volume.number, target.chapter.id, target.percent, target.fresh], [2, '3', 0, true]);
});

test('продолжить: прочитана последняя глава книги — остаёмся на ней', async () => {
  const { continueTarget } = await import('../src/lib/reader.js');
  const target = continueTarget(BOOK, { last: { volume: 2, chapter: '4' }, chapters: { '2/4': { done: true } } });
  assert.deepEqual([target.chapter.id, target.percent, target.fresh], ['4', 100, false]);
});

test('продолжить: нечего продолжать', async () => {
  const { continueTarget } = await import('../src/lib/reader.js');
  assert.equal(continueTarget(BOOK, { last: null, chapters: {} }), null);
  assert.equal(continueTarget(BOOK, { last: { volume: 1, chapter: '99' }, chapters: {} }), null);
});

/* ---------- neighbourTitle ---------- */

test('соседняя глава из другого тома подписана томом, из того же — нет', () => {
  const book = { volumes: [
    { number: 1, title: 'Том I', chapters: [{ id: '73', label: 'Глава 73', title: 'Конец пути' }] },
    { number: 2, title: 'Том II', chapters: [{ id: '1', label: 'Глава 1', title: 'Новый лёд' }, { id: '2', label: 'Глава 2', title: 'След' }] },
  ] };
  const first = locateChapter(book, 2, '1');
  assert.equal(neighbourTitle(first, first.prev), 'Том I · Глава 73. Конец пути');
  assert.equal(neighbourTitle(first, first.next), 'Глава 2. След');
  const last = locateChapter(book, 1, '73');
  assert.equal(neighbourTitle(last, last.next), 'Том II · Глава 1. Новый лёд');
});
