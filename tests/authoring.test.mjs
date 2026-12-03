import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFrontMatter, stringifyFrontMatter } from '../src/lib/frontmatter.js';
import {
  chapterHeading, composeChapter, parseChapterFile, chapterFileName, composeArticle, parseArticleFile,
  cleanObject, uniqueId, gitBlobSha, nextChapterNumber, toPublishedAt, splitPublishedAt,
} from '../src/admin/authoring.js';

/* ---------- front matter ---------- */

test('front matter: запись и чтение дают те же данные', () => {
  const data = {
    title: "Фолиант шамана Аэнн'Таара",
    aliases: ['Фолиант шамана', 'Книга: шамана'],
    tags: [],
    sources: ['1/11', '1/13'],
    danger: '⚔⚔⚔',
    order: 5,
    draft: true,
    region: 'Север',
  };
  const text = stringifyFrontMatter(data, 'Текст статьи.\n');
  const parsed = parseFrontMatter(text);
  // пустой список tags не записывается
  assert.deepEqual(parsed.data, {
    title: "Фолиант шамана Аэнн'Таара",
    aliases: ['Фолиант шамана', 'Книга: шамана'],
    sources: ['1/11', '1/13'],
    danger: '⚔⚔⚔',
    order: 5,
    draft: true,
    region: 'Север',
  });
  assert.equal(parsed.body, 'Текст статьи.\n');
});

test('front matter: строки, похожие на числа, true или с двоеточием, берутся в кавычки', () => {
  const text = stringifyFrontMatter({ title: '1984', region: 'true', note: 'а: б', empty: '' }, '');
  assert.deepEqual(parseFrontMatter(text).data, { title: '1984', region: 'true', note: 'а: б' });
});

test('front matter: без данных — только текст', () => {
  assert.equal(stringifyFrontMatter({}, 'Текст\n'), 'Текст\n');
});

test('front matter: двойные кавычки внутри значения превращаются в «ёлочки»', () => {
  const text = stringifyFrontMatter({ title: 'Меч "Бальмунг" и \'арматура\'' }, '');
  assert.equal(parseFrontMatter(text).data.title, 'Меч «Бальмунг» и \'арматура\'');
});

/* ---------- главы ---------- */

test('заголовок главы по виду и номеру', () => {
  assert.equal(chapterHeading({ kind: 'chapter', number: 12, title: 'След взрослого' }), 'Глава 12. След взрослого');
  assert.equal(chapterHeading({ kind: 'prologue', number: 0, title: 'О Том, Кто Выжил' }), 'Пролог. О Том, Кто Выжил');
  assert.equal(chapterHeading({ kind: 'epilogue', number: 90, title: '' }), 'Эпилог');
  assert.equal(chapterHeading({ kind: 'chapter', number: 7, title: '' }), 'Глава 7');
});

test('файл главы: заголовок, текст и пометка черновика', () => {
  const text = composeChapter({ kind: 'chapter', number: 73, title: 'Новая', draft: true, text: 'Первый абзац.\r\n\r\nВторой.  ' });
  assert.equal(text, '---\ndraft: true\n---\n# Глава 73. Новая\n\nПервый абзац.\n\nВторой.\n');
  assert.deepEqual(parseChapterFile(text), { kind: 'chapter', number: 73, title: 'Новая', draft: true, publishedAt: '', text: 'Первый абзац.\n\nВторой.' });
});

test('разбор существующего пролога', () => {
  assert.deepEqual(parseChapterFile('# Пролог. О Том, Кто Выжил\n\nЯ не люблю истории.\n'), {
    kind: 'prologue', number: 0, title: 'О Том, Кто Выжил', draft: false, publishedAt: '', text: 'Я не люблю истории.',
  });
});

test('имя файла главы: номер с нулями и транслитерация', () => {
  assert.equal(chapterFileName(73, 'Возвращение командира'), '073-vozvrashchenie-komandira.md');
  assert.equal(chapterFileName(0, ''), '000.md');
  assert.equal(chapterFileName(120, 'Эпилог'), '120-epilog.md');
});

test('следующий номер главы в томе', () => {
  assert.equal(nextChapterNumber([{ id: '0' }, { id: '1' }, { id: '72' }]), 73);
  assert.equal(nextChapterNumber([{ id: '12a' }, { id: '12' }]), 13);
  assert.equal(nextChapterNumber([]), 1);
});

/* ---------- статьи Кодекса ---------- */

test('статья: поля в постоянном порядке, пустые опускаются', () => {
  const text = composeArticle({ order: 10, title: 'Лютоволк', region: 'Север', danger: '⚔⚔⚔', aliases: [], tags: ['звери'], draft: false }, 'Огромный волк.');
  assert.equal(text, '---\ntitle: Лютоволк\ntags: [звери]\nregion: Север\ndanger: "⚔⚔⚔"\norder: 10\n---\nОгромный волк.\n');
  assert.deepEqual(parseArticleFile(text), {
    data: { title: 'Лютоволк', tags: ['звери'], region: 'Север', danger: '⚔⚔⚔', order: 10 },
    body: 'Огромный волк.',
  });
});

/* ---------- данные ---------- */

test('очистка анкеты: пустые строки, списки и объекты удаляются, 0 остаётся', () => {
  assert.deepEqual(
    cleanObject({ name: 'Каэрн', role: '  ', aliases: ['', 'Волк'], stats: { race: '', age: '16' }, power: { magic: 0 }, combat: { style: '' }, relations: [{ id: '', relation: '' }] }),
    { name: 'Каэрн', aliases: ['Волк'], stats: { age: '16' }, power: { magic: 0 } },
  );
});

test('уникальный id: добавляется номер, если занят', () => {
  assert.equal(uniqueId('first-sea', new Set(['first-sea', 'first-sea-2'])), 'first-sea-3');
  assert.equal(uniqueId('new', new Set()), 'new');
});

test('git-хэш блоба совпадает с git hash-object', async () => {
  // printf 'hello\n' | git hash-object --stdin
  assert.equal(await gitBlobSha(new TextEncoder().encode('hello\n')), 'ce013625030ba8dba906f756967f9e9ca394464a');
  // printf 'Привет\n' | git hash-object --stdin
  assert.equal(await gitBlobSha(new TextEncoder().encode('Привет\n')), 'd84c480d1d14d0edc0467b13eceb8dd1fac8121b');
});

test('статья: при правке поля остаются в исходном порядке, опасность — в кавычках', () => {
  const source = '---\ntitle: Драконы\nregion: Повсеместно\ntags: [драконы]\ndanger: "Катастрофа"\n---\nТекст.\n';
  const { data, body } = parseArticleFile(source);
  assert.equal(composeArticle(data, body, { keyOrder: Object.keys(data) }), source);
});

test('файлы картинки: оригинал, ширины и карточка — без соседних id', async () => {
  const { imageFiles } = await import('../src/admin/imaging.js');
  const tree = [
    'art/scenes/first-sea.jpg', 'art/scenes/first-sea-2.png', 'assets/img/scenes/first-sea-400.webp',
    'assets/img/scenes/first-sea-1536.webp', 'assets/img/scenes/first-sea-2-400.webp', 'assets/og/scenes/first-sea.jpg',
    'assets/og/scenes/first-sea-2.jpg', 'content/gallery/gallery.json',
  ];
  assert.deepEqual(imageFiles('scenes/first-sea', tree), [
    'art/scenes/first-sea.jpg', 'assets/img/scenes/first-sea-400.webp', 'assets/img/scenes/first-sea-1536.webp', 'assets/og/scenes/first-sea.jpg',
  ]);
});

test('порядок полей анкеты: старые на своих местах, новые — по схеме', async () => {
  const { orderLike } = await import('../src/admin/authoring.js');
  const schema = {
    type: 'object',
    properties: { id: { type: 'string' }, name: { type: 'string' }, role: { type: 'string' }, stats: { type: 'object', properties: { race: { type: 'string' }, age: { type: 'string' } } }, summary: { type: 'string' }, skills: { type: 'array' } },
  };
  const original = { id: 'x', name: 'X', summary: 's', skills: [], stats: { age: '1' } };
  const edited = { stats: { race: 'эльф', age: '1' }, skills: [], summary: 's', name: 'X', id: 'x', role: 'Маг' };
  assert.deepEqual(Object.keys(orderLike(edited, original, schema)), ['id', 'name', 'role', 'summary', 'skills', 'stats']);
  assert.deepEqual(Object.keys(orderLike(edited, original, schema).stats), ['race', 'age']);
  assert.deepEqual(Object.keys(orderLike({ summary: 's', id: 'n', name: 'N' }, null, schema)), ['id', 'name', 'summary']);
});

test('файл главы: дата публикации в шапке', () => {
  const text = composeChapter({ kind: 'chapter', number: 74, title: 'Снег', publishedAt: '2026-12-03', text: 'Абзац.' });
  assert.equal(text, '---\npublishedAt: 2026-12-03\n---\n# Глава 74. Снег\n\nАбзац.\n');
  assert.equal(parseChapterFile(text).publishedAt, '2026-12-03');
  assert.equal(parseChapterFile('---\npublished: 2026-11-01\n---\n# Глава 1. А\n\nБ\n').publishedAt, '2026-11-01');
});

/* ---------- расписание: дата и время в форме главы ---------- */

test('дата и время из формы → publishedAt со смещением пояса автора', () => {
  assert.equal(toPublishedAt({ date: '2026-12-11', time: '18:00' }, -300), '2026-12-11T18:00+05:00');
  assert.equal(toPublishedAt({ date: '2026-12-11', time: '18:00' }, 0), '2026-12-11T18:00+00:00');
  assert.equal(toPublishedAt({ date: '2026-12-11', time: '18:00' }, 210), '2026-12-11T18:00-03:30');
  assert.equal(toPublishedAt({ date: '2026-12-11', time: '18:00:00' }, -300), '2026-12-11T18:00+05:00', 'секунды отбрасываются');
  assert.equal(toPublishedAt({ date: '2026-12-11', time: '' }, -300), '2026-12-11', 'без времени — только дата');
  assert.equal(toPublishedAt({ date: '', time: '18:00' }, -300), '', 'без даты — пусто');
});

test('publishedAt → дата и время в поясе автора, через полночь тоже', () => {
  assert.deepEqual(splitPublishedAt('2026-12-11T18:00+05:00', -300), { date: '2026-12-11', time: '18:00' });
  assert.deepEqual(splitPublishedAt('2026-12-11T01:30+05:00', 0), { date: '2026-12-10', time: '20:30' }, 'назад через полночь');
  assert.deepEqual(splitPublishedAt('2026-12-11T22:00-03:30', -300), { date: '2026-12-12', time: '06:30' }, 'вперёд через полночь');
  assert.deepEqual(splitPublishedAt('2026-12-11T18:30', -300), { date: '2026-12-11', time: '23:30' }, 'старый формат без смещения — UTC');
  assert.deepEqual(splitPublishedAt('2026-12-11', -300), { date: '2026-12-11', time: '' });
  assert.deepEqual(splitPublishedAt('', -300), { date: '', time: '' });
  assert.deepEqual(splitPublishedAt('мусор', -300), { date: '', time: '' });
  assert.equal(toPublishedAt(splitPublishedAt('2026-12-11T18:00+05:00', -300), -300), '2026-12-11T18:00+05:00', 'туда и обратно');
});
