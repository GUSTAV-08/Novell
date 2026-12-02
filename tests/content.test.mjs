import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseDanger,
  chapterIdFromFile,
  countWords,
  excerpt,
  linkCharacters,
  resolveSources,
} from '../src/lib/content.js';

/* ---------- parseDanger ---------- */

test('опасность: число мечей', () => {
  assert.deepEqual(parseDanger('⚔⚔⚔'), { raw: '⚔⚔⚔', level: 3, min: 3 });
});

test('опасность: диапазон «от … до …»', () => {
  assert.deepEqual(parseDanger('от ⚔ до ⚔⚔⚔⚔⚔⚔'), { raw: 'от ⚔ до ⚔⚔⚔⚔⚔⚔', level: 6, min: 1 });
});

test('опасность: «от 0 до …» даёт нижнюю границу 0', () => {
  assert.deepEqual(parseDanger('от 0 до ⚔⚔⚔'), { raw: 'от 0 до ⚔⚔⚔', level: 3, min: 0 });
});

test('опасность: класс «Катастрофа» выше любого числа мечей', () => {
  assert.deepEqual(parseDanger('Катастрофа'), { raw: 'Катастрофа', level: 10, min: 10 });
});

test('опасность: словесная или неизвестная оценка без уровня', () => {
  assert.deepEqual(parseDanger('???'), { raw: '???', level: null, min: null });
  assert.deepEqual(parseDanger('Средняя, в группе — Высокая'), { raw: 'Средняя, в группе — Высокая', level: null, min: null });
});

test('опасность: отсутствует', () => {
  assert.equal(parseDanger(undefined), null);
  assert.equal(parseDanger(''), null);
});

/* ---------- chapterIdFromFile ---------- */

test('id главы берётся из числового префикса файла', () => {
  assert.equal(chapterIdFromFile('011-entsiklopediya-mira.md'), '11');
  assert.equal(chapterIdFromFile('000-prolog.md'), '0');
  assert.equal(chapterIdFromFile('070.md'), '70');
  assert.equal(chapterIdFromFile('012a-interlyudiya.md'), '12a');
});

test('файл без префикса не считается главой', () => {
  assert.equal(chapterIdFromFile('notes.md'), null);
  assert.equal(chapterIdFromFile('volume.json'), null);
});

/* ---------- countWords ---------- */

test('считаются только слова, тире и знаки — нет', () => {
  assert.equal(countWords('Он наблюдал за ними молча.'), 5);
  assert.equal(countWords('- Крепкий.\n- Хороший мальчик.'), 3);
  assert.equal(countWords('что-то 16 лет'), 3);
});

/* ---------- excerpt ---------- */

test('выдержка без разметки, заголовков и иллюстраций', () => {
  const body = '## Заголовок\nТекст **жирный** и [[Статья|ссылка]] на [[Лютоволк]].\n![[first-sea]]\n> - Цитата ||спойлер||';
  assert.equal(excerpt(body), 'Текст жирный и ссылка на Лютоволк. — Цитата …');
});

test('выдержка прячет спойлеры, а для поиска может их сохранить', () => {
  assert.equal(excerpt('Он ||предал|| друга.'), 'Он … друга.');
  assert.equal(excerpt('Он ||предал|| друга.', 100, { spoilers: 'keep' }), 'Он предал друга.');
});

test('выдержка обрезается по границе слова', () => {
  assert.equal(excerpt('Огромный хищный волк ростом до плеча взрослого мужчины.', 24), 'Огромный хищный волк…');
});

/* ---------- linkCharacters ---------- */

test('обратные связи: если A ссылается на B, B видит A', () => {
  const { characters, errors } = linkCharacters([
    { id: 'a', name: 'A', relations: [{ id: 'b', relation: 'друг' }] },
    { id: 'b', name: 'B' },
  ]);
  assert.deepEqual(errors, []);
  assert.deepEqual(characters.find((c) => c.id === 'b').relatedBy, [{ id: 'a', relation: 'друг' }]);
  assert.deepEqual(characters.find((c) => c.id === 'a').relatedBy, []);
});

test('взаимная связь не дублируется в relatedBy', () => {
  const { characters } = linkCharacters([
    { id: 'a', name: 'A', relations: [{ id: 'b', relation: 'брат' }] },
    { id: 'b', name: 'B', relations: [{ id: 'a', relation: 'брат' }] },
  ]);
  assert.deepEqual(characters.find((c) => c.id === 'b').relatedBy, []);
});

test('связь с несуществующим персонажем — понятная ошибка', () => {
  const { errors } = linkCharacters([{ id: 'a', name: 'A', relations: [{ id: 'zz', relation: '?' }] }]);
  assert.deepEqual(errors, ['Персонаж «A» (a): связь с неизвестным персонажем «zz»']);
});

test('повторяющийся id — ошибка', () => {
  const { errors } = linkCharacters([{ id: 'a', name: 'A' }, { id: 'a', name: 'A2' }]);
  assert.deepEqual(errors, ['Повторяющийся id персонажа: «a»']);
});

/* ---------- resolveSources ---------- */

const BOOK = {
  volumes: [{ number: 1, title: 'Том I', chapters: [{ id: '11', label: 'Глава 11', title: 'Энциклопедия мира' }] }],
};

test('ссылки на главы превращаются в подписи', () => {
  const { sources, errors } = resolveSources(['1/11'], BOOK);
  assert.deepEqual(errors, []);
  assert.deepEqual(sources, [{ volume: 1, chapter: '11', label: 'Глава 11', title: 'Энциклопедия мира' }]);
});

test('несуществующая глава — ошибка', () => {
  const { sources, errors } = resolveSources(['1/99', 'мусор'], BOOK);
  assert.deepEqual(sources, []);
  assert.deepEqual(errors, ['неизвестная глава «1/99»', 'неверная ссылка на главу «мусор» (нужно «том/глава», например «1/11»)']);
});
