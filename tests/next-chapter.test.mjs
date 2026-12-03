import test from 'node:test';
import assert from 'node:assert/strict';
import { nextChapterNote } from '../src/ui/next-chapter.js';

const BOOK = { volumes: [], next: { volume: 1, id: '74', label: 'Глава 74', at: '2026-12-11T13:00:00.000Z' } };

test('«Следующая глава»: когда — по часам читателя, в <time>, без названия главы', () => {
  const note = String(nextChapterNote(BOOK, { now: Date.UTC(2026, 11, 9, 13), timeZone: 'Asia/Yekaterinburg' }));
  assert.match(note, /Следующая глава — <time datetime="2026-12-11T13:00:00.000Z">пятница, 11 декабря, 18:00<\/time> \(через 2 дня\)/);
  assert.ok(!note.includes('Глава 74'), 'номер не нужен, название тем более');
});

test('срок наступил, а сайт ещё не обновился — «выходит прямо сейчас»', () => {
  const note = String(nextChapterNote(BOOK, { now: Date.UTC(2026, 11, 11, 13, 5) }));
  assert.match(note, /Глава 74 выходит прямо сейчас — обновите страницу через несколько минут\./);
});

test('нет запланированной главы или она из другого тома — пусто', () => {
  assert.equal(String(nextChapterNote({ volumes: [] })), '');
  assert.equal(String(nextChapterNote(null)), '');
  assert.equal(String(nextChapterNote(BOOK, { volume: 2, now: Date.UTC(2026, 11, 9) })), '');
  assert.notEqual(String(nextChapterNote(BOOK, { volume: 1, now: Date.UTC(2026, 11, 9) })), '');
});
