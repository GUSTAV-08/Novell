import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '../src/admin/github.js';

test('head(): последний коммит ветки, его дерево и время (для блока «Выкладка сайта»)', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(new URL(url).pathname);
    const body = url.includes('/git/ref/heads/main')
      ? { object: { sha: 'c0ffee' } }
      : { sha: 'c0ffee', tree: { sha: '7ree' }, committer: { date: '2026-12-03T13:19:00Z' }, author: { date: '2026-12-03T13:00:00Z' } };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const client = createClient({ token: 't', owner: 'GUSTAV-08', repo: 'Novell', fetchImpl });
  assert.deepEqual(await client.head(), { commit: 'c0ffee', tree: '7ree', time: '2026-12-03T13:19:00Z' });
  assert.deepEqual(calls, ['/repos/GUSTAV-08/Novell/git/ref/heads/main', '/repos/GUSTAV-08/Novell/git/commits/c0ffee']);
});

test('commit(): большой коммит (все страницы s/) уходит частями — деревья друг на друге, коммит один', async () => {
  const trees = [];
  const commits = [];
  const fetchImpl = async (url, init) => {
    const path = new URL(url).pathname;
    const body = init.body ? JSON.parse(init.body) : null;
    let data;
    if (path.endsWith('/git/trees')) {
      trees.push(body);
      data = { sha: `tree${trees.length}` };
    } else if (path.endsWith('/git/commits')) {
      commits.push(body);
      data = { sha: 'c1' };
    } else data = { object: { sha: 'c1' } };
    return new Response(JSON.stringify(data), { status: 201, headers: { 'content-type': 'application/json' } });
  };
  const client = createClient({ token: 't', owner: 'GUSTAV-08', repo: 'Novell', fetchImpl });
  const big = (path) => ({ path, content: 'я'.repeat(300_000) });
  const entries = [big('s/a.html'), big('s/b.html'), big('s/c.html'), { path: 's/old.html', sha: null }, { path: 'assets/img/x.webp', sha: 'b10b' }];
  const result = await client.commit({ base: { commit: 'c0', tree: 't0' }, entries, message: 'Название сайта' });
  assert.ok(trees.length >= 2, `частей: ${trees.length}`);
  assert.deepEqual(trees.map((t) => t.base_tree), ['t0', ...trees.slice(0, -1).map((_, i) => `tree${i + 1}`)], 'каждая часть — поверх предыдущей');
  assert.deepEqual(trees.flatMap((t) => t.tree.map((e) => e.path)), entries.map((e) => e.path), 'все файлы, по одному разу, по порядку');
  for (const t of trees) assert.ok(t.tree.reduce((n, e) => n + (e.content?.length ?? 0), 0) <= 600_000, 'часть не больше ~0,6 млн знаков');
  assert.deepEqual(trees.flatMap((t) => t.tree).find((e) => e.path === 's/old.html'), { path: 's/old.html', mode: '100644', type: 'blob', sha: null });
  assert.equal(commits.length, 1);
  assert.deepEqual(commits[0], { message: 'Название сайта', tree: `tree${trees.length}`, parents: ['c0'] });
  assert.equal(result.tree, `tree${trees.length}`);
});

test('commit(): обычная правка — одно дерево', async () => {
  const trees = [];
  const fetchImpl = async (url, init) => {
    if (new URL(url).pathname.endsWith('/git/trees')) trees.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ sha: 'x1', object: { sha: 'x1' } }), { status: 201, headers: { 'content-type': 'application/json' } });
  };
  const client = createClient({ token: 't', owner: 'GUSTAV-08', repo: 'Novell', fetchImpl });
  await client.commit({ base: { commit: 'c0', tree: 't0' }, entries: [{ path: 'content/site.json', content: '{}\n' }, { path: 'data/site.json', content: '{}\n' }], message: 'm' });
  assert.equal(trees.length, 1);
  assert.equal(trees[0].base_tree, 't0');
});
