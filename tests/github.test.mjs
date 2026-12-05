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
