import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePublishDate, isRecent, trackNewChapters, isNewChapter } from '../src/lib/news.js';

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 10, 12);

test('дата публикации: день или день со временем; мусор — null', () => {
  assert.equal(parsePublishDate('2026-12-03').toISOString(), '2026-12-03T00:00:00.000Z');
  assert.equal(parsePublishDate('2026-12-03T18:30').toISOString(), '2026-12-03T18:30:00.000Z');
  assert.equal(parsePublishDate('03.12.2026'), null);
  assert.equal(parsePublishDate('2026-13-40'), null);
  assert.equal(parsePublishDate(undefined), null);
});

test('свежая глава — вышла не раньше чем 7 дней назад', () => {
  assert.equal(isRecent('2026-12-05', NOW), true);
  assert.equal(isRecent('2026-12-03', NOW), true);
  assert.equal(isRecent('2026-12-02', NOW), false);
  assert.equal(isRecent(undefined, NOW), false);
});

test('первый визит: все главы уже знакомы; появившиеся позже — новые', () => {
  const first = trackNewChapters(null, ['1/1', '1/2'], NOW);
  assert.deepEqual([...first.unseen], []);
  const second = trackNewChapters(first.state, ['1/1', '1/2', '1/3'], NOW + DAY);
  assert.deepEqual([...second.unseen], ['1/3']);
  const third = trackNewChapters(second.state, ['1/1', '1/2', '1/3'], NOW + 2 * DAY);
  assert.deepEqual([...third.unseen], ['1/3'], 'остаётся новой до открытия');
  const later = trackNewChapters(third.state, ['1/1', '1/2', '1/3'], NOW + 40 * DAY);
  assert.deepEqual([...later.unseen], [], 'через 30 дней отметка снимается');
});

test('бейдж «Новая»: свежая или незнакомая — и ещё не открытая', () => {
  const unseen = new Set(['1/3']);
  assert.equal(isNewChapter({ key: '1/2', publishedAt: '2026-12-08', opened: false, unseen, now: NOW }), true);
  assert.equal(isNewChapter({ key: '1/2', publishedAt: '2026-12-08', opened: true, unseen, now: NOW }), false);
  assert.equal(isNewChapter({ key: '1/3', opened: false, unseen, now: NOW }), true);
  assert.equal(isNewChapter({ key: '1/1', publishedAt: '2026-11-01', opened: false, unseen, now: NOW }), false);
});
