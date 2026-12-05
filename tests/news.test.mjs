import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parsePublishDate, isRecent, trackNewChapters, isNewChapter, hasPublishTime, isScheduled, formatPublishDate, describeNext,
} from '../src/lib/news.js';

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

test('время публикации: смещение и Z', () => {
  assert.equal(parsePublishDate('2026-12-11T18:00+05:00').toISOString(), '2026-12-11T13:00:00.000Z');
  assert.equal(parsePublishDate('2026-12-11T18:00-03:30').toISOString(), '2026-12-11T21:30:00.000Z');
  assert.equal(parsePublishDate('2026-12-11T18:00Z').toISOString(), '2026-12-11T18:00:00.000Z');
  assert.equal(parsePublishDate('2026-12-11T18:00+5'), null);
  assert.equal(parsePublishDate('2026-12-11T25:00'), null, 'часов в сутках 24');
});

test('есть ли у даты публикации время', () => {
  assert.equal(hasPublishTime('2026-12-11T18:00+05:00'), true);
  assert.equal(hasPublishTime('2026-12-11 18:00'), true);
  assert.equal(hasPublishTime('2026-12-11'), false);
  assert.equal(hasPublishTime('мусор'), false);
  assert.equal(hasPublishTime(undefined), false);
});

test('расписание: только со временем, в будущем и не черновик', () => {
  const now = Date.UTC(2026, 11, 10, 12);
  assert.equal(isScheduled({ publishedAt: '2026-12-11T18:00+05:00' }, now), true);
  assert.equal(isScheduled({ publishedAt: '2026-12-11T18:00+05:00', draft: true }, now), false);
  assert.equal(isScheduled({ publishedAt: '2026-12-11' }, now), false, 'дата без времени — подпись, не расписание');
  assert.equal(isScheduled({ publishedAt: '2026-12-10T11:59Z' }, now), false);
  assert.equal(isScheduled({ publishedAt: '2026-12-10T12:00Z' }, now), false, 'ровно в срок — уже вышла');
  assert.equal(isScheduled({}, now), false);
});

test('автор восточнее UTC публикует «сразу» после местной полуночи — глава видна', () => {
  // 02:00 по UTC+5 — это 21:00 прошлых суток по UTC; админка пишет местную дату без времени
  const now = Date.UTC(2026, 11, 10, 21);
  assert.equal(isScheduled({ publishedAt: '2026-12-11' }, now), false);
});

test('подпись даты: без времени — календарный день, со временем — по часовому поясу читателя', () => {
  const now = Date.UTC(2026, 11, 20);
  assert.equal(formatPublishDate('2026-12-03', now), '3 декабря');
  assert.equal(formatPublishDate('2026-12-10T22:30Z', now, { timeZone: 'Asia/Yekaterinburg' }), '11 декабря');
  assert.equal(formatPublishDate('2026-12-10T22:30Z', now, { timeZone: 'UTC' }), '10 декабря');
  assert.equal(formatPublishDate('2025-12-03', now), '3 декабря 2025 г.');
});

test('следующая глава: когда и через сколько', () => {
  const now = Date.UTC(2026, 11, 9, 13);
  const next = { volume: 1, id: '74', label: 'Глава 74', at: '2026-12-11T13:00:00.000Z' };
  assert.deepEqual(describeNext(next, now, { timeZone: 'Asia/Yekaterinburg' }), { when: 'пятница, 11 декабря, 18:00', relative: 'через 2 дня', due: false });
  assert.equal(describeNext(next, Date.UTC(2026, 11, 11, 10), { timeZone: 'UTC' }).relative, 'через 3 часа');
  assert.equal(describeNext(next, Date.UTC(2026, 11, 11, 12, 40), { timeZone: 'UTC' }).relative, 'через 20 минут');
  assert.equal(describeNext(next, Date.UTC(2026, 11, 11, 12, 59, 30), { timeZone: 'UTC' }).relative, 'через минуту');
  assert.equal(describeNext(next, Date.UTC(2026, 11, 11, 13, 5)).due, true);
  assert.equal(describeNext(null, now), null);
});

test('следующая глава в другом году — с годом, в том же — без', () => {
  const next = { at: '2027-01-01T13:00:00Z' };
  const late = describeNext(next, Date.parse('2026-12-30T10:00:00Z'), { timeZone: 'Asia/Yekaterinburg' });
  assert.match(late.when, /2027/);
  assert.match(late.when, /^пятница, 1 января 2027/);
  assert.match(late.when, /18:00$/);
  const same = describeNext(next, Date.parse('2027-01-01T05:00:00Z'), { timeZone: 'Asia/Yekaterinburg' });
  assert.doesNotMatch(same.when, /2027/);
});
