import test from 'node:test';
import assert from 'node:assert/strict';
import { dangerTokens, groupArticles, neighbours } from '../src/lib/codex.js';
import { computeBacklinks } from '../tools/lib/content.mjs';
import { createLinkResolver } from '../src/lib/links.js';

test('опасность разбивается на текст и мечи', () => {
  assert.deepEqual(dangerTokens('⚔⚔⚔'), [{ swords: 3 }]);
  assert.deepEqual(dangerTokens('от ⚔ до ⚔⚔⚔⚔'), [{ text: 'от ' }, { swords: 1 }, { text: ' до ' }, { swords: 4 }]);
  assert.deepEqual(dangerTokens('Катастрофа'), [{ text: 'Катастрофа' }]);
  assert.deepEqual(dangerTokens(''), []);
});

const BESTIARY = { id: 'bestiary', groupBy: 'region', groups: ['Север', 'Юг'] };

test('статьи группируются по регионам в порядке раздела, без региона — «Прочее»', () => {
  const articles = [
    { id: 'a', category: 'bestiary', region: 'Юг' },
    { id: 'b', category: 'bestiary', region: 'Север' },
    { id: 'c', category: 'bestiary' },
    { id: 'd', category: 'bestiary', region: 'Север' },
  ];
  assert.deepEqual(groupArticles(articles, BESTIARY).map((g) => [g.group, g.articles.map((a) => a.id)]), [
    ['Север', ['b', 'd']],
    ['Юг', ['a']],
    ['Прочее', ['c']],
  ]);
});

test('раздел без группировки — одна группа без названия', () => {
  const articles = [{ id: 'a', category: 'myths' }];
  assert.deepEqual(groupArticles(articles, { id: 'myths' }), [{ group: null, articles }]);
});

test('соседние статьи внутри раздела', () => {
  const articles = [
    { id: 'x', category: 'myths' },
    { id: 'a', category: 'bestiary' },
    { id: 'b', category: 'bestiary' },
    { id: 'c', category: 'bestiary' },
  ];
  const { prev, next } = neighbours(articles, articles[2]);
  assert.deepEqual([prev.id, next.id], ['a', 'c']);
  assert.equal(neighbours(articles, articles[1]).prev, null);
  assert.equal(neighbours(articles, articles[3]).next, null);
});

test('обратные ссылки: кто ссылается на статью (без самоссылок и повторов)', () => {
  const articles = [
    { id: 'tome', category: 'artifacts', title: 'Фолиант' },
    { id: 'dragons', category: 'bestiary', title: 'Драконы' },
    { id: 'wisdom', category: 'teachings', title: 'Наставления' },
  ];
  const bodies = new Map([
    ['artifacts/tome', 'См. [[Драконы]] и [[Наставления]], ещё раз [[Драконы]], и [[Фолиант]].'],
    ['bestiary/dragons', 'См. [[Фолиант|фолиант шамана]].'],
    ['teachings/wisdom', 'Ничего.'],
  ]);
  const resolve = createLinkResolver({ articles });
  const backlinks = computeBacklinks(articles, bodies, resolve);
  assert.deepEqual(backlinks.get('bestiary/dragons'), [{ category: 'artifacts', id: 'tome', title: 'Фолиант' }]);
  assert.deepEqual(backlinks.get('artifacts/tome'), [{ category: 'bestiary', id: 'dragons', title: 'Драконы' }]);
  assert.deepEqual(backlinks.get('teachings/wisdom'), [{ category: 'artifacts', id: 'tome', title: 'Фолиант' }]);
});
