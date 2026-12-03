import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAll, committedNow, resolveNow } from '../tools/build.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('сборка реального контента проходит без ошибок', async () => {
  const result = await buildAll({ root: ROOT, write: false });
  assert.deepEqual(result.errors, []);

  const book = result.outputs['book.json'];
  assert.ok(book.volumes.length >= 1);
  assert.equal(book.volumes[0].title, 'Том I');
  // точные количества ломаются с каждой новой главой — проверяем «не меньше» и конкретные главы
  assert.ok(book.volumes[0].chapters.length >= 73, 'пролог + 72 главы, дальше только больше');
  assert.deepEqual(
    { id: book.volumes[0].chapters[0].id, label: book.volumes[0].chapters[0].label },
    { id: '0', label: 'Пролог' },
  );
  const ch11 = book.volumes[0].chapters.find((c) => c.id === '11');
  assert.equal(ch11.title, 'Энциклопедия мира');
  assert.ok(ch11.words > 1000);
  assert.ok(ch11.minutes >= 5);
  assert.match(ch11.hash, /^[0-9a-f]{8}$/);
  assert.deepEqual(book.volumes[0].chapters.find((c) => c.id === '1').figures, ['birth-of-legend']);
});

test('персонажи: индекс и обратные связи', async () => {
  const { outputs } = await buildAll({ root: ROOT, write: false });
  const ids = outputs['characters.json'].characters.map((c) => c.id).sort();
  for (const id of ['draynord', 'elvira', 'kaern', 'shion']) assert.ok(ids.includes(id), `есть персонаж ${id}`);
  const elvira = outputs['characters.json'].characters.find((c) => c.id === 'elvira');
  assert.equal(elvira.race, 'Высшая эльфийка');
  assert.equal(elvira.file, 'content/characters/elvira.json');
});

test('кодекс: черновики скрыты, опасность разобрана, источники подписаны', async () => {
  const { outputs } = await buildAll({ root: ROOT, write: false });
  const { articles, categories } = outputs['codex.json'];
  assert.ok(!articles.some((a) => a.title === 'Клинок Забытых Королей'), 'заглушка-черновик не публикуется');
  const wolf = articles.find((a) => a.id === 'lyutovolk');
  assert.deepEqual(wolf.danger, { raw: '⚔⚔⚔', level: 3, min: 3 });
  assert.equal(wolf.region, 'Север');
  const tome = articles.find((a) => a.id === 'foliant-shamana-aenn-taara');
  assert.deepEqual(tome.sources.map((s) => s.chapter), ['11', '13']);
  assert.equal(categories.find((c) => c.id === 'bestiary').count, articles.filter((a) => a.category === 'bestiary').length);
});

test('галерея публикует только элементы с картинками; карта — не меньше 7 слоёв', async () => {
  const { outputs } = await buildAll({ root: ROOT, write: false });
  const items = outputs['gallery.json'].items;
  assert.ok(items.length >= 10);
  assert.ok(items.every((item) => item.image));
  assert.equal(items.find((i) => i.id === 'first-sea').chapterTitle, 'Сердце Севера');
  assert.ok(outputs['map.json'].layers.length >= 7);
});

test('поисковый индекс охватывает персонажей, статьи и главы', async () => {
  const { outputs } = await buildAll({ root: ROOT, write: false });
  const docs = outputs['search.json'].docs;
  assert.ok(docs.some((d) => d.type === 'character' && d.id === 'shion'));
  assert.ok(docs.some((d) => d.type === 'codex' && d.id === 'nastavleniya-shamana'));
  assert.ok(docs.some((d) => d.type === 'chapter' && d.title.includes('Энциклопедия мира')));
});

test('версия сборки детерминирована', async () => {
  const a = await buildAll({ root: ROOT, write: false });
  const b = await buildAll({ root: ROOT, write: false });
  assert.equal(a.outputs['build.json'].version, b.outputs['build.json'].version);
});

test('«сейчас» для повторной сборки: до выхода ближайшей запланированной главы', () => {
  const book = JSON.stringify({ volumes: [], next: { volume: 1, id: '74', label: 'Глава 74', at: '2026-12-11T13:00:00.000Z' } });
  assert.equal(committedNow(book, Date.UTC(2026, 11, 20)), Date.UTC(2026, 11, 11, 13) - 1, 'срок прошёл, а данные старые — собираем как тогда');
  assert.equal(committedNow(book, Date.UTC(2026, 11, 1)), Date.UTC(2026, 11, 1));
  assert.equal(committedNow(JSON.stringify({ volumes: [] }), 1234), 1234);
});

test('время сборки из BUILD_NOW: ISO, committed или текущее; мусор — понятная ошибка', () => {
  assert.equal(resolveNow('2026-12-11T18:00+05:00', ROOT), Date.UTC(2026, 11, 11, 13));
  assert.ok(Math.abs(resolveNow(undefined, ROOT) - Date.now()) < 5000);
  assert.ok(Math.abs(resolveNow('', ROOT) - Date.now()) < 5000);
  assert.equal(typeof resolveNow('committed', ROOT), 'number');
  assert.throws(() => resolveNow('завтра', ROOT), /BUILD_NOW/);
});
