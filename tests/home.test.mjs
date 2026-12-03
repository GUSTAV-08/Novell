import test from 'node:test';
import assert from 'node:assert/strict';
// Главная импортируется в Node: чистые части (подпись под обложкой, «Что нового») проверяются здесь
import { coverFacts, latestList } from '../src/views/home.js';

const chapter = (id, extra = {}) => ({ id: String(id), label: `Глава ${id}`, title: `Название ${id}`, minutes: 10, ...extra });
const VOLUME_1 = { number: 1, title: 'Том I', status: 'ongoing', words: 60000, chapters: Array.from({ length: 73 }, (_, i) => chapter(i + 1)) };
const VOLUME_2 = { number: 2, title: 'Том II', status: 'ongoing', words: 2000, chapters: [chapter(1, { publishedAt: '2026-12-02T18:00+05:00' })] };
const ONE = { volumes: [VOLUME_1] };
const TWO = { volumes: [VOLUME_1, VOLUME_2] };

test('обложка, один том: сколько в нём глав и часов чтения', () => {
  assert.equal(coverFacts(ONE), 'Том I выходит прямо сейчас: 73 главы, около 6 часов чтения.');
  assert.equal(coverFacts({ volumes: [{ ...VOLUME_1, status: 'complete' }] }), 'Том I завершён: 73 главы, около 6 часов чтения.');
});

test('обложка, два тома: текущий том, а главы и часы — по всей книге, отдельной фразой', () => {
  assert.equal(coverFacts(TWO), 'Том II выходит прямо сейчас. Всего 74 главы, около 6 часов чтения.');
});

test('обложка: анонсированный пустой том не становится текущим и не делает книгу «многотомной»', () => {
  const announced = { volumes: [VOLUME_1, { number: 2, title: 'Том II', status: 'ongoing', words: 0, chapters: [] }] };
  assert.equal(coverFacts(announced), 'Том I выходит прямо сейчас: 73 главы, около 6 часов чтения.');
});

test('«Что нового» в книге из двух томов: у каждой главы подписан том', () => {
  const rows = latestList(TWO);
  assert.equal(rows[0].volume.number, 2);
  assert.match(rows[0].note, /^Том II · 2 декабря/);
  assert.equal(rows[1].volume.number, 1);
  assert.equal(rows[1].chapter.id, '73');
  assert.equal(rows[1].note, 'Том I');
});

test('«Что нового» в книге из одного тома: только дата выхода, без тома', () => {
  const dated = { volumes: [{ ...VOLUME_1, chapters: [...VOLUME_1.chapters.slice(0, 72), chapter(73, { publishedAt: '2026-11-27' })] }] };
  const rows = latestList(dated);
  assert.equal(rows.length, 7);
  assert.match(rows[0].note, /^27 ноября/);
  assert.equal(rows[1].note, '');
});
