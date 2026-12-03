import test from 'node:test';
import assert from 'node:assert/strict';
import { parseChapterRef, readingFrontier, gateState, normalizeRef, spoilerLabel } from '../src/lib/spoilers.js';
import { renderInline } from '../src/lib/markdown.js';
import { excerpt } from '../src/lib/content.js';

const BOOK = {
  volumes: [
    { number: 1, title: 'Том I', chapters: [{ id: '0', label: 'Пролог' }, { id: '1', label: 'Глава 1' }, { id: '2', label: 'Глава 2' }, { id: '45', label: 'Глава 45' }, { id: '46', label: 'Глава 46' }] },
    { number: 2, title: 'Том II', chapters: [{ id: '1', label: 'Глава 1' }] },
  ],
};

test('ссылка на главу: номер, «том/глава», будущее; мусор — null', () => {
  assert.deepEqual(parseChapterRef(45), { volume: 1, chapter: '45' });
  assert.deepEqual(parseChapterRef('045'), { volume: 1, chapter: '45' });
  assert.deepEqual(parseChapterRef('2/15'), { volume: 2, chapter: '15' });
  assert.deepEqual(parseChapterRef('1/12a'), { volume: 1, chapter: '12a' });
  assert.deepEqual(parseChapterRef('future'), { future: true });
  assert.equal(parseChapterRef('глава 5'), null);
  assert.equal(parseChapterRef(''), null);
  assert.equal(normalizeRef(' 2/015 '), '2/15');
  assert.equal(normalizeRef(69), '1/69');
});

test('докуда дочитано: дочитанная глава или любая открытая после неё', () => {
  assert.equal(readingFrontier(BOOK, {}), -1);
  assert.equal(readingFrontier(BOOK, { chapters: { '1/45': { done: false, ratio: 0.4 } } }), 2, 'открыта 45-я — пройдена 2-я');
  assert.equal(readingFrontier(BOOK, { chapters: { '1/45': { done: true } } }), 3);
  assert.equal(readingFrontier(BOOK, { chapters: { '2/1': { ratio: 0.1 } } }), 4, 'начат том II — первый том пройден');
});

test('спойлер закрыт, пока глава не дочитана; открыт после', () => {
  const none = {};
  assert.deepEqual(gateState(45, BOOK, none), { locked: true, label: 'Скрыто до Главы 45' });
  assert.equal(gateState(45, BOOK, { chapters: { '1/45': { ratio: 0.5 } } }).locked, true, 'глава начата, но не дочитана');
  assert.equal(gateState(45, BOOK, { chapters: { '1/45': { done: true } } }).locked, false);
  assert.equal(gateState(45, BOOK, { chapters: { '1/46': { ratio: 0.1 } } }).locked, false, 'уже читает следующую');
  assert.deepEqual(gateState('0', BOOK, none), { locked: true, label: 'Скрыто до Пролога' });
  assert.deepEqual(gateState('2/1', BOOK, none), { locked: true, label: 'Скрыто до Главы 1 (Том II)' });
  assert.deepEqual(gateState('3/1', BOOK, none), { locked: true, label: 'Скрыто до Тома 3' });
  assert.deepEqual(gateState(120, BOOK, { chapters: { '2/1': { done: true } } }), { locked: true, label: 'Скрыто до Главы 120' }, 'ещё не написанная глава');
  assert.deepEqual(gateState('future', BOOK, { chapters: { '2/1': { done: true } } }), { locked: true, label: 'Скрыто: события будущих глав' });
});

test('защиту можно выключить; непонятная ссылка ничего не прячет', () => {
  assert.equal(gateState(45, BOOK, {}, { enabled: false }).locked, false);
  assert.equal(gateState('когда-нибудь', BOOK, {}).locked, false);
});

test('разметка ||sp:45|текст|| — отдельный спойлер до главы, обычный ||спойлер|| не меняется', () => {
  const html = renderInline('Он станет ||sp:45|Императором||, а потом ||богом||.');
  assert.match(html, /<span class="spoiler-gate" data-unlock="45"><span class="spoiler-gate-content">Императором<\/span><\/span>/);
  assert.match(html, /<span class="spoiler" [^>]*>богом<\/span>/);
  assert.match(renderInline('||sp:2/15|Тайна||'), /data-unlock="2\/15"/);
  assert.match(renderInline('||sp:future|Финал||'), /data-unlock="future"/);
});

test('выдержки и описания для соцсетей не раскрывают спойлеры по главам', () => {
  assert.equal(excerpt('Он станет ||sp:45|Императором||.'), 'Он станет ….');
  assert.equal(excerpt('Он станет ||sp:45|Императором||.', 200, { spoilers: 'keep' }), 'Он станет Императором.');
});

test('подпись плашки без прогресса читателя — для статических страниц', () => {
  assert.equal(spoilerLabel(45, BOOK), 'Скрыто до Главы 45');
  assert.equal(spoilerLabel('2/1', BOOK), 'Скрыто до Главы 1 (Том II)');
  assert.equal(spoilerLabel('future', BOOK), 'Скрыто: события будущих глав');
  assert.equal(spoilerLabel('0', BOOK), 'Скрыто до Пролога');
  assert.equal(spoilerLabel('мусор', BOOK), 'Скрыто');
  assert.equal(spoilerLabel(45, BOOK), gateState(45, BOOK, {}).label, 'тот же текст, что у плашки в приложении');
});
