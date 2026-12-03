import test from 'node:test';
import assert from 'node:assert/strict';
import { glossaryCard } from '../src/lib/glossary.js';

const DATA = {
  characters: [{ id: 'kaern', name: 'Каэрн', role: 'Названый брат', teaser: 'Верный друг из племени ликанов.', portrait: 'characters/kaern-portrait' }],
  codex: {
    categories: [{ id: 'bestiary', title: 'Бестиарий' }],
    articles: [
      { id: 'lyutovolk', category: 'bestiary', title: 'Лютоволк', region: 'Север', danger: { raw: '⚔⚔⚔', level: 3, min: 3 }, excerpt: 'Огромный хищный волк.' },
      { id: 'tayna', category: 'bestiary', title: 'Тайна', excerpt: 'Скрытое.', unlockChapter: '1/45' },
    ],
  },
};

test('карточка персонажа по ссылке [[…]]', () => {
  assert.deepEqual(glossaryCard('#/characters/kaern', DATA), {
    type: 'character', href: '#/characters/kaern', title: 'Каэрн', kicker: 'Названый брат', text: 'Верный друг из племени ликанов.', image: 'characters/kaern-portrait',
  });
});

test('карточка статьи Кодекса: раздел, регион, опасность, скрытие до главы', () => {
  const card = glossaryCard('#/codex/bestiary/lyutovolk', DATA);
  assert.equal(card.kicker, 'Бестиарий · Север');
  assert.equal(card.danger.level, 3);
  assert.equal(card.text, 'Огромный хищный волк.');
  assert.equal(glossaryCard('#/codex/bestiary/tayna', DATA).unlockChapter, '1/45');
});

test('неизвестная ссылка — нет карточки', () => {
  assert.equal(glossaryCard('#/codex/bestiary/nope', DATA), null);
  assert.equal(glossaryCard('#/map', DATA), null);
});
