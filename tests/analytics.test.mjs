import test from 'node:test';
import assert from 'node:assert/strict';
import { countUrl, shouldCount, siteHostOf, parseGoatCounterCode, dashboardUrl } from '../src/lib/analytics.js';

test('countUrl: путь, заголовок кириллицей, источник и «против кэша»', () => {
  const url = new URL(countUrl({ code: 'freydr', path: '/read/1/12', title: 'Глава 12. Лёд — Хроники Фрейдра', referrer: 'https://t.me/', rnd: 'abc12' }));
  assert.equal(url.origin, 'https://freydr.goatcounter.com');
  assert.equal(url.pathname, '/count');
  assert.equal(url.searchParams.get('p'), '/read/1/12');
  assert.equal(url.searchParams.get('t'), 'Глава 12. Лёд — Хроники Фрейдра');
  assert.equal(url.searchParams.get('r'), 'https://t.me/');
  assert.equal(url.searchParams.get('rnd'), 'abc12');
  assert.equal(url.searchParams.has('e'), false);
  // Кириллица экранирована: в самом адресе — только печатные ASCII-символы
  assert.match(countUrl({ code: 'freydr', path: '/', title: 'Лёд и пламя' }), /^[\x21-\x7e]+$/);
});

test('countUrl: событие — e=true; пустые поля не отправляются', () => {
  const url = new URL(countUrl({ code: 'freydr', path: 'download-epub-vol-1', title: 'Скачан Том I (.epub)', event: true }));
  assert.equal(url.searchParams.get('e'), 'true');
  assert.equal(url.searchParams.get('p'), 'download-epub-vol-1');
  assert.equal(url.searchParams.has('r'), false);
  assert.match(url.searchParams.get('rnd'), /^[a-z0-9]{5,}$/);
  assert.deepEqual([...new URL(countUrl({ code: 'freydr', path: '/' })).searchParams.keys()], ['p', 'rnd']);
});

test('countUrl: код — только a-z, 0-9 и дефис, иначе адреса нет', () => {
  for (const code of ['', 'Freydr', 'evil.com/x?', 'a b', '-x', 'x-', 'кириллица', undefined, null]) {
    assert.equal(countUrl({ code, path: '/' }), null, String(code));
  }
  assert.equal(countUrl({ code: 'freydr', path: '' }), null);
  assert.ok(countUrl({ code: 'my-novel-2', path: '/' }));
});

test('shouldCount: только на адресе сайта, с кодом, со включённой статистикой и не в админке', () => {
  const base = { code: 'freydr', enabled: true, host: 'gustav-08.github.io', siteHost: 'gustav-08.github.io', route: 'chapter' };
  assert.equal(shouldCount(base), true);
  assert.equal(shouldCount({ ...base, code: '' }), false, 'нет кода');
  assert.equal(shouldCount({ ...base, enabled: false }), false, 'выключено в настройках');
  assert.equal(shouldCount({ ...base, host: 'localhost:8080' }), false, 'локальный предпросмотр');
  assert.equal(shouldCount({ ...base, siteHost: '' }), false, 'адрес сайта не указан');
  for (const route of ['admin', 'admin-section', 'admin-item', 'admin-subitem']) assert.equal(shouldCount({ ...base, route }), false, route);
  assert.equal(shouldCount({ ...base, bot: true }), false, 'браузер под управлением программы (автопроверки, Lighthouse)');
});

test('адрес сайта и код GoatCounter из того, что вставил автор', () => {
  assert.equal(siteHostOf('https://gustav-08.github.io/Novell/'), 'gustav-08.github.io');
  assert.equal(siteHostOf('http://localhost:8240/'), 'localhost:8240');
  assert.equal(siteHostOf('не адрес'), '');
  assert.equal(siteHostOf(undefined), '');
  assert.equal(parseGoatCounterCode('  Freydr '), 'freydr');
  assert.equal(parseGoatCounterCode('https://freydr.goatcounter.com/'), 'freydr');
  assert.equal(parseGoatCounterCode('freydr.goatcounter.com'), 'freydr');
  assert.equal(parseGoatCounterCode(''), '', 'пусто — статистика выключена');
  assert.equal(parseGoatCounterCode('evil.com/x'), null);
  assert.equal(parseGoatCounterCode('https://example.com/'), null);
  assert.equal(dashboardUrl('freydr'), 'https://freydr.goatcounter.com/');
  assert.equal(dashboardUrl(''), null);
});
