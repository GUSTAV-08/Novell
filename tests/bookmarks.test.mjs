import test from 'node:test';
import assert from 'node:assert/strict';
import { addBookmark, removeBookmark, groupBookmarks, cleanQuote, bookmarksText } from '../src/lib/bookmarks.js';
import { wrapText, layoutQuote } from '../src/lib/quotecard.js';

const BOOK = { volumes: [{ number: 1, title: 'Том I', chapters: [{ id: '1', label: 'Глава 1', title: 'Кадр' }, { id: '2', label: 'Глава 2', title: 'Дитя' }] }] };

test('цитата: пробелы и переводы строк схлопываются, слишком длинная обрезается', () => {
  assert.equal(cleanQuote('  Слово \n\n  другое\tслово  '), 'Слово другое слово');
  assert.equal(cleanQuote('а'.repeat(1300)).length, 1201);
  assert.ok(cleanQuote('а'.repeat(1300)).endsWith('…'));
});

test('закладки: новые сверху, повтор того же места не дублируется', () => {
  let list = [];
  list = addBookmark(list, { volume: 1, chapter: '2', p: 5, text: 'Цитата' }, 1000);
  list = addBookmark(list, { volume: 1, chapter: '1', p: 3, text: '' }, 2000);
  list = addBookmark(list, { volume: 1, chapter: '2', p: 5, text: 'Цитата' }, 3000);
  assert.equal(list.length, 2);
  assert.deepEqual(list.map((b) => b.chapter), ['2', '1'], 'повтор поднят наверх');
  assert.equal(list[0].at, 3000);
  assert.match(list[0].id, /^bm-/);
  assert.equal(removeBookmark(list, list[0].id).length, 1);
});

test('группировка по главам в порядке книги, внутри — по абзацам', () => {
  let list = [];
  list = addBookmark(list, { volume: 1, chapter: '2', p: 9, text: 'В' }, 1);
  list = addBookmark(list, { volume: 1, chapter: '1', p: 4, text: 'Б' }, 2);
  list = addBookmark(list, { volume: 1, chapter: '1', p: 1, text: 'А' }, 3);
  list = addBookmark(list, { volume: 1, chapter: '99', p: 1, text: 'удалённая глава' }, 4);
  const groups = groupBookmarks(list, BOOK);
  assert.deepEqual(groups.map((g) => g.heading), ['Глава 1. Кадр', 'Глава 2. Дитя', 'Глава 99']);
  assert.deepEqual(groups[0].items.map((b) => b.text), ['А', 'Б']);
  assert.match(bookmarksText(groups), /Глава 1\. Кадр\n\n«А»\n«Б»/);
});

const measure = (text, size) => text.length * size * 0.5;

test('перенос строк по ширине, длинное слово режется', () => {
  assert.deepEqual(wrapText('раз два три четыре', 40, (t) => measure(t, 10)), ['раз два', 'три', 'четыре']);
  assert.deepEqual(wrapText('ааааааааааааа', 40, (t) => measure(t, 10)), ['аааааааа', 'ааааа']);
});

test('размер шрифта подбирается под рамку; если не влезает — многоточие', () => {
  const short = layoutQuote('Короткая цитата', { measure, maxWidth: 400, maxHeight: 300, maxSize: 60, minSize: 20, lineHeight: 1.4 });
  assert.equal(short.size, 60, 'самый крупный, при котором всё влезает');
  assert.deepEqual(short.lines, ['Короткая', 'цитата']);
  assert.equal(short.truncated, false);
  const long = layoutQuote('слово '.repeat(400), { measure, maxWidth: 400, maxHeight: 300, maxSize: 60, minSize: 20, lineHeight: 1.4 });
  assert.equal(long.size, 20);
  assert.ok(long.lines.length * 20 * 1.4 <= 300);
  assert.ok(long.lines.at(-1).endsWith('…'));
  assert.equal(long.truncated, true);
});
