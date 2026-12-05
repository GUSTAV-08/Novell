import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GENERATED_PATHS, SITE_EXCLUDE, commitMessage, deployDecision, shouldFail, isSiteFile, processedImages, runAttempts,
} from '../tools/lib/ci.mjs';

const chapter = (id, title, publishedAt) => ({ id, label: `Глава ${id}`, title, ...(publishedAt ? { publishedAt } : {}) });
const book = (...chapters) => ({ volumes: [{ number: 1, title: 'Том I', chapters }] });
const BEFORE = book(chapter('73', 'Буря'));

test('сообщение коммита: глава вышла по расписанию', () => {
  const after = book(chapter('73', 'Буря'), chapter('74', 'Тайна', '2026-12-11T18:00+05:00'));
  assert.equal(commitMessage({ beforeBook: BEFORE, afterBook: after, images: [] }), 'Публикация по расписанию: Глава 74. Тайна');
});

test('сообщение коммита: две главы и обработанный арт', () => {
  const after = book(chapter('73', 'Буря'), chapter('74', 'Тайна', '2026-12-11T18:00+05:00'), chapter('75', 'Лёд', '2026-12-11T18:00Z'));
  assert.equal(
    commitMessage({ beforeBook: BEFORE, afterBook: after, images: ['scenes/x'] }),
    'Публикация по расписанию: Глава 74. Тайна; Глава 75. Лёд · Картинки: обработан арт scenes/x',
  );
});

test('сообщение коммита: несколько артов; иначе — обновлены индексы', () => {
  assert.equal(commitMessage({ beforeBook: BEFORE, afterBook: BEFORE, images: ['a', 'b', 'c'] }), 'Картинки: обработано артов: 3');
  assert.equal(commitMessage({ beforeBook: BEFORE, afterBook: BEFORE, images: [] }), 'Автосборка: обновлены индексы');
  const dateOnly = book(chapter('73', 'Буря'), chapter('74', 'Тайна', '2026-12-11'));
  assert.equal(commitMessage({ beforeBook: BEFORE, afterBook: dateOnly, images: [] }), 'Автосборка: обновлены индексы', 'без времени — не расписание');
  assert.equal(commitMessage({ beforeBook: null, afterBook: BEFORE, images: [] }), 'Автосборка: обновлены индексы', 'первая сборка');
});

test('сообщение коммита: анонс главы; вышедшая по расписанию не повторяется; первый запуск', () => {
  const after = book(chapter('73', 'Буря'), chapter('74', 'Тайна'));
  assert.equal(commitMessage({ beforeBook: after, afterBook: after, announced: ['1/74'] }), 'Анонс: Глава 74. Тайна');
  assert.equal(commitMessage({ beforeBook: after, afterBook: after, announced: ['1/73', '1/74'], images: ['scenes/x'] }), 'Анонс: Глава 73. Буря; Глава 74. Тайна · Картинки: обработан арт scenes/x');
  const scheduled = book(chapter('73', 'Буря'), chapter('74', 'Тайна', '2026-12-11T18:00+05:00'));
  assert.equal(commitMessage({ beforeBook: BEFORE, afterBook: scheduled, announced: ['1/74'] }), 'Публикация по расписанию: Глава 74. Тайна');
  assert.equal(commitMessage({ beforeBook: after, afterBook: after, initialAnnounced: 73 }), 'Анонсы: запомнены вышедшие главы (73)');
});

test('обработанные арты: новые и с другим отпечатком', () => {
  const before = { a: { fp: '1' }, b: { fp: '2' }, gone: { fp: '3' } };
  const after = { a: { fp: '1', og: true }, b: { fp: 'X' }, fresh: { fp: '5' } };
  assert.deepEqual(processedImages(before, after), ['b', 'fresh']);
  assert.deepEqual(processedImages(null, { a: { fp: '1' } }), ['a']);
});

test('выкладка: сайт ещё выкладывается из ветки — не выкладывать и подсказать, как переключить', () => {
  const decision = deployDecision({ event: 'push', committed: true, buildType: 'legacy', headDeployed: false });
  assert.equal(decision.deploy, false);
  assert.match(decision.note, /Settings → Pages/);
  assert.match(decision.note, /GitHub Actions/);
});

test('выкладка: push и ручной запуск выкладывают всегда', () => {
  for (const event of ['push', 'workflow_dispatch']) {
    assert.equal(deployDecision({ event, committed: false, buildType: 'workflow', headDeployed: true }).deploy, true, event);
  }
  assert.equal(deployDecision({ event: 'push', committed: false, buildType: null, headDeployed: null }).deploy, true, 'источник не узнали — пробуем');
});

test('выкладка по расписанию: был коммит или текущий main ещё ни разу не выкладывался', () => {
  const decide = (committed, headDeployed) => deployDecision({ event: 'schedule', committed, buildType: 'workflow', headDeployed }).deploy;
  assert.equal(decide(true, true), true);
  assert.equal(decide(false, false), true, 'ожидавший запуск заменился более новым — доделываем');
  assert.equal(decide(false, true), false, 'сорвавшуюся выкладку не повторяем каждые 15 минут');
  assert.equal(decide(false, null), false, 'не узнали — не выкладываем зря');
});

test('ошибка роняет запуск по push и вручную, но не по расписанию (письмо — одно на проблему)', () => {
  assert.equal(shouldFail({ event: 'schedule' }), false);
  assert.equal(shouldFail({ event: 'push' }), true);
  assert.equal(shouldFail({ event: 'workflow_dispatch' }), true);
});

test('файлы сайта: без оригиналов артов, инструментов и служебного', () => {
  for (const file of ['index.html', 'assets/img/x.webp', 'content/book/vol-1/001-a.md', 'src/main.js', 'data/book.json']) assert.equal(isSiteFile(file), true, file);
  for (const file of ['art/x.jpg', 'tools/build.mjs', '.github/workflows/site.yml', 'node_modules/sharp/a.js', 'tests/a.test.mjs', 'docs/HANDOFF.md', '_site/index.html', '.git/HEAD']) {
    assert.equal(isSiteFile(file), false, file);
  }
  assert.ok(SITE_EXCLUDE.includes('art'));
});

test('бот коммитит только сгенерированное — никогда content/', () => {
  assert.ok(GENERATED_PATHS.every((p) => !p.startsWith('content')));
  assert.ok(GENERATED_PATHS.every(isSiteFile), 'всё сгенерированное попадает на сайт');
  for (const p of ['data', 's', 'sitemap.xml', 'feed.xml', 'robots.txt', 'assets/img', 'assets/og']) assert.ok(GENERATED_PATHS.includes(p), p);
});

/* ---------- попытки автосборки ---------- */

const outcomes = (...list) => {
  const queue = [...list];
  return async () => {
    const next = queue.shift();
    if (next instanceof Error) throw next;
    return next;
  };
};

test('попытки: push не прошёл (в main новые коммиты) — свежий main и заново, не больше трёх раз', async () => {
  const retries = [];
  const failed = [];
  const ok = await runAttempts(outcomes({ pushFailed: true, detail: 'гонка' }, { committed: true }), {
    onPushFailed: (n, outcome) => failed.push([n, outcome.detail]),
    beforeRetry: () => retries.push('fetch+reset'),
  });
  assert.deepEqual(ok, { committed: true });
  assert.deepEqual(failed, [[1, 'гонка']]);
  assert.deepEqual(retries, ['fetch+reset']);

  const retriesAll = [];
  const last = await runAttempts(outcomes(...Array(5).fill({ pushFailed: true, detail: 'гонка' })), { beforeRetry: () => retriesAll.push(1) });
  assert.equal(last.pushFailed, true);
  assert.equal(retriesAll.length, 2, 'после третьей неудачи main уже не сбрасываем');
});

test('попытки: сборка упала с исключением — ошибка в отчёт, а не падение скрипта (иначе письмо каждые 15 минут)', async () => {
  const crash = new TypeError('(target.relations ?? []).some is not a function');
  const outcome = await runAttempts(outcomes(crash));
  assert.match(outcome.error, /relations/);
  assert.match(outcome.error, /content\//, 'подсказка, где искать');
});

test('попытки: не удалось взять свежий main перед повтором — тоже ошибка в отчёт', async () => {
  const outcome = await runAttempts(outcomes({ pushFailed: true, detail: 'гонка' }), {
    beforeRetry: () => { throw new Error('fatal: unable to access github.com'); },
  });
  assert.match(outcome.error, /unable to access/);
});
