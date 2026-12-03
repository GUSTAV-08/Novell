import test from 'node:test';
import assert from 'node:assert/strict';
import { subscribeLinks } from '../src/ui/subscribe.js';

test('подписка: канал Telegram и RSS; без канала или с мусором — только RSS', () => {
  const both = String(subscribeLinks({ telegram: 'https://t.me/freydr_chronicles' }));
  assert.match(both, /<a [^>]*href="https:\/\/t\.me\/freydr_chronicles" target="_blank" rel="noopener"[^>]*>[\s\S]*?Telegram/);
  assert.match(both, /<a [^>]*href="feed\.xml" type="application\/rss\+xml"[^>]*>[\s\S]*?RSS/);
  assert.ok(both.indexOf('t.me') < both.indexOf('feed.xml'), 'Telegram — первым');
  for (const site of [{}, { telegram: '' }, { telegram: 'https://t.me/+AbCdEfGh123' }, { telegram: 'javascript:alert(1)' }, { telegram: 5 }, null]) {
    const only = String(subscribeLinks(site));
    assert.doesNotMatch(only, /Telegram|t\.me|javascript/, JSON.stringify(site));
    assert.match(only, /href="feed\.xml"/, JSON.stringify(site));
  }
});

test('подписка: компактно — только ссылки (для экранного диктора — «новые главы»); полностью — с призывом', () => {
  const compact = String(subscribeLinks({ telegram: '@freydr_chronicles' }, { compact: true }));
  assert.match(compact, /href="https:\/\/t\.me\/freydr_chronicles"/);
  assert.match(compact, /Telegram<span class="visually-hidden"> — новые главы<\/span><\/a>/);
  assert.match(compact, /RSS<span class="visually-hidden"> — новые главы<\/span><\/a>/);
  assert.doesNotMatch(compact, /class="subscribe"/);
  const full = String(subscribeLinks({ telegram: '@freydr_chronicles' }));
  assert.match(full, /^<p class="subscribe">Узнать о новой главе первым: /);
  assert.match(full, /href="https:\/\/t\.me\/freydr_chronicles"/);
});
