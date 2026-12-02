import test from 'node:test';
import assert from 'node:assert/strict';
import { createLinkResolver } from '../src/lib/links.js';

const resolve = createLinkResolver({
  characters: [
    { id: 'shion', name: 'Шион', fullName: 'Шион Цуругами', aliases: [] },
    { id: 'draynord', name: 'Драйнорд', aliases: ['Герой Империи'] },
  ],
  articles: [
    { id: 'vysshie-drakony', category: 'races', title: 'Высшие Драконы' },
    { id: 'vysshie-drakony', category: 'myths', title: 'Высшие драконы' },
    { id: 'foliant', category: 'artifacts', title: "Фолиант шамана Аэнн'Таара", aliases: ['Книга шамана'] },
    { id: 'shion-article', category: 'myths', title: 'Шион' },
  ],
});

test('статья находится по названию без учёта регистра и апострофов', () => {
  assert.equal(resolve('фолиант шамана АэннТаара'), '#/codex/artifacts/foliant');
});

test('статья находится по псевдониму', () => {
  assert.equal(resolve('Книга шамана'), '#/codex/artifacts/foliant');
});

test('персонаж находится по имени, полному имени и прозвищу', () => {
  assert.equal(resolve('Шион Цуругами'), '#/characters/shion');
  assert.equal(resolve('Герой Империи'), '#/characters/draynord');
});

test('при совпадении имени персонаж важнее статьи', () => {
  assert.equal(resolve('Шион'), '#/characters/shion');
});

test('одинаковые названия: побеждает первая статья, точный путь раздел/id выбирает нужную', () => {
  assert.equal(resolve('Высшие драконы'), '#/codex/races/vysshie-drakony');
  assert.equal(resolve('myths/vysshie-drakony'), '#/codex/myths/vysshie-drakony');
});

test('неизвестная ссылка — null', () => {
  assert.equal(resolve('Кракен'), null);
  assert.equal(resolve('myths/kraken'), null);
});
