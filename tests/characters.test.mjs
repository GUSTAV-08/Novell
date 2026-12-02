import test from 'node:test';
import assert from 'node:assert/strict';
import {
  labeledRows, STAT_LABELS, powerRows, raceGroup, filterCharacters, relationCards,
} from '../src/lib/characters.js';

test('характеристики выводятся в каноническом порядке, пустые пропускаются', () => {
  const rows = labeledRows({ status: 'Жив', race: 'Ликан', age: '', gender: 'Мужчина' }, STAT_LABELS);
  assert.deepEqual(rows.map((r) => [r.label, r.value]), [['Пол', 'Мужчина'], ['Раса', 'Ликан'], ['Статус', 'Жив']]);
});

test('неизвестные поля и отсутствующий объект не ломают вывод', () => {
  assert.deepEqual(labeledRows({ zodiac: 'Волк' }, STAT_LABELS), []);
  assert.deepEqual(labeledRows(undefined, STAT_LABELS), []);
});

test('шкалы силы: порядок, подписи, значения в пределах 0–10', () => {
  assert.deepEqual(powerRows({ magic: 5, strength: 12, charisma: -1 }), [
    { key: 'strength', label: 'Сила', value: 10 },
    { key: 'magic', label: 'Магия', value: 5 },
    { key: 'charisma', label: 'Харизма', value: 0 },
  ]);
});

test('группа расы для фильтра — без уточнения в скобках', () => {
  assert.equal(raceGroup('Человек (Душа попаданца)'), 'Человек');
  assert.equal(raceGroup('Высшая эльфийка'), 'Высшая эльфийка');
  assert.equal(raceGroup(undefined), '');
});

const LIST = [
  { id: 'draynord', name: 'Драйнорд', aliases: ['Герой Империи'], tier: 'main', race: 'Человек (Душа попаданца)', role: 'Главный герой' },
  { id: 'kaern', name: 'Каэрн', tier: 'main', race: 'Ликан (оборотень)', role: 'Боец авангарда' },
  { id: 'shion', name: 'Шион', fullName: 'Шион Цуругами', tier: 'main', race: 'Они (редкая демоническая раса)' },
  { id: 'groom', name: 'Грум', tier: 'minor', race: 'Ликан' },
];

test('фильтры каталога: значимость, раса, поиск по имени, прозвищу и роли', () => {
  assert.deepEqual(filterCharacters(LIST, { tier: 'minor' }).map((c) => c.id), ['groom']);
  assert.deepEqual(filterCharacters(LIST, { race: 'Ликан' }).map((c) => c.id), ['kaern', 'groom']);
  assert.deepEqual(filterCharacters(LIST, { query: 'империи' }).map((c) => c.id), ['draynord']);
  assert.deepEqual(filterCharacters(LIST, { query: 'цуруг' }).map((c) => c.id), ['shion']);
  assert.deepEqual(filterCharacters(LIST, { query: 'авангард' }).map((c) => c.id), ['kaern']);
  assert.deepEqual(filterCharacters(LIST, {}).length, 4);
});

test('связи: собственные и обратные, неизвестные id пропускаются', () => {
  const index = [
    { id: 'draynord', name: 'Драйнорд', portrait: 'p/d', role: 'Главный герой' },
    { id: 'kaern', name: 'Каэрн', portrait: 'p/k' },
    { id: 'lion', name: 'Лион' },
  ];
  const character = {
    id: 'kaern',
    relations: [{ id: 'draynord', relation: 'Брат по духу' }, { id: 'ghost', relation: '?' }],
    relatedBy: [{ id: 'lion', relation: 'Соперник' }],
  };
  assert.deepEqual(relationCards(character, index), [
    { id: 'draynord', name: 'Драйнорд', portrait: 'p/d', role: 'Главный герой', relation: 'Брат по духу', reverse: false },
    { id: 'lion', name: 'Лион', portrait: undefined, role: undefined, relation: 'Соперник', reverse: true },
  ]);
});
