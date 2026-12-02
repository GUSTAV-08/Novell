#!/usr/bin/env node
/**
 * Одноразовая миграция контента со старого сайта (freidra-project-основа/) в content/ и art/.
 *
 *   node tools/legacy/migrate.mjs            — перенести, не перезаписывая существующие файлы
 *   node tools/legacy/migrate.mjs --force    — перезаписать (ручные правки в content/ будут потеряны!)
 *
 * Скрипт оставлен в репозитории как документ: по нему видно, что и как было перенесено.
 * После переноса он сверяет текст книги построчно с оригиналом и падает, если что-то потерялось.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { parseChapterHeading, formatChapterHeading } from '../../src/lib/book.js';
import { slugify } from '../../src/lib/slug.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LEGACY = path.join(ROOT, 'freidra-project-основа');
const FORCE = process.argv.includes('--force');

const written = [];
const skipped = [];

function writeFile(relPath, content) {
  const abs = path.join(ROOT, relPath);
  if (fs.existsSync(abs) && !FORCE) {
    skipped.push(relPath);
    return;
  }
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  written.push(relPath);
}

function writeJson(relPath, data) {
  writeFile(relPath, `${JSON.stringify(data, null, 2)}\n`);
}

function copyFile(fromRel, toRel) {
  const to = path.join(ROOT, toRel);
  if (fs.existsSync(to) && !FORCE) {
    skipped.push(toRel);
    return;
  }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(path.join(LEGACY, fromRel), to);
  written.push(toRel);
}

/** Достаёт литерал `const NAME = …;` из старого JS-файла и вычисляет его в песочнице. */
function extractLiteral(file, name) {
  const source = fs.readFileSync(path.join(LEGACY, file), 'utf8');
  const start = source.indexOf(`const ${name} =`);
  if (start === -1) throw new Error(`${name} не найден в ${file}`);
  const open = source.slice(start).search(/[[{]/) + start;
  const pairs = { '[': ']', '{': '}' };
  const stack = [];
  let quote = null;
  for (let i = open; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch;
    else if (ch === '/' && source[i + 1] === '/') i = source.indexOf('\n', i);
    else if (pairs[ch]) stack.push(pairs[ch]);
    else if (ch === stack.at(-1)) {
      stack.pop();
      if (stack.length === 0) return vm.runInNewContext(`(${source.slice(open, i + 1)})`);
    }
  }
  throw new Error(`Не удалось найти конец ${name} в ${file}`);
}

/* ------------------------------------------------------------------ */
/* 1. Галерея: старые подписи → content/gallery/gallery.json            */
/* ------------------------------------------------------------------ */

// Старый путь к файлу → новый id изображения в art/ (без расширения).
const ART = {
  'assets/images/gallery/иггдрасиль.jpeg': { id: 'covers/yggdrasil-sunset', from: 'assets/images/gallery/иггдрасиль.jpeg' },
  'assets/images/gallery/draynord (2).jpeg': { id: 'characters/draynord-sheet-1', from: 'assets/images/characters/draynord (2).jpeg' },
  'assets/images/gallery/draynord (3).jpeg': { id: 'characters/draynord-sheet-2', from: 'assets/images/characters/draynord (3).jpeg' },
  'assets/images/gallery/draynord.jpeg': { id: 'characters/draynord-portrait', from: 'assets/images/characters/draynord.jpeg' },
  'assets/images/gallery/map-2.png': { id: 'map/general', from: null },
  'assets/images/gallery/sea1.jpeg': { id: 'scenes/first-sea', from: 'assets/images/gallery/sea1.jpeg' },
  'assets/images/gallery/family.jpeg': { id: 'scenes/birth-of-legend', from: 'assets/images/gallery/family.jpeg' },
  'assets/images/gallery/elvira.jpeg': { id: 'characters/elvira-sheet', from: 'assets/images/gallery/elvira.jpeg' },
  'assets/images/gallery/shion.jpeg': { id: 'characters/shion-sheet', from: 'assets/images/gallery/shion.jpeg' },
  'assets/images/gallery/kaern (2).jpeg': { id: 'characters/kaern-sheet-2', from: 'assets/images/characters/kaern (2).jpeg' },
};
// Изображения, которых нет в старой галерее, но которые используются на сайте.
const EXTRA_ART = [
  { id: 'characters/kaern-sheet-1', from: 'assets/images/characters/kaern.jpeg' },
  { id: 'ui/mountains', from: 'assets/images/mountains.png' },
];

// Порядок и id элементов галереи совпадают с порядком в старом js/gallery.js.
const GALLERY_META = [
  { id: 'yggdrasil-sunset', kind: 'cover', volume: 1 },
  { id: 'draynord-concept', kind: 'concept', characters: ['draynord'] },
  { id: 'draynord-concept-2', kind: 'concept', characters: ['draynord'] },
  { id: 'draynord-portrait', kind: 'concept', characters: ['draynord'] },
  { id: 'freydr-map', kind: 'map' },
  { id: 'rebirth', kind: 'scene', volume: 1, chapter: 0 },
  { id: 'father-axe', kind: 'concept', volume: 1, chapter: 1, characters: ['draynord'] },
  { id: 'first-sea', kind: 'scene', volume: 1, chapter: 3 },
  { id: 'birth-of-legend', kind: 'scene', volume: 1, chapter: 1, characters: ['draynord'] },
  { id: 'dwarven-axe-forging', kind: 'concept' },
  { id: 'imperial-fortress', kind: 'location' },
  { id: 'squad-camp', kind: 'scene', characters: ['draynord'] },
  { id: 'elvira', kind: 'character', characters: ['elvira'] },
  { id: 'shion', kind: 'character', characters: ['shion'] },
  { id: 'kaern', kind: 'character', characters: ['kaern'] },
  { id: 'volume-1-finale', kind: 'scene', volume: 1 },
];

function migrateGallery() {
  const legacy = extractLiteral('js/gallery.js', 'GALLERY_ITEMS');
  if (legacy.length !== GALLERY_META.length) {
    throw new Error(`В старой галерее ${legacy.length} элементов, ожидалось ${GALLERY_META.length}`);
  }
  const items = legacy.map((old, i) => {
    const meta = GALLERY_META[i];
    const [rawLabel, ...rest] = old.caption.split('•');
    const label = rawLabel.trim().replace(/^Kарта$/, 'Карта'); // латинская K в «Kарта» → кириллическая
    const title = rest.join('•').replace(/\s+/g, ' ').trim();
    const art = ART[old.src];
    const item = { id: meta.id, title, label, kind: meta.kind };
    if (art) item.image = art.id;
    else item.planned = true; // в старом файле путь был пустым: «сюда можно добавить арт»
    if (meta.volume !== undefined) item.volume = meta.volume;
    if (meta.chapter !== undefined) item.chapter = meta.chapter;
    if (meta.characters) item.characters = meta.characters;
    return item;
  });
  writeJson('content/gallery/gallery.json', {
    $comment: 'Галерея. planned: true — заготовка без картинки (на сайте не показывается). Подробности в README.',
    items,
  });

  for (const { id, from } of [...Object.values(ART), ...EXTRA_ART]) {
    if (from) copyFile(from, `art/${id}${path.extname(from).replace('.jpeg', '.jpg')}`);
  }
  return items;
}

/* ------------------------------------------------------------------ */
/* 2. Книга: book.txt → content/book/vol-1/NNN-slug.md                  */
/* ------------------------------------------------------------------ */

// Встроенные в текст <img> → иллюстрации по id галереи.
const INLINE_IMAGES = {
  'assets/images/gallery/family.jpeg': 'birth-of-legend',
  'assets/images/gallery/sea1.jpeg': 'first-sea',
};
const IMG_TAG = /^<img\s+src="([^"]+)"\s+alt="([^"]*)"\s*\/?>$/;

function shortSlug(title) {
  const slug = slugify(title);
  if (slug.length <= 48) return slug;
  return slug.slice(0, 48).replace(/-[^-]*$/, '');
}

function migrateBook() {
  const raw = fs.readFileSync(path.join(LEGACY, 'book.txt'), 'utf8').replace(/^﻿/, '');
  const lines = raw.split('\n');
  const chapters = [];
  for (const line of lines) {
    if (/^\s*#/.test(line)) chapters.push({ heading: parseChapterHeading(line), source: line, lines: [] });
    else if (chapters.length) chapters.at(-1).lines.push(line);
    else if (line.trim()) throw new Error(`Текст до первого заголовка: «${line}»`);
  }

  // Номера должны идти подряд: 0 (пролог), 1, 2, …
  chapters.forEach((ch, i) => {
    if (ch.heading.number !== i) throw new Error(`Ожидалась глава ${i}, а найдено: «${ch.source}»`);
  });

  const report = [];
  for (const ch of chapters) {
    const { heading } = ch;
    const normalized = `# ${formatChapterHeading(heading)}`;
    const body = [];
    for (const line of ch.lines) {
      const text = line.trim();
      if (!text) continue;
      const img = IMG_TAG.exec(text);
      if (img) {
        const ref = INLINE_IMAGES[img[1]];
        if (!ref) throw new Error(`Неизвестная иллюстрация в тексте: ${img[1]}`);
        body.push(`![[${ref}]]`);
      } else {
        body.push(text);
      }
    }
    const prefix = String(heading.number).padStart(3, '0');
    const slug = heading.kind === 'prologue' ? 'prolog' : shortSlug(heading.title);
    const file = `content/book/vol-1/${prefix}${slug ? `-${slug}` : ''}.md`;
    writeFile(file, `${normalized}\n\n${body.join('\n\n')}\n`);
    report.push({ file, source: ch.source.replace(/^﻿/, '').trim(), normalized, paragraphs: body.length });
  }

  writeJson('content/book/vol-1/volume.json', {
    number: 1,
    title: 'Том I',
    status: 'ongoing',
    cover: 'covers/yggdrasil-sunset',
  });

  verifyBook(lines);
  return report;
}

/** Сверка: каждая непустая строка оригинала (кроме заголовков) должна оказаться в главах в том же порядке. */
function verifyBook(originalLines) {
  const expected = originalLines
    .filter((line) => !/^\s*#/.test(line))
    .map((line) => line.trim())
    .filter(Boolean);

  const reverseImages = Object.fromEntries(Object.entries(INLINE_IMAGES).map(([src, id]) => [id, src]));
  const dir = path.join(ROOT, 'content/book/vol-1');
  const actual = fs.readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split('\n'))
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('# '))
    .map((line) => {
      const ref = /^!\[\[([^\]]+)\]\]$/.exec(line);
      return ref ? `<img src="${reverseImages[ref[1]]}" alt="Иллюстрация">` : line;
    });

  const total = Math.max(expected.length, actual.length);
  for (let i = 0; i < total; i += 1) {
    if (expected[i] !== actual[i]) {
      throw new Error(`Сверка книги: расхождение в строке ${i + 1}:\n  было:  ${expected[i]}\n  стало: ${actual[i]}`);
    }
  }
  console.log(`✓ Сверка книги: ${expected.length} непустых строк перенесены без изменений.`);
}

/* ------------------------------------------------------------------ */
/* 3. Энциклопедия: js/encyclopedia.js → content/codex/<категория>/*.md */
/* ------------------------------------------------------------------ */

const CODEX_CATEGORIES = {
  'География': { id: 'geography' },
  'Разумные расы': { id: 'races' },
  'Существа Севера': { id: 'bestiary', region: 'Север' },
  'Существа Центра': { id: 'bestiary', region: 'Центральные земли' },
  'Существа Юга': { id: 'bestiary', region: 'Юг' },
  'Существа Юго-Запада': { id: 'bestiary', region: 'Юго-Запад' },
  'Всеобщие существа': { id: 'bestiary', region: 'Повсеместно' },
  'Мифы': { id: 'myths' },
  'Артефакты': { id: 'artifacts' },
  'История': { id: 'history' },
};

// Заглушки из старого файла: переносим, но скрываем с сайта, пока автор их не заполнит.
const PLACEHOLDER_TEXTS = new Set(['Описание артефакта.', 'Историческая справка.']);

function yamlString(value) {
  return /[:#[\]{},"'|>&*!%@`]/.test(value) || /^\s|\s$/.test(value) ? JSON.stringify(value) : value;
}

function migrateCodex() {
  const legacy = extractLiteral('js/encyclopedia.js', 'ENCYCLOPEDIA');
  const counters = {};
  const report = [];
  for (const [legacyCategory, entries] of Object.entries(legacy)) {
    const mapping = CODEX_CATEGORIES[legacyCategory];
    if (!mapping) throw new Error(`Нет соответствия для категории «${legacyCategory}»`);
    for (const entry of entries) {
      counters[mapping.id] = (counters[mapping.id] ?? 0) + 10;
      let text = entry.text.trim();
      let danger = null;
      const dangerMatch = /\s*Опасность:\s*(.+?)\.?\s*$/.exec(text);
      if (dangerMatch && mapping.id === 'bestiary') {
        danger = dangerMatch[1].trim();
        text = text.slice(0, dangerMatch.index).trim();
      }
      const draft = PLACEHOLDER_TEXTS.has(text);
      const front = [`title: ${yamlString(entry.title)}`];
      if (mapping.region) front.push(`region: ${mapping.region}`);
      if (danger) front.push(`danger: ${JSON.stringify(danger)}`);
      front.push(`order: ${counters[mapping.id]}`);
      if (draft) front.push('draft: true');
      const id = slugify(entry.title);
      const file = `content/codex/${mapping.id}/${id}.md`;
      writeFile(file, `---\n${front.join('\n')}\n---\n${text}\n`);
      report.push({ file, legacyCategory, title: entry.title, danger, draft });
    }
  }
  return report;
}

/* ------------------------------------------------------------------ */
/* 4. Карта: 7 слоёв из js/world.js                                     */
/* ------------------------------------------------------------------ */

const MAP_LAYER_IDS = ['political', 'general', 'physical', 'provinces', 'simple', 'climate', 'military'];

function migrateMap() {
  const names = extractLiteral('js/world.js', 'MAP_NAMES');
  if (names.length !== MAP_LAYER_IDS.length) throw new Error('Неожиданное число слоёв карты');
  const layers = names.map((name, i) => ({ id: MAP_LAYER_IDS[i], name, image: `map/${MAP_LAYER_IDS[i]}` }));
  writeJson('content/map/map.json', {
    $comment: 'Слои карты. image — растровый слой из art/map/, svg — путь к векторному слою (на будущее). Подробности в README.',
    title: 'Карта мира Фрейдра',
    defaultLayer: 'political',
    layers,
    markers: [],
  });
  names.forEach((_, i) => copyFile(`assets/map/map-${i + 1}.png`, `art/map/_original/map-${i + 1}.png`));
  return layers;
}

/* ------------------------------------------------------------------ */

const gallery = migrateGallery();
const book = migrateBook();
const codex = migrateCodex();
const map = migrateMap();

fs.mkdirSync(path.join(ROOT, 'tools/legacy'), { recursive: true });
fs.writeFileSync(
  path.join(ROOT, 'tools/legacy/migration-report.json'),
  `${JSON.stringify({ book, codex, gallery, map }, null, 2)}\n`,
);

console.log(`Глав: ${book.length}, статей кодекса: ${codex.length}, элементов галереи: ${gallery.length}, слоёв карты: ${map.length}`);
console.log(`Записано файлов: ${written.length}${skipped.length ? `, пропущено (уже существуют): ${skipped.length}` : ''}`);
