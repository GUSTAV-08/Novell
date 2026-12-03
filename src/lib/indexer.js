/**
 * Индексатор контента: content/** → data/*.json, страницы-превью для соцсетей (s/**.html),
 * sitemap.xml и блок Open Graph в index.html.
 *
 * Чистая функция без зависимостей: одна и та же сборка работает в Node (npm run build)
 * и в браузере (админка собирает индексы перед коммитом в GitHub), поэтому результат совпадает
 * байт в байт.
 *
 * Ошибки (битый JSON, неизвестная связь, повтор id…) — сборку публиковать нельзя.
 * Предупреждения (битая ссылка [[…]], нет картинки…) — только сообщения.
 */
import { parseFrontMatter } from './frontmatter.js';
import { parseBlocks, escapeHtml } from './markdown.js';
import { parseChapterHeading, WORDS_PER_MINUTE } from './book.js';
import { normalizeText } from './search.js';
import { createLinkResolver } from './links.js';
import {
  parseDanger, chapterIdFromFile, countWords, excerpt, linkCharacters, resolveSources, computeBacklinks,
} from './content.js';
import { normalizeRef } from './spoilers.js';
import { parsePublishDate, isScheduled } from './news.js';
import { isGoatCounterCode } from './analytics.js';

export { WORDS_PER_MINUTE };
export const TIERS = ['main', 'major', 'secondary', 'minor'];
export const CHARACTER_KEYS = new Set([
  '$schema', 'id', 'name', 'fullName', 'aliases', 'role', 'tier', 'teaser', 'quote', 'portrait', 'hero', 'images',
  'stats', 'appearance', 'combat', 'weapons', 'skills', 'summary', 'personality', 'traits', 'biography',
  'secrets', 'relations', 'power', 'timeline', 'trivia', 'firstAppearance', 'sheets',
]);
/** Карточки для соцсетей (assets/og/*.jpg) — стандартный размер превью ссылок. */
export const OG_CARD = { width: 1200, height: 630, root: 'assets/og/' };
const DESCRIPTION_LENGTH = 200;
const THEME_COLOR = '#0c1017';

/**
 * Короткий детерминированный хэш текста (8 шестнадцатеричных знаков) для сброса кэша.
 * Без crypto, чтобы Node и браузер давали одинаковый результат.
 */
export function hashText(text) {
  const s = String(text);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return ((h1 ^ h2) >>> 0).toString(16).padStart(8, '0');
}

const stripComment = ({ $comment, ...rest }) => rest;
const json = (value) => `${JSON.stringify(value)}\n`;

/* ------------------------------------------------------------------ */
/* Файлы в памяти                                                       */
/* ------------------------------------------------------------------ */

/** Содержимое папки: подпапки и файлы первого уровня (по ключам «путь → текст»). */
function listDir(ctx, rel) {
  const prefix = `${rel}/`;
  const dirs = new Set();
  const files = new Set();
  for (const key of ctx.files.keys()) {
    if (!key.startsWith(prefix)) continue;
    const rest = key.slice(prefix.length);
    const slash = rest.indexOf('/');
    if (slash === -1) files.add(rest);
    else dirs.add(rest.slice(0, slash));
  }
  return { dirs: [...dirs].sort(), files: [...files].sort() };
}

/** Файл JSON с объектом { … } внутри; иначе — ошибка с именем файла и null. */
function readJson(ctx, rel) {
  const text = ctx.files.get(rel);
  if (text === undefined) {
    ctx.errors.push(`${rel}: файл не найден`);
    return null;
  }
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    ctx.errors.push(`${rel}: не читается как JSON — ${error.message}`);
    return null;
  }
  if (!isObject(value)) {
    ctx.errors.push(`${rel}: внутри должен быть объект в фигурных скобках { … }`);
    return null;
  }
  return value;
}

/*
 * Форма JSON. Код сборки и сайта ждёт в этих полях списки и объекты; неверное поле — ошибка
 * с файлом и полем (публиковать нельзя), а не TypeError, который роняет сборку без объяснений.
 */
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Список из поля; нет поля (или null) — пустой список; не список — ошибка и пустой список. */
function expectArray(ctx, value, where, field) {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) return value;
  ctx.errors.push(`${where}: поле ${field} должно быть списком [ … ]`);
  return [];
}

/** Объект из поля; нет поля (или null) — пустой объект; не объект — ошибка и пустой объект. */
function expectObject(ctx, value, where, field) {
  if (value === undefined || value === null) return {};
  if (isObject(value)) return value;
  ctx.errors.push(`${where}: поле ${field} должно быть объектом { … }`);
  return {};
}

/** Элементы списка, которые должны быть объектами: остальные — ошибка «элемент N — не объект», и они пропускаются. */
function objectItems(ctx, list, where, field) {
  return list.filter((item, i) => {
    if (isObject(item)) return true;
    ctx.errors.push(`${where}: в списке ${field} элемент ${i + 1} — не объект { … }`);
    return false;
  });
}

/** Спойлеры ||sp:глава|…|| и поля unlockChapter: ссылка на главу должна читаться (45, «2/15», future). */
const REF_HINT = 'нужен номер главы (45), «том/глава» (2/15) или future';

function checkSpoilerRefs(ctx, text, where) {
  for (const match of String(text ?? '').matchAll(/\|\|sp:([^|]{1,30})\|/gi)) {
    if (!normalizeRef(match[1])) ctx.warnings.push(`${where}: в спойлере ||sp:${match[1]}|…|| непонятная глава «${match[1]}» — ${REF_HINT}`);
  }
}

function checkUnlockFields(ctx, value, where) {
  if (Array.isArray(value)) value.forEach((item) => checkUnlockFields(ctx, item, where));
  else if (value && typeof value === 'object') {
    for (const [key, inner] of Object.entries(value)) {
      if (key === 'unlockChapter' && !normalizeRef(inner)) ctx.warnings.push(`${where}: unlockChapter «${inner}» — ${REF_HINT}`);
      else checkUnlockFields(ctx, inner, where);
    }
  }
}

const ART_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'avif', 'tif', 'tiff'].flatMap((ext) => [ext, ext.toUpperCase()]);

function checkImage(ctx, id, where) {
  if (!id || !ctx.imageIds || ctx.imageIds.has(id)) return;
  // Оригинал уже в art/ (например, загружен из Safari), а лёгких версий ещё нет — их сделает автосборка
  const waiting = ART_EXTENSIONS.some((ext) => ctx.exists(`art/${id}.${ext}`));
  ctx.warnings.push(waiting
    ? `${where}: изображение «${id}» ещё не обработано — лёгкие версии сделает автосборка на GitHub (или запустите «npm run images»)`
    : `${where}: изображение «${id}» не найдено (нет в art/ или не запущен «npm run images»)`);
}

/* ------------------------------------------------------------------ */
/* Книга                                                                */
/* ------------------------------------------------------------------ */

function buildBook(ctx) {
  const volumes = [];
  const bodies = new Map();
  let next = null;
  let scheduledCount = 0;
  for (const dir of listDir(ctx, 'content/book').dirs) {
    const rel = `content/book/${dir}`;
    const meta = readJson(ctx, `${rel}/volume.json`);
    if (!meta) continue;
    if (!Number.isInteger(meta.number)) {
      ctx.errors.push(`${rel}/volume.json: поле number должно быть целым числом`);
      continue;
    }
    const chapters = [];
    const scheduledIds = new Set();
    for (const file of listDir(ctx, rel).files.filter((name) => name.endsWith('.md'))) {
      const id = chapterIdFromFile(file);
      if (id === null) {
        ctx.warnings.push(`${rel}/${file}: имя файла должно начинаться с номера (например 073-nazvanie.md) — файл пропущен`);
        continue;
      }
      const source = ctx.files.get(`${rel}/${file}`);
      const { data, body } = parseFrontMatter(source);
      if (data.draft === true && !ctx.drafts) continue;
      const blocks = parseBlocks(body);
      const h1 = blocks.find((b) => b.type === 'heading' && b.level === 1);
      if (!h1) ctx.warnings.push(`${rel}/${file}: нет заголовка «# Глава N. Название» в первой строке`);
      const heading = parseChapterHeading(h1?.text ?? '');
      if (heading.kind === 'other' && h1) ctx.warnings.push(`${rel}/${file}: заголовок «${h1.text}» не похож на «Глава N. Название»`);
      if (heading.kind === 'chapter' && !heading.title) ctx.warnings.push(`${rel}/${file}: у главы ${heading.number} нет названия`);
      if (chapters.some((c) => c.id === id) || scheduledIds.has(id)) ctx.errors.push(`${rel}: два файла с номером главы ${id}`);
      const words = countWords(blocks.filter((b) => b.type !== 'heading').map((b) => b.text ?? (b.lines ?? []).join(' ')).join(' '));
      // Дата публикации: для отметки «Новая» и RSS-ленты (published — тоже понимаем)
      const rawDate = data.publishedAt ?? data.published;
      let publishedAt = null;
      if (rawDate !== undefined && rawDate !== null && rawDate !== '') {
        if (parsePublishDate(rawDate)) publishedAt = String(rawDate).trim().replace(' ', 'T');
        else ctx.warnings.push(`${rel}/${file}: publishedAt «${rawDate}» — нужна дата вида 2026-12-03 (или 2026-12-03T18:00)`);
      }
      const label = typeof data.label === 'string' ? data.label : heading.label;
      // Запланированная глава проверяется как обычная, но до времени выхода не попадает ни в какие данные
      const scheduled = isScheduled({ publishedAt, draft: data.draft }, ctx.now);
      if (scheduled) {
        scheduledCount += 1;
        const at = parsePublishDate(publishedAt).toISOString();
        if (!next || at < next.at) next = { volume: meta.number, id, label, at };
      }
      if (scheduled && !ctx.drafts) {
        scheduledIds.add(id);
        checkSpoilerRefs(ctx, body, `${rel}/${file}`);
        continue;
      }
      chapters.push({
        id,
        label,
        title: typeof data.title === 'string' ? data.title : heading.title,
        file: `${rel}/${file}`,
        words,
        minutes: Math.max(1, Math.round(words / WORDS_PER_MINUTE)),
        hash: hashText(source),
        figures: blocks.filter((b) => b.type === 'figure' && b.ref).map((b) => b.ref),
        ...(publishedAt ? { publishedAt } : {}),
        ...(data.draft === true ? { draft: true } : {}),
        ...(scheduled ? { scheduled: true } : {}),
      });
      bodies.set(`${meta.number}/${id}`, body);
      checkSpoilerRefs(ctx, body, `${rel}/${file}`);
    }
    if (volumes.some((v) => v.number === meta.number)) ctx.errors.push(`Два тома с номером ${meta.number}`);
    volumes.push({
      id: dir,
      number: meta.number,
      title: meta.title ?? `Том ${meta.number}`,
      ...(meta.subtitle ? { subtitle: meta.subtitle } : {}),
      ...(meta.description ? { description: meta.description } : {}),
      status: meta.status ?? 'ongoing',
      ...(meta.cover ? { cover: meta.cover } : {}),
      words: chapters.reduce((sum, c) => sum + c.words, 0),
      chapters,
    });
  }
  volumes.sort((a, b) => a.number - b.number);
  return { book: { volumes, ...(next ? { next } : {}) }, bodies, scheduled: scheduledCount };
}

/* ------------------------------------------------------------------ */
/* Персонажи                                                            */
/* ------------------------------------------------------------------ */

// Форма анкеты (content/characters/_schema.json): списки, списки объектов и объекты
const CHARACTER_LISTS = ['aliases', 'images', 'weapons', 'skills', 'traits', 'secrets', 'relations', 'timeline', 'trivia', 'sheets'];
const CHARACTER_OBJECT_LISTS = new Set(['weapons', 'skills', 'relations', 'sheets']);
const CHARACTER_OBJECTS = ['stats', 'appearance', 'combat', 'power'];

/** Анкета в той форме, которую ждут сборка и сайт: неверные поля — ошибки, а в сборку идут исправленными. */
function characterShape(ctx, data, rel) {
  const out = { ...data };
  for (const field of CHARACTER_LISTS) {
    if (!(field in out)) continue;
    const list = expectArray(ctx, out[field], rel, field);
    out[field] = CHARACTER_OBJECT_LISTS.has(field) ? objectItems(ctx, list, rel, field) : list;
  }
  for (const field of CHARACTER_OBJECTS) {
    if (field in out) out[field] = expectObject(ctx, out[field], rel, field);
  }
  return out;
}

function buildCharacters(ctx) {
  const list = [];
  const files = listDir(ctx, 'content/characters').files.filter((name) => name.endsWith('.json') && !name.startsWith('_'));
  for (const file of files) {
    const rel = `content/characters/${file}`;
    const raw = readJson(ctx, rel);
    if (!raw) continue;
    if (typeof raw.id !== 'string' || !raw.id || typeof raw.name !== 'string' || !raw.name) {
      ctx.errors.push(`${rel}: обязательны поля id и name (текстом в кавычках)`);
      continue;
    }
    const data = characterShape(ctx, raw, rel);
    if (`${data.id}.json` !== file) ctx.errors.push(`${rel}: id «${data.id}» должен совпадать с именем файла`);
    for (const key of Object.keys(data)) {
      if (!CHARACTER_KEYS.has(key)) ctx.warnings.push(`${rel}: неизвестное поле «${key}» (опечатка?) — на сайте не покажется`);
    }
    if (data.tier && !TIERS.includes(data.tier)) ctx.warnings.push(`${rel}: tier должен быть одним из ${TIERS.join(', ')}`);
    for (const [key, value] of Object.entries(data.power ?? {})) {
      if (!Number.isInteger(value) || value < 0 || value > 10) ctx.errors.push(`${rel}: шкала силы «${key}» должна быть целым числом 0–10`);
    }
    checkUnlockFields(ctx, data, rel);
    checkImage(ctx, data.portrait, rel);
    checkImage(ctx, data.hero, rel);
    (data.images ?? []).forEach((id) => checkImage(ctx, id, rel));
    (data.sheets ?? []).forEach((sheet) => checkImage(ctx, sheet.image, rel));
    list.push({ ...data, _file: rel, _hash: hashText(JSON.stringify(raw)) });
  }

  const { characters, errors } = linkCharacters(list);
  ctx.errors.push(...errors);
  const tierRank = (c) => (TIERS.includes(c.tier) ? TIERS.indexOf(c.tier) : TIERS.length);
  characters.sort((a, b) => tierRank(a) - tierRank(b) || a.name.localeCompare(b.name, 'ru'));

  const index = characters.map((c) => ({
    id: c.id,
    name: c.name,
    ...(c.fullName ? { fullName: c.fullName } : {}),
    ...(c.aliases?.length ? { aliases: c.aliases } : {}),
    ...(c.role ? { role: c.role } : {}),
    tier: c.tier ?? 'minor',
    ...(c.teaser ? { teaser: c.teaser } : {}),
    ...(c.portrait ? { portrait: c.portrait } : {}),
    ...(c.stats?.race ? { race: c.stats.race } : {}),
    ...(c.stats?.faction ? { faction: c.stats.faction } : {}),
    ...(c.stats?.status ? { status: c.stats.status } : {}),
    relatedBy: c.relatedBy,
    file: c._file,
    hash: c._hash,
  }));
  return { index, full: characters };
}

/* ------------------------------------------------------------------ */
/* Кодекс                                                               */
/* ------------------------------------------------------------------ */

function buildCodex(ctx, book) {
  const CATEGORIES = 'content/codex/categories.json';
  const config = readJson(ctx, CATEGORIES);
  const categories = objectItems(ctx, expectArray(ctx, config?.categories, CATEGORIES, 'categories'), CATEGORIES, 'categories').map((c) => ({ ...c }));
  const known = new Set(categories.map((c) => c.id));
  const articles = [];
  const bodies = new Map();

  for (const dir of listDir(ctx, 'content/codex').dirs) {
    if (!known.has(dir)) {
      ctx.errors.push(`content/codex/${dir}: раздела «${dir}» нет в categories.json`);
      continue;
    }
    for (const file of listDir(ctx, `content/codex/${dir}`).files.filter((name) => name.endsWith('.md'))) {
      const rel = `content/codex/${dir}/${file}`;
      const source = ctx.files.get(rel);
      const { data, body } = parseFrontMatter(source);
      if (data.draft === true && !ctx.drafts) continue;
      const id = file.replace(/\.md$/, '');
      if (!/^[a-z0-9-]+$/.test(id)) ctx.errors.push(`${rel}: имя файла — только латиница, цифры и дефис`);
      if (!data.title) ctx.errors.push(`${rel}: нет title в шапке статьи`);
      const { sources, errors } = resolveSources(data.sources, book);
      errors.forEach((e) => ctx.errors.push(`${rel}: ${e}`));
      const unlock = data.unlockChapter === undefined ? null : normalizeRef(data.unlockChapter);
      if (data.unlockChapter !== undefined && !unlock) ctx.warnings.push(`${rel}: unlockChapter «${data.unlockChapter}» — ${REF_HINT}`);
      checkSpoilerRefs(ctx, body, rel);
      articles.push({
        id,
        category: dir,
        title: String(data.title ?? id),
        ...(Array.isArray(data.aliases) && data.aliases.length ? { aliases: data.aliases.map(String) } : {}),
        ...(Array.isArray(data.tags) && data.tags.length ? { tags: data.tags.map(String) } : {}),
        ...(data.region ? { region: String(data.region) } : {}),
        ...(data.danger !== undefined ? { danger: parseDanger(data.danger) } : {}),
        ...(data.image ? { image: String(data.image) } : {}),
        order: Number.isFinite(data.order) ? data.order : 1000,
        excerpt: excerpt(body),
        ...(sources.length ? { sources } : {}),
        ...(unlock ? { unlockChapter: unlock } : {}),
        file: rel,
        hash: hashText(source),
        ...(data.draft === true ? { draft: true } : {}),
      });
      bodies.set(`${dir}/${id}`, body);
      if (data.image) checkImage(ctx, String(data.image), rel);
    }
  }

  // Порядок как на сайте: раздел → подгруппа (регион) → order → название.
  const categoryIndex = new Map(categories.map((c, i) => [c.id, i]));
  const groupIndex = (article) => {
    const category = categories.find((c) => c.id === article.category);
    if (!category?.groupBy) return 0;
    const index = (category.groups ?? []).indexOf(article[category.groupBy]);
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };
  articles.sort((a, b) => categoryIndex.get(a.category) - categoryIndex.get(b.category)
    || groupIndex(a) - groupIndex(b)
    || a.order - b.order || a.title.localeCompare(b.title, 'ru'));

  for (const category of categories) {
    category.count = articles.filter((a) => a.category === category.id).length;
    if (category.groupBy) {
      const groups = new Set(category.groups ?? []);
      for (const article of articles.filter((a) => a.category === category.id)) {
        const group = article[category.groupBy];
        if (group && !groups.has(group)) ctx.warnings.push(`${article.file}: ${category.groupBy} «${group}» нет в списке groups раздела «${category.title}»`);
      }
    }
  }
  return { codex: { categories: categories.map(stripComment), articles }, bodies };
}

/* ------------------------------------------------------------------ */
/* Галерея и карта                                                      */
/* ------------------------------------------------------------------ */

function findChapter(book, volume, chapter) {
  const v = book.volumes.find((x) => x.number === Number(volume));
  return v?.chapters.find((c) => c.id === String(chapter)) ?? null;
}

function buildGallery(ctx, book) {
  const GALLERY = 'content/gallery/gallery.json';
  const data = readJson(ctx, GALLERY);
  const items = [];
  const ids = new Set();
  let planned = 0;
  for (const item of objectItems(ctx, expectArray(ctx, data?.items, GALLERY, 'items'), GALLERY, 'items')) {
    const where = `content/gallery/gallery.json → «${item.id}»`;
    if (!item.id) ctx.errors.push('content/gallery/gallery.json: у элемента нет id');
    if (ids.has(item.id)) ctx.errors.push(`${where}: повторяющийся id`);
    ids.add(item.id);
    if (item.planned) {
      planned += 1;
      continue;
    }
    if (!item.image) {
      ctx.errors.push(`${where}: нет image (или пометьте элемент planned: true)`);
      continue;
    }
    checkImage(ctx, item.image, where);
    const out = { ...item };
    if (item.volume !== undefined && item.chapter !== undefined) {
      const chapter = findChapter(book, item.volume, item.chapter);
      if (!chapter) ctx.warnings.push(`${where}: глава ${item.volume}/${item.chapter} не найдена`);
      else out.chapterTitle = chapter.title;
    }
    items.push(out);
  }
  return { items, planned };
}

function buildMap(ctx) {
  const MAP = 'content/map/map.json';
  const raw = readJson(ctx, MAP);
  if (!raw) return { layers: [] };
  const data = 'layers' in raw ? { ...raw, layers: objectItems(ctx, expectArray(ctx, raw.layers, MAP, 'layers'), MAP, 'layers') } : raw;
  const ids = new Set();
  for (const layer of data.layers ?? []) {
    const where = `content/map/map.json → слой «${layer.id}»`;
    if (ids.has(layer.id)) ctx.errors.push(`${where}: повторяющийся id`);
    ids.add(layer.id);
    if (!layer.image && !layer.svg) ctx.errors.push(`${where}: нужен image (растровый слой) или svg (векторный)`);
    if (layer.image) checkImage(ctx, layer.image, where);
    if (layer.svg && !ctx.exists(layer.svg)) ctx.errors.push(`${where}: файл ${layer.svg} не найден`);
  }
  if (data.defaultLayer && !ids.has(data.defaultLayer)) ctx.warnings.push(`content/map/map.json: defaultLayer «${data.defaultLayer}» не найден среди слоёв`);
  return stripComment(data);
}

/* ------------------------------------------------------------------ */
/* Проверка ссылок и иллюстраций                                        */
/* ------------------------------------------------------------------ */

function collectLinks(text) {
  return [...String(text ?? '').matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)].map((m) => m[1].trim());
}

function characterTexts(character) {
  const out = [];
  const visit = (value) => {
    if (typeof value === 'string') out.push(value);
    else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') Object.values(value).forEach(visit);
  };
  visit(character);
  return out;
}

function validateLinksAndFigures(ctx, { book, codex, codexBodies, characters, gallery, resolve }) {
  for (const article of codex.articles) {
    for (const target of collectLinks(codexBodies.get(`${article.category}/${article.id}`))) {
      if (!resolve(target)) ctx.warnings.push(`${article.file}: ссылка [[${target}]] никуда не ведёт`);
    }
  }
  for (const character of characters) {
    characterTexts(character).forEach((text) => checkSpoilerRefs(ctx, text, character._file));
    for (const target of characterTexts(character).flatMap(collectLinks)) {
      if (!resolve(target)) ctx.warnings.push(`${character._file}: ссылка [[${target}]] никуда не ведёт`);
    }
  }
  const galleryIds = new Set(gallery.items.map((i) => i.id));
  for (const volume of book.volumes) {
    for (const chapter of volume.chapters) {
      for (const ref of chapter.figures) {
        if (!galleryIds.has(ref)) ctx.warnings.push(`${chapter.file}: иллюстрация ![[${ref}]] не найдена в галерее`);
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Поиск                                                                */
/* ------------------------------------------------------------------ */

/** Простой текст без разметки и без спойлеров (скрытое не должно находиться поиском). */
const plain = (text) => (typeof text === 'string' ? excerpt(text, Number.MAX_SAFE_INTEGER, { spoilers: 'hide' }) : '');

function buildSearch({ book, codex, codexBodies, characters }) {
  const docs = [];
  for (const c of characters) {
    docs.push({
      type: 'character',
      id: c.id,
      title: c.name,
      sub: c.role ?? '',
      href: `#/characters/${c.id}`,
      // Тизер и описание могут содержать спойлеры — в поиск идёт текст без них
      text: normalizeText([c.fullName, ...(c.aliases ?? []), c.role, plain(c.teaser), plain(c.summary), c.stats?.race, c.stats?.faction].filter(Boolean).join(' ')),
    });
  }
  const categoryTitle = new Map(codex.categories.map((c) => [c.id, c.title]));
  for (const a of codex.articles) {
    const body = codexBodies.get(`${a.category}/${a.id}`);
    docs.push({
      type: 'codex',
      id: a.id,
      category: a.category,
      title: a.title,
      sub: a.region ? `${categoryTitle.get(a.category)}: ${a.region}` : categoryTitle.get(a.category),
      href: `#/codex/${a.category}/${a.id}`,
      text: normalizeText([...(a.aliases ?? []), ...(a.tags ?? []), plain(body)].join(' ')),
    });
  }
  for (const v of book.volumes) {
    for (const ch of v.chapters) {
      docs.push({
        type: 'chapter',
        id: `${v.number}/${ch.id}`,
        title: [ch.label, ch.title].filter(Boolean).join('. '),
        sub: v.title,
        href: `#/read/${v.number}/${ch.id}`,
        text: '',
      });
    }
  }
  return { docs };
}

/* ------------------------------------------------------------------ */
/* Превью ссылок: Open Graph, страницы s/**.html, sitemap.xml           */
/* ------------------------------------------------------------------ */

const attr = (value) => escapeHtml(String(value ?? '').replace(/\s+/g, ' ').trim());

/** Абсолютный адрес картинки-превью: карточка 1200×630 из data/images.json или общая обложка сайта. */
function ogImage(ctx, site, candidates) {
  for (const id of candidates) {
    if (id && ctx.imageManifest?.images?.[id]?.og) return `${site.url}${OG_CARD.root}${id}.jpg`;
  }
  return site.socialImage ? `${site.url}${site.socialImage}` : null;
}

function ogTags({ site, type, title, description, url, image, imageAlt }) {
  return [
    `<link rel="canonical" href="${attr(url)}">`,
    `<meta property="og:site_name" content="${attr(site.title)}">`,
    '<meta property="og:locale" content="ru_RU">',
    `<meta property="og:type" content="${type}">`,
    `<meta property="og:title" content="${attr(title)}">`,
    `<meta property="og:description" content="${attr(description)}">`,
    `<meta property="og:url" content="${attr(url)}">`,
    ...(image ? [
      `<meta property="og:image" content="${attr(image)}">`,
      `<meta property="og:image:width" content="${OG_CARD.width}">`,
      `<meta property="og:image:height" content="${OG_CARD.height}">`,
      `<meta property="og:image:alt" content="${attr(imageAlt ?? title)}">`,
    ] : []),
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">`,
  ];
}

/** Лёгкая статическая страница для краулеров соцсетей; человека сразу переводит в приложение. */
function sharePage(site, { route, heading, description, image, imageAlt, kicker }) {
  const depth = route.split('/').length;
  const up = '../'.repeat(depth);
  const target = `${up}#/${route}`;
  const title = `${heading} — ${site.title}`;
  const tags = ogTags({ site, type: 'article', title, description, url: `${site.url}s/${route}.html`, image, imageAlt });
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${attr(title)}</title>
<meta name="description" content="${attr(description)}">
${tags.join('\n')}
<meta name="theme-color" content="${THEME_COLOR}">
<link rel="icon" href="${up}favicon.svg" type="image/svg+xml">
<style>html{background:${THEME_COLOR};color:#d6cfc1;font:1.125rem/1.6 Georgia,'Times New Roman',serif}body{max-width:36rem;margin:0 auto;padding:12vh 1.25rem}h1{font-weight:400;line-height:1.2;color:#e8dcc0}p{margin:0 0 1rem}.kicker{color:#a08a5e;letter-spacing:.08em;text-transform:uppercase;font-size:.8rem}a{color:#c2a36b}</style>
<script>location.replace('${target}')</script>
</head>
<body>
<main>
<p class="kicker">${attr(site.title)}${kicker ? ` · ${attr(kicker)}` : ''}</p>
<h1>${attr(heading)}</h1>
<p>${attr(description)}</p>
<p><a href="${target}">Открыть на сайте →</a></p>
</main>
</body>
</html>
`;
}

function buildSharePages(ctx, site, { book, bookBodies, characters, codex, gallery }) {
  const pages = [];
  const galleryById = new Map(gallery.items.map((item) => [item.id, item]));
  const characterName = new Map(characters.map((c) => [c.id, c.name]));

  for (const volume of book.volumes) {
    for (const chapter of volume.chapters) {
      const heading = [chapter.label, chapter.title].filter(Boolean).join('. ');
      const figure = chapter.figures.map((ref) => galleryById.get(ref)).find(Boolean);
      pages.push({
        route: `read/${volume.number}/${chapter.id}`,
        heading,
        kicker: volume.title,
        description: excerpt(bookBodies.get(`${volume.number}/${chapter.id}`) ?? '', DESCRIPTION_LENGTH) || site.description,
        image: ogImage(ctx, site, [figure?.image]),
        imageAlt: figure?.title ?? heading,
      });
    }
  }
  for (const c of characters) {
    pages.push({
      route: `characters/${c.id}`,
      heading: c.name,
      kicker: 'Персонажи',
      description: excerpt(c.teaser ?? '', DESCRIPTION_LENGTH) || excerpt(c.summary ?? '', DESCRIPTION_LENGTH) || c.role || site.description,
      image: ogImage(ctx, site, [c.hero, c.portrait, ...(c.images ?? []), ...(c.sheets ?? []).map((s) => s.image)]),
      imageAlt: c.name,
    });
  }
  const categoryTitle = new Map(codex.categories.map((c) => [c.id, c.title]));
  for (const a of codex.articles) {
    pages.push({
      route: `codex/${a.category}/${a.id}`,
      heading: a.title,
      kicker: `Кодекс · ${categoryTitle.get(a.category) ?? ''}`,
      // Статья, скрытая до главы, не пересказывает себя в превью
      description: a.unlockChapter ? `Статья из Кодекса мира «${site.title}».` : a.excerpt || site.description,
      image: ogImage(ctx, site, [a.image]),
      imageAlt: a.title,
    });
  }
  for (const item of gallery.items) {
    const parts = [item.label];
    if (item.caption) parts.push(excerpt(item.caption, DESCRIPTION_LENGTH));
    if (item.chapterTitle) parts.push(`Иллюстрация к главе «${item.chapterTitle}»`);
    const names = (item.characters ?? []).map((id) => characterName.get(id)).filter(Boolean);
    if (names.length) parts.push(names.join(', '));
    pages.push({
      route: `gallery/${item.id}`,
      heading: item.title,
      kicker: 'Галерея',
      description: parts.filter(Boolean).join(' · ') || site.description,
      image: ogImage(ctx, site, [item.image]),
      imageAlt: item.title,
    });
  }

  const files = {};
  for (const page of pages) files[`s/${page.route}.html`] = sharePage(site, page);
  return files;
}

function sitemap(site, sharePaths) {
  const urls = [site.url, ...sharePaths.map((p) => `${site.url}${p}`)];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((url) => `  <url><loc>${escapeHtml(url)}</loc></url>`).join('\n')}
</urlset>
`;
}

/* ---------------- RSS ---------------- */

export const FEED_SIZE = 30;

/**
 * feed.xml — новые главы для RSS-читалок и ботов (например, в Telegram).
 * Сверху — свежие по дате публикации, без даты — по порядку книги с конца.
 */
function buildFeed(site, book, bookBodies) {
  const time = (chapter) => parsePublishDate(chapter.publishedAt)?.getTime() ?? -Infinity;
  const several = book.volumes.length > 1;
  const items = book.volumes
    .flatMap((volume, v) => volume.chapters.filter((c) => !c.draft && !c.scheduled).map((chapter, c) => ({ volume, chapter, v, c })))
    .sort((a, b) => (time(b.chapter) - time(a.chapter)) || (b.v - a.v) || (b.c - a.c))
    .slice(0, FEED_SIZE);
  const x = (value) => escapeHtml(String(value ?? ''));
  const dates = items.map(({ chapter }) => time(chapter)).filter(Number.isFinite);
  const lines = items.map(({ volume, chapter }) => {
    const heading = [chapter.label, chapter.title].filter(Boolean).join('. ');
    const url = `${site.url}s/read/${volume.number}/${chapter.id}.html`;
    const date = parsePublishDate(chapter.publishedAt);
    return [
      '  <item>',
      `    <title>${x(several ? `${heading} — ${volume.title}` : heading)}</title>`,
      `    <link>${x(url)}</link>`,
      `    <guid isPermaLink="true">${x(url)}</guid>`,
      ...(date ? [`    <pubDate>${date.toUTCString()}</pubDate>`] : []),
      `    <category>${x(volume.title)}</category>`,
      `    <description>${x(excerpt(bookBodies.get(`${volume.number}/${chapter.id}`) ?? '', 300))}</description>`,
      '  </item>',
    ].join('\n');
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
  <title>${x(site.title)}</title>
  <link>${x(site.url)}</link>
  <description>${x(site.description)}</description>
  <language>ru</language>
  <atom:link href="${x(`${site.url}feed.xml`)}" rel="self" type="application/rss+xml"/>
  <image>
    <url>${x(`${site.url}assets/icons/icon-192.png`)}</url>
    <title>${x(site.title)}</title>
    <link>${x(site.url)}</link>
  </image>
${dates.length ? `  <lastBuildDate>${new Date(Math.max(...dates)).toUTCString()}</lastBuildDate>\n` : ''}${lines.join('\n')}
</channel>
</rss>
`;
}

const OG_START = '<!-- og:start -->';
const OG_END = '<!-- og:end -->';

/** Блок мета-тегов главной: Open Graph, Twitter, canonical и описание книги для поисковиков (JSON-LD). */
function homeHead(ctx, site) {
  const image = site.socialImage ? `${site.url}${site.socialImage}` : null;
  const book = {
    '@context': 'https://schema.org',
    '@type': 'Book',
    name: site.title,
    ...(site.titleLatin ? { alternateName: site.titleLatin } : {}),
    ...(site.author ? { author: { '@type': 'Person', name: site.author } } : {}),
    ...(site.genre ? { genre: site.genre } : {}),
    inLanguage: 'ru',
    description: site.description,
    url: site.url,
    ...(image ? { image } : {}),
    ...(site.copyrightYear ? { copyrightYear: site.copyrightYear } : {}),
  };
  const ld = JSON.stringify(book).replace(/</g, '\\u003c');
  return [
    ...ogTags({ site, type: 'website', title: site.title, description: site.description, url: site.url, image, imageAlt: site.socialImageAlt ?? site.title }),
    `<link rel="alternate" type="application/rss+xml" title="${attr(site.title)} — новые главы" href="${attr(`${site.url}feed.xml`)}">`,
    `<script type="application/ld+json">${ld}</script>`,
  ].map((line) => `  ${line}`).join('\n');
}

function updateIndexHtml(ctx, site, indexHtml) {
  const start = indexHtml.indexOf(OG_START);
  const end = indexHtml.indexOf(OG_END);
  if (start === -1 || end < start) {
    ctx.warnings.push(`index.html: нет меток ${OG_START} … ${OG_END} — мета-теги главной не обновлены`);
    return null;
  }
  return `${indexHtml.slice(0, start + OG_START.length)}\n${homeHead(ctx, site)}\n  ${indexHtml.slice(end)}`;
}

/* ------------------------------------------------------------------ */
/* Сборка                                                               */
/* ------------------------------------------------------------------ */

/**
 * @param {Map<string, string> | Record<string, string>} files — текстовые файлы content/** («путь от корня» → текст)
 * @param {object} [options]
 * @param {{ images?: object } | null} [options.imageManifest] — data/images.json (null — картинки не проверяются)
 * @param {boolean} [options.drafts] — включить черновики (draft: true)
 * @param {string | null} [options.indexHtml] — текущий index.html: обновится блок Open Graph
 * @param {(path: string) => boolean} [options.exists] — есть ли в репозитории файл (svg-слои карты)
 * @param {number} [options.now] — «сейчас» (мс): главы с временем выхода позже него не публикуются
 */
export function buildIndexes(files, { imageManifest = null, drafts = false, indexHtml = null, exists, now = Date.now() } = {}) {
  const map = files instanceof Map ? files : new Map(Object.entries(files));
  const ctx = {
    files: map,
    drafts,
    now,
    imageManifest,
    imageIds: imageManifest ? new Set(Object.keys(imageManifest.images ?? {})) : null,
    exists: exists ?? ((p) => map.has(p)),
    errors: [],
    warnings: [],
  };
  if (!imageManifest) ctx.warnings.push('data/images.json не найден — запустите «npm run images», чтобы подготовить картинки.');

  const siteRaw = readJson(ctx, 'content/site.json');
  const { book, bodies: bookBodies, scheduled } = buildBook(ctx);
  const { index: characterIndex, full: characters } = buildCharacters(ctx);
  const { codex, bodies: codexBodies } = buildCodex(ctx, book);
  const gallery = buildGallery(ctx, book);
  const mapData = buildMap(ctx);
  for (const volume of book.volumes) checkImage(ctx, volume.cover, `content/book/${volume.id}/volume.json`);
  const resolve = createLinkResolver({ characters, articles: codex.articles });
  validateLinksAndFigures(ctx, { book, codex, codexBodies, characters, gallery, resolve });

  // «Упоминается в»: какие статьи ссылаются на эту через [[…]]
  const backlinks = computeBacklinks(codex.articles, codexBodies, resolve);
  for (const article of codex.articles) {
    const list = backlinks.get(`${article.category}/${article.id}`);
    if (list?.length) article.backlinks = list;
  }

  const outputs = {
    'site.json': siteRaw ? stripComment(siteRaw) : {},
    'book.json': book,
    'characters.json': { characters: characterIndex },
    'codex.json': codex,
    'gallery.json': { items: gallery.items },
    'map.json': mapData,
    'search.json': buildSearch({ book, codex, codexBodies, characters }),
  };
  const counts = {
    volumes: book.volumes.length,
    chapters: book.volumes.reduce((n, v) => n + v.chapters.length, 0),
    scheduled,
    words: book.volumes.reduce((n, v) => n + v.words, 0),
    characters: characterIndex.length,
    articles: codex.articles.length,
    gallery: gallery.items.length,
    galleryPlanned: gallery.planned,
    mapLayers: (mapData.layers ?? []).length,
  };
  // Версия меняется и при замене картинок: data/images.json тоже берётся из кэша по версии
  outputs['build.json'] = { version: hashText(JSON.stringify(outputs) + JSON.stringify(imageManifest ?? null)), counts };

  const out = {};
  for (const [name, value] of Object.entries(outputs)) out[`data/${name}`] = json(value);

  // Превью для соцсетей требуют абсолютных адресов — нужен url сайта в content/site.json
  const site = siteRaw ? {
    ...siteRaw,
    url: typeof siteRaw.url === 'string' && siteRaw.url ? siteRaw.url.replace(/\/?$/, '/') : null,
    description: siteRaw.description ?? excerpt(siteRaw.annotation ?? '', DESCRIPTION_LENGTH),
  } : null;
  if (site && !site.url) ctx.warnings.push('content/site.json: нет url сайта — превью ссылок для соцсетей и sitemap.xml не созданы');
  const goatcounter = site?.analytics?.goatcounter;
  if (goatcounter && !isGoatCounterCode(goatcounter)) {
    ctx.warnings.push(`content/site.json: analytics.goatcounter «${goatcounter}» — нужен код сайта в GoatCounter (латиница в нижнем регистре, цифры и дефис), статистика пока не работает`);
  }
  if (site?.url) {
    const pages = buildSharePages(ctx, site, { book, bookBodies, characters, codex, gallery });
    Object.assign(out, pages);
    out['sitemap.xml'] = sitemap(site, Object.keys(pages));
    out['feed.xml'] = buildFeed(site, book, bookBodies);
    if (indexHtml !== null) {
      const updated = updateIndexHtml(ctx, site, indexHtml);
      if (updated !== null) out['index.html'] = updated;
    }
  }

  return { outputs, files: out, errors: ctx.errors, warnings: ctx.warnings, counts };
}

/** Сгенерированные сборкой пути: всё, что можно удалить, если сборка их больше не выдаёт. */
export function isGeneratedPath(path) {
  return path.startsWith('s/') && path.endsWith('.html');
}
