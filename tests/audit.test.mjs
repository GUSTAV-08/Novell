import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAuditArgs, auditRoutes, routeUrl, LIGHTHOUSE_PAGES, auditExitCode, lighthouseRow, formatSummary,
} from '../tools/lib/audit.mjs';

/* ---------- аргументы ---------- */

test('аргументы: адрес сайта с «/» на конце, папка отчётов по умолчанию', () => {
  assert.deepEqual(parseAuditArgs(['--base', 'https://gustav-08.github.io/Novell']), { base: 'https://gustav-08.github.io/Novell/', out: 'audit-report' });
  assert.deepEqual(parseAuditArgs(['--out', 'r', '--base', 'http://localhost:8080/']), { base: 'http://localhost:8080/', out: 'r' });
});

test('аргументы: без --base или с адресом не http(s) — понятная ошибка', () => {
  assert.throws(() => parseAuditArgs([]), /--base/);
  assert.throws(() => parseAuditArgs(['--base', 'gustav-08.github.io/Novell/']), /--base/);
});

/* ---------- страницы ---------- */

test('страницы аудита: десять разделов сайта, статья Кодекса — первая из codex.json', () => {
  const routes = auditRoutes({ articles: [{ category: 'myths', id: 'drevniy-bog-pustoshi', title: 'Древний бог пустоши' }] });
  assert.deepEqual(routes.filter((r) => !r.static).map((r) => r.hash), [
    '#/', '#/read', '#/read/1/1', '#/characters/draynord', '#/codex', '#/codex/myths/drevniy-bog-pustoshi',
    '#/map', '#/gallery', '#/settings', '#/bookmarks',
  ]);
  assert.ok(routes.every((r) => r.name && r.title));
  assert.equal(new Set(routes.map((r) => r.name)).size, routes.length, 'имена — для файлов отчёта, без повторов');
});

test('страницы аудита: статей в Кодексе нет — без статьи, остальное на месте', () => {
  assert.equal(auditRoutes({ articles: [] }).filter((r) => !r.static).length, 9);
  assert.equal(auditRoutes(null).filter((r) => !r.static).length, 9);
});

test('страницы аудита: в конце — глава и Кодекс для поисковиков (s/), как их видит новый читатель', () => {
  const routes = auditRoutes(null);
  const statics = routes.filter((r) => r.static);
  assert.deepEqual(statics.map((r) => r.path), ['s/read/1/1.html', 's/codex.html']);
  assert.deepEqual(routes.slice(-2), statics, 'после страниц приложения');
  assert.equal(new Set(routes.map((r) => r.name)).size, routes.length);
});

test('адрес проверки: приложение — сайт + #/…, страница для поисковиков — сайт + s/….html', () => {
  const base = 'https://gustav-08.github.io/Novell/';
  assert.equal(routeUrl(base, { hash: '#/read/1/1' }), 'https://gustav-08.github.io/Novell/#/read/1/1');
  assert.equal(routeUrl(base, { path: 's/read/1/1.html', static: true }), 'https://gustav-08.github.io/Novell/s/read/1/1.html');
});

test('Lighthouse — главная, глава, Кодекс, карта и глава для поисковиков', () => {
  assert.deepEqual(LIGHTHOUSE_PAGES.map((p) => routeUrl('', p)), ['#/', '#/read/1/1', '#/codex', '#/map', 's/read/1/1.html']);
});

/* ---------- код выхода ---------- */

const check = (impacts, extra = {}) => ({
  route: { name: 'home', title: 'Главная' }, viewport: 'phone', mode: 'standard',
  violations: impacts.map((impact, i) => ({ id: `rule-${i}`, impact, help: 'Помощь', helpUrl: 'https://example.org/', nodes: [{ target: ['button'] }] })),
  ...extra,
});

test('код выхода: 1 только при нарушениях serious/critical', () => {
  assert.equal(auditExitCode([check(['minor', 'moderate'])]), 0);
  assert.equal(auditExitCode([check(['minor']), check(['serious'])]), 1);
  assert.equal(auditExitCode([check(['critical'])]), 1);
  assert.equal(auditExitCode([check([]), check([], { error: 'Timeout 30000ms exceeded' })]), 0, 'одна страница не открылась — в сводку, но не падение');
});

test('код выхода: не открылась ни одна страница — проверки не было, это ошибка', () => {
  assert.equal(auditExitCode([check([], { error: 'net::ERR_NAME_NOT_RESOLVED' }), check([], { error: 'Timeout' })]), 1);
  assert.equal(auditExitCode([]), 1);
});

/* ---------- Lighthouse ---------- */

test('строка Lighthouse: баллы из 100, LCP в секундах, TBT в миллисекундах', () => {
  const lhr = {
    categories: { performance: { score: 0.92 }, accessibility: { score: 1 }, 'best-practices': { score: 0.96 }, seo: { score: 1 } },
    audits: {
      'largest-contentful-paint': { numericValue: 2712 },
      'total-blocking-time': { numericValue: 231.4 },
      'cumulative-layout-shift': { numericValue: 0.0123 },
    },
  };
  assert.deepEqual(lighthouseRow(lhr), { performance: 92, accessibility: 100, bestPractices: 96, seo: 100, lcp: '2,7 с', tbt: '231 мс', cls: '0,01' });
  assert.deepEqual(lighthouseRow({ categories: {}, audits: {} }), { performance: '—', accessibility: '—', bestPractices: '—', seo: '—', lcp: '—', tbt: '—', cls: '—' });
});

/* ---------- сводка ---------- */

const BASE = 'https://gustav-08.github.io/Novell/';
const DATE = new Date('2026-12-07T03:25:00Z');

test('сводка: без серьёзных нарушений — так и сказано, мелкие перечислены по правилам', () => {
  const md = formatSummary({
    base: BASE, date: DATE, axeVersion: '4.14.1',
    checks: [check(['moderate']), { ...check(['moderate']), viewport: 'desktop', mode: 'lite' }],
    lighthouse: [],
  });
  assert.match(md, /^# Аудит сайта/m);
  assert.ok(md.includes(BASE));
  assert.match(md, /Серьёзных нарушений доступности нет/);
  assert.match(md, /\| \[rule-0\]\(https:\/\/example\.org\/\) \| moderate \| 2 \|/);
  assert.match(md, /Главная — телефон, «Стандарт»/);
  assert.match(md, /Главная — компьютер, «Лайт»/);
});

test('сводка: серьёзные нарушения — первыми и с пометкой, страницы с ошибками и Lighthouse — отдельно', () => {
  const md = formatSummary({
    base: BASE, date: DATE, axeVersion: '4.14.1',
    checks: [
      check(['minor', 'critical']),
      { ...check([]), route: { name: 'map', title: 'Карта' }, error: 'Timeout 30000ms exceeded' },
      { ...check([]), pageErrors: ['TypeError: x is undefined'] },
    ],
    lighthouse: [
      { page: { name: 'home', title: 'Главная' }, row: { performance: 92, accessibility: 100, bestPractices: 100, seo: 100, lcp: '2,7 с', tbt: '230 мс', cls: '0' } },
      { page: { name: 'map', title: 'Карта' }, error: 'Lighthouse не смог открыть страницу' },
    ],
  });
  assert.match(md, /❌ Серьёзные нарушения доступности: 1/);
  assert.ok(md.indexOf('rule-1') < md.indexOf('rule-0'), 'critical выше minor');
  assert.match(md, /Карта — телефон, «Стандарт»: не открылась — Timeout 30000ms exceeded/);
  assert.match(md, /TypeError: x is undefined/);
  assert.match(md, /\| Главная \| 92 \| 100 \| 100 \| 100 \| 2,7 с \| 230 мс \| 0 \|/);
  assert.match(md, /\| Карта \| Lighthouse не смог открыть страницу/);
});

test('сводка: «где» — не больше четырёх мест, остальное числом', () => {
  const checks = ['phone', 'desktop'].flatMap((viewport) => ['standard', 'lite'].flatMap((mode) => ['home', 'read', 'map'].map((name) => ({
    ...check(['serious']), route: { name, title: name }, viewport, mode,
  }))));
  const md = formatSummary({ base: BASE, date: DATE, axeVersion: '4.14.1', checks, lighthouse: [] });
  assert.match(md, /\| 12 \| .* и ещё 8 \|/);
});

test('сводка: ни одна страница не открылась — не «нарушений нет», а предупреждение', () => {
  const md = formatSummary({ base: BASE, date: DATE, checks: [check([], { error: 'net::ERR_NAME_NOT_RESOLVED' })], lighthouse: [] });
  assert.doesNotMatch(md, /✅/);
  assert.doesNotMatch(md, /Нарушений не найдено/, 'проверки не было — и «не найдено» не пишем');
  assert.match(md, /Ни одна страница не открылась — доступность не проверена/);
});

test('сводка: часть страниц не открылась — их число рядом с итогом', () => {
  const md = formatSummary({ base: BASE, date: DATE, checks: [check([]), check([], { error: 'Timeout' })], lighthouse: [] });
  assert.match(md, /✅ Серьёзных нарушений доступности нет \(serious\/critical\)\. Не открылись: 1 — см\. «Ошибки страниц»\./);
});

test('сводка: страницы для поисковиков — без режима «Стандарт»/«Лайт», отдельно в числе проверок', () => {
  const staticCheck = { ...check(['moderate']), route: { name: 'static-chapter', title: 'Глава 1 (страница для поисковиков)', static: true }, mode: null };
  const md = formatSummary({ base: BASE, date: DATE, checks: [check([]), { ...check([]), viewport: 'desktop' }, staticCheck], lighthouse: [] });
  assert.match(md, /\| Глава 1 \(страница для поисковиков\) — телефон \|/);
  assert.match(md, /Проверок: 3 — страниц 1 × телефон и компьютер × «Стандарт» и «Лайт», страниц для поисковиков 1 × телефон и компьютер\./);
});

test('сводка: без страниц для поисковиков — строка о проверках прежняя', () => {
  const md = formatSummary({ base: BASE, date: DATE, checks: [check([])], lighthouse: [] });
  assert.match(md, /Проверок: 1 — страниц 1 × телефон и компьютер × «Стандарт» и «Лайт»\.\n/);
});
