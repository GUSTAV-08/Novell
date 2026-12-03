import test from 'node:test';
import assert from 'node:assert/strict';
import { parseChapterHeading, formatChapterHeading, chapterBlocks, readingTimeText } from '../src/lib/book.js';

test('обычный заголовок главы', () => {
  assert.deepEqual(parseChapterHeading('Глава 1. Последний кадр'), {
    kind: 'chapter', number: 1, label: 'Глава 1', title: 'Последний кадр',
  });
});

test('пролог', () => {
  assert.deepEqual(parseChapterHeading('Пролог. О Том, Кто Выжил'), {
    kind: 'prologue', number: 0, label: 'Пролог', title: 'О Том, Кто Выжил',
  });
});

test('лишние решётки и пробелы из исходника отбрасываются', () => {
  assert.equal(parseChapterHeading('# #  69 Эльвира').number, 69);
  assert.equal(parseChapterHeading('# #  69 Эльвира').title, 'Эльвира');
  assert.equal(parseChapterHeading('#  Глава 46. Первый камень').title, 'Первый камень');
});

test('номер без слова «Глава» распознаётся', () => {
  const h = parseChapterHeading('66. Деревня, где остановилось время');
  assert.equal(h.number, 66);
  assert.equal(h.label, 'Глава 66');
  assert.equal(h.title, 'Деревня, где остановилось время');
});

test('регистр слова «Глава» не важен', () => {
  assert.equal(parseChapterHeading('ГЛава 48. Первые трещины').number, 48);
});

test('хвостовые звёздочки markdown убираются из названия', () => {
  assert.equal(parseChapterHeading('Глава 52. День, когда небо почернело**').title, 'День, когда небо почернело');
});

test('глава без названия', () => {
  const h = parseChapterHeading('# #  70.');
  assert.equal(h.number, 70);
  assert.equal(h.title, '');
  assert.equal(formatChapterHeading(h), 'Глава 70');
});

test('отсутствующий пробел или точка после номера', () => {
  assert.equal(parseChapterHeading('Глава 6.Северный Шрам').title, 'Северный Шрам');
  assert.equal(parseChapterHeading('Глава 67 Деревня').title, 'Деревня');
});

test('эпилог и интерлюдия без номера', () => {
  assert.deepEqual(parseChapterHeading('Эпилог'), { kind: 'epilogue', number: null, label: 'Эпилог', title: '' });
  assert.deepEqual(parseChapterHeading('Интерлюдия. Сон'), { kind: 'interlude', number: null, label: 'Интерлюдия', title: 'Сон' });
});

test('произвольный заголовок становится названием', () => {
  assert.deepEqual(parseChapterHeading('Послесловие автора'), { kind: 'other', number: null, label: '', title: 'Послесловие автора' });
});

test('formatChapterHeading собирает «метка. название»', () => {
  assert.equal(formatChapterHeading({ label: 'Глава 1', title: 'Последний кадр' }), 'Глава 1. Последний кадр');
  assert.equal(formatChapterHeading({ label: '', title: 'Послесловие' }), 'Послесловие');
});

test('текст главы для читалки и книг — без шапки с датой выхода', () => {
  const blocks = chapterBlocks('---\npublishedAt: "2026-12-02T18:00+05:00"\ndraft: false\n---\n# Глава 1. Новый лёд\n\nЛёд треснул.\n');
  assert.deepEqual(blocks[0], { type: 'heading', level: 1, text: 'Глава 1. Новый лёд' });
  assert.equal(blocks.length, 2);
  assert.equal(blocks[1].type, 'paragraph');
  assert.ok(!JSON.stringify(blocks).includes('publishedAt'));
});

test('текст главы без шапки разбирается как есть: «---» посреди главы — разрыв сцены', () => {
  const blocks = chapterBlocks('# Глава 2. След\n\nРаз.\n\n---\n\nДва.\n');
  assert.deepEqual(blocks.map((b) => b.type), ['heading', 'paragraph', 'break', 'paragraph']);
});

test('время чтения: не меньше минуты, часы — без «около»', () => {
  assert.equal(readingTimeText(20), '1 минута чтения');
  assert.equal(readingTimeText(170 * 2), '2 минуты чтения');
  assert.equal(readingTimeText(170 * 5), '5 минут чтения');
  assert.equal(readingTimeText(170 * 89), '89 минут чтения');
  assert.equal(readingTimeText(170 * 120), '2 часа чтения');
  assert.equal(readingTimeText(170 * 60 * 6), '6 часов чтения');
  assert.equal(readingTimeText(0), '0 минут чтения');
});
