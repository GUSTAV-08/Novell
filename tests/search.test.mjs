import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeText, searchDocs } from '../src/lib/search.js';

test('нормализация: регистр, ё, знаки препинания', () => {
  assert.equal(normalizeText('Ёлка, ЛЮТОВОЛК!'), 'елка лютоволк');
  assert.equal(normalizeText("  Тал'Элендрис —  эльфы "), 'талэлендрис эльфы');
});

const DOCS = [
  { id: 'a', title: 'Лютоволк', text: 'огромный хищный волк север' },
  { id: 'b', title: 'Ледяная фурия', text: 'драконоподобное существо крылья волк' },
  { id: 'c', title: 'Гоблины', text: 'мелкие изворотливые создания' },
];

test('совпадение в названии важнее совпадения в тексте', () => {
  const results = searchDocs(DOCS, 'волк');
  assert.deepEqual(results.map((r) => r.id), ['a', 'b']);
});

test('все слова запроса должны найтись (поиск по началу слова)', () => {
  assert.deepEqual(searchDocs(DOCS, 'ледян сущ').map((r) => r.id), ['b']);
  assert.deepEqual(searchDocs(DOCS, 'волк гоблин').map((r) => r.id), []);
});

test('пустой запрос ничего не возвращает', () => {
  assert.deepEqual(searchDocs(DOCS, '   '), []);
});

test('ё и регистр в запросе не важны', () => {
  assert.deepEqual(searchDocs([{ id: 'x', title: 'Ёж', text: '' }], 'еж').map((r) => r.id), ['x']);
});
