import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFrontMatter } from '../src/lib/frontmatter.js';

test('без front matter: данные пустые, тело целиком', () => {
  const { data, body } = parseFrontMatter('Просто текст\nвторая строка');
  assert.deepEqual(data, {});
  assert.equal(body, 'Просто текст\nвторая строка');
});

test('скаляры: строки, числа, булевы значения, null', () => {
  const src = '---\ntitle: Лютоволк\ndanger: 3\nratio: 0.5\ndraft: true\nhidden: false\nimage: null\n---\nТело';
  const { data, body } = parseFrontMatter(src);
  assert.deepEqual(data, { title: 'Лютоволк', danger: 3, ratio: 0.5, draft: true, hidden: false, image: null });
  assert.equal(body, 'Тело');
});

test('строки в кавычках могут содержать двоеточия, запятые и #', () => {
  const src = '---\ntitle: "Предание: Шаман и Драйнорд"\nnote: \'а, б, в # не комментарий\'\n---\n';
  const { data } = parseFrontMatter(src);
  assert.equal(data.title, 'Предание: Шаман и Драйнорд');
  assert.equal(data.note, 'а, б, в # не комментарий');
});

test('строка без кавычек сохраняет двоеточие после первого', () => {
  const { data } = parseFrontMatter('---\ntitle: Предание: о Севере\n---\n');
  assert.equal(data.title, 'Предание: о Севере');
});

test('однострочные массивы, включая элементы в кавычках', () => {
  const { data } = parseFrontMatter('---\ntags: [Север, хищник, "один, два"]\nsources: ["1/11", "1/13"]\nempty: []\n---\n');
  assert.deepEqual(data.tags, ['Север', 'хищник', 'один, два']);
  assert.deepEqual(data.sources, ['1/11', '1/13']);
  assert.deepEqual(data.empty, []);
});

test('блочные списки через дефис', () => {
  const { data } = parseFrontMatter('---\naliases:\n  - Книга шамана\n  - "Дневник: шамана"\ntitle: Фолиант\n---\n');
  assert.deepEqual(data.aliases, ['Книга шамана', 'Дневник: шамана']);
  assert.equal(data.title, 'Фолиант');
});

test('BOM и переводы строк CRLF не мешают разбору', () => {
  const { data, body } = parseFrontMatter('﻿---\r\ntitle: Тест\r\n---\r\nТело\r\nещё');
  assert.equal(data.title, 'Тест');
  assert.equal(body, 'Тело\nещё');
});

test('строки-комментарии внутри блока игнорируются', () => {
  const { data } = parseFrontMatter('---\n# комментарий\ntitle: А\n---\n');
  assert.deepEqual(data, { title: 'А' });
});

test('незакрытый блок front matter считается обычным текстом', () => {
  const src = '---\ntitle: А\nтекст без закрывающей черты';
  const { data, body } = parseFrontMatter(src);
  assert.deepEqual(data, {});
  assert.equal(body, src);
});
