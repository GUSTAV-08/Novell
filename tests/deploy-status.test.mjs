import test from 'node:test';
import assert from 'node:assert/strict';
import { deployStatus, isOnSite } from '../src/lib/deploy-status.js';

const TZ = 'Asia/Yekaterinburg'; // UTC+5
const now = Date.parse('2026-12-03T13:30:00Z'); // 18:30 по часам автора
const deploy = { sha: 'aaa111', at: '2026-12-03T13:04:00Z' }; // 18:04
const status = (over) => deployStatus({ deploy, headSha: 'aaa111', headTime: Date.parse('2026-12-03T13:00:00Z'), now, onSite: true, timeZone: TZ, ...over });

test('выкладка: админка не на адресе сайта или запрос не удался — нет данных', () => {
  const local = status({ onSite: false });
  assert.equal(local.kind, 'unknown');
  assert.match(local.text, /^Нет данных о выкладке: админка открыта не на адресе сайта/);
  const failed = status({ deploy: undefined });
  assert.equal(failed.kind, 'unknown');
  assert.match(failed.text, /^Не удалось узнать/);
  assert.equal(status({ deploy: { at: 'вчера' } }).kind, 'unknown', 'deploy.json без sha');
});

test('выкладка: deploy.json нет (404) — сайт выкладывается напрямую из ветки', () => {
  const s = status({ deploy: null });
  assert.equal(s.kind, 'branch');
  assert.match(s.text, /^Сайт пока выкладывается напрямую из ветки — расписание глав и арты из Safari сами не выйдут\./);
  assert.match(s.text, /Settings → Pages → Build and deployment → Source/);
  // Прежняя выкладка из ветки уже числится за текущим коммитом: расписание само не перевыложит сайт,
  // и без первого запуска эта надпись висела бы и после переключения
  assert.match(s.text, /Уже переключили\? Запустите первую выкладку: Actions → «Сайт» → Run workflow/);
});

test('выкладка: выложен последний коммит — через GitHub Actions, с датой', () => {
  const s = status();
  assert.equal(s.kind, 'actions');
  assert.equal(s.text, 'Сайт выкладывается через GitHub Actions. Последняя выкладка — 3 дек., 18:04.');
  // main новее, но коммиту меньше 10 минут — ещё выкладывается
  const soon = status({ headSha: 'bbb222', headTime: now - 9 * 60000 });
  assert.equal(soon.kind, 'actions');
  assert.match(soon.text, /Свежие правки выкладываются — обычно 1–3 минуты\.$/);
  // не удалось узнать последний коммит — показываем то, что знаем
  assert.equal(status({ headSha: undefined, headTime: undefined }).kind, 'actions');
});

test('выкладка: main новее выложенного дольше 10 минут — правки ещё не на сайте', () => {
  const s = status({ headSha: 'bbb222', headTime: now - 11 * 60000 });
  assert.equal(s.kind, 'behind');
  assert.equal(s.text, 'Последние правки ещё не на сайте: последняя выкладка — 3 дек., 18:04, а изменения в main — 3 дек., 18:19. Что случилось — на вкладке Actions.');
});

test('админка открыта на адресе сайта', () => {
  const url = 'https://gustav-08.github.io/Novell/';
  assert.equal(isOnSite('https://gustav-08.github.io/Novell/#/admin', url), true);
  assert.equal(isOnSite('https://gustav-08.github.io/Novell/index.html#/admin', url), true);
  assert.equal(isOnSite('https://gustav-08.github.io/Novell#/admin', url), true);
  assert.equal(isOnSite('http://localhost:8080/#/admin', url), false);
  assert.equal(isOnSite('https://gustav-08.github.io/Other/#/admin', url), false);
  assert.equal(isOnSite('https://gustav-08.github.io/Novell/#/admin', ''), false);
});
