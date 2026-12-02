#!/usr/bin/env node
/**
 * Сборка контента: content/ → data/*.json (индексы для сайта). Без зависимостей.
 *
 *   npm run build            — собрать и записать data/
 *   npm run build -- --check — только проверить (ничего не записывать)
 *   npm run build -- --drafts — включить черновики (draft: true) — для предпросмотра
 *
 * Ошибки (битый JSON, неизвестная связь, повтор id…) останавливают сборку.
 * Предупреждения (битая ссылка [[…]], нет картинки…) — нет.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseFrontMatter } from '../src/lib/frontmatter.js';
import { parseBlocks } from '../src/lib/markdown.js';
import { parseChapterHeading } from '../src/lib/book.js';
import { normalizeText } from '../src/lib/search.js';
import { createLinkResolver } from '../src/lib/links.js';
import {
  parseDanger, chapterIdFromFile, countWords, excerpt, linkCharacters, resolveSources, computeBacklinks,
} from './lib/content.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORDS_PER_MINUTE = 170;
const CHARACTER_KEYS = new Set([
  '$schema', 'id', 'name', 'fullName', 'aliases', 'role', 'tier', 'teaser', 'quote', 'portrait', 'hero', 'images',
  'stats', 'appearance', 'combat', 'weapons', 'skills', 'summary', 'personality', 'traits', 'biography',
  'secrets', 'relations', 'power', 'timeline', 'trivia', 'firstAppearance', 'sheets',
]);
const TIERS = ['main', 'major', 'secondary', 'minor'];

const hash = (text) => crypto.createHash('sha1').update(text).digest('hex').slice(0, 8);
const posix = (p) => p.split(path.sep).join('/');
const stripComment = ({ $comment, ...rest }) => rest;

function readJson(ctx, rel) {
  const abs = path.join(ctx.root, rel);
  try {
    return JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch (error) {
    ctx.errors.push(`${rel}: не читается как JSON — ${error.message}`);
    return null;
  }
}

function listDir(ctx, rel, filter = () => true) {
  const abs = path.join(ctx.root, rel);
  if (!fs.existsSync(abs)) return [];
  return fs.readdirSync(abs, { withFileTypes: true }).filter(filter).map((d) => d.name).sort();
}

/* ------------------------------------------------------------------ */
/* Изображения                                                          */
/* ------------------------------------------------------------------ */

function loadImageIds(ctx) {
  const manifest = path.join(ctx.root, 'data/images.json');
  if (fs.existsSync(manifest)) {
    return new Set(Object.keys(JSON.parse(fs.readFileSync(manifest, 'utf8')).images ?? {}));
  }
  ctx.warnings.push('data/images.json не найден — запустите «npm run images», чтобы подготовить картинки.');
  return null;
}

function checkImage(ctx, imageIds, id, where) {
  if (!id || !imageIds) return;
  if (!imageIds.has(id)) ctx.warnings.push(`${where}: изображение «${id}» не найдено (нет в art/ или не запущен «npm run images»)`);
}

/* ------------------------------------------------------------------ */
/* Книга                                                                */
/* ------------------------------------------------------------------ */

function buildBook(ctx, { drafts }) {
  const volumes = [];
  for (const dir of listDir(ctx, 'content/book', (d) => d.isDirectory())) {
    const rel = `content/book/${dir}`;
    const meta = readJson(ctx, `${rel}/volume.json`);
    if (!meta) continue;
    if (!Number.isInteger(meta.number)) {
      ctx.errors.push(`${rel}/volume.json: поле number должно быть целым числом`);
      continue;
    }
    const chapters = [];
    for (const file of listDir(ctx, rel, (d) => d.isFile() && d.name.endsWith('.md'))) {
      const id = chapterIdFromFile(file);
      if (id === null) {
        ctx.warnings.push(`${rel}/${file}: имя файла должно начинаться с номера (например 073-nazvanie.md) — файл пропущен`);
        continue;
      }
      const source = fs.readFileSync(path.join(ctx.root, rel, file), 'utf8');
      const { data, body } = parseFrontMatter(source);
      if (data.draft === true && !drafts) continue;
      const blocks = parseBlocks(body);
      const h1 = blocks.find((b) => b.type === 'heading' && b.level === 1);
      if (!h1) ctx.warnings.push(`${rel}/${file}: нет заголовка «# Глава N. Название» в первой строке`);
      const heading = parseChapterHeading(h1?.text ?? '');
      if (heading.kind === 'other' && h1) ctx.warnings.push(`${rel}/${file}: заголовок «${h1.text}» не похож на «Глава N. Название»`);
      if (heading.kind === 'chapter' && !heading.title) ctx.warnings.push(`${rel}/${file}: у главы ${heading.number} нет названия`);
      if (chapters.some((c) => c.id === id)) ctx.errors.push(`${rel}: два файла с номером главы ${id}`);
      const words = countWords(blocks.filter((b) => b.type !== 'heading').map((b) => b.text ?? (b.lines ?? []).join(' ')).join(' '));
      chapters.push({
        id,
        label: typeof data.label === 'string' ? data.label : heading.label,
        title: typeof data.title === 'string' ? data.title : heading.title,
        file: `${rel}/${file}`,
        words,
        minutes: Math.max(1, Math.round(words / WORDS_PER_MINUTE)),
        hash: hash(source),
        figures: blocks.filter((b) => b.type === 'figure' && b.ref).map((b) => b.ref),
        ...(data.draft === true ? { draft: true } : {}),
      });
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
  return { volumes };
}

/* ------------------------------------------------------------------ */
/* Персонажи                                                            */
/* ------------------------------------------------------------------ */

function buildCharacters(ctx, imageIds) {
  const list = [];
  for (const file of listDir(ctx, 'content/characters', (d) => d.isFile() && d.name.endsWith('.json') && !d.name.startsWith('_'))) {
    const rel = `content/characters/${file}`;
    const data = readJson(ctx, rel);
    if (!data) continue;
    const where = `${rel}`;
    if (!data.id || !data.name) {
      ctx.errors.push(`${where}: обязательны поля id и name`);
      continue;
    }
    if (`${data.id}.json` !== file) ctx.errors.push(`${where}: id «${data.id}» должен совпадать с именем файла`);
    for (const key of Object.keys(data)) {
      if (!CHARACTER_KEYS.has(key)) ctx.warnings.push(`${where}: неизвестное поле «${key}» (опечатка?) — на сайте не покажется`);
    }
    if (data.tier && !TIERS.includes(data.tier)) ctx.warnings.push(`${where}: tier должен быть одним из ${TIERS.join(', ')}`);
    for (const [key, value] of Object.entries(data.power ?? {})) {
      if (!Number.isInteger(value) || value < 0 || value > 10) ctx.errors.push(`${where}: шкала силы «${key}» должна быть целым числом 0–10`);
    }
    checkImage(ctx, imageIds, data.portrait, where);
    checkImage(ctx, imageIds, data.hero, where);
    (data.images ?? []).forEach((id) => checkImage(ctx, imageIds, id, where));
    (data.sheets ?? []).forEach((sheet) => checkImage(ctx, imageIds, sheet.image, where));
    list.push({ ...data, _file: rel, _hash: hash(JSON.stringify(data)) });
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

function buildCodex(ctx, book, { drafts }) {
  const config = readJson(ctx, 'content/codex/categories.json');
  const categories = (config?.categories ?? []).map((c) => ({ ...c }));
  const known = new Set(categories.map((c) => c.id));
  const articles = [];
  const bodies = new Map();

  for (const dir of listDir(ctx, 'content/codex', (d) => d.isDirectory())) {
    if (!known.has(dir)) {
      ctx.errors.push(`content/codex/${dir}: раздела «${dir}» нет в categories.json`);
      continue;
    }
    for (const file of listDir(ctx, `content/codex/${dir}`, (d) => d.isFile() && d.name.endsWith('.md'))) {
      const rel = `content/codex/${dir}/${file}`;
      const source = fs.readFileSync(path.join(ctx.root, rel), 'utf8');
      const { data, body } = parseFrontMatter(source);
      if (data.draft === true && !drafts) continue;
      const id = file.replace(/\.md$/, '');
      if (!/^[a-z0-9-]+$/.test(id)) ctx.errors.push(`${rel}: имя файла — только латиница, цифры и дефис`);
      if (!data.title) ctx.errors.push(`${rel}: нет title в шапке статьи`);
      const { sources, errors } = resolveSources(data.sources, book);
      errors.forEach((e) => ctx.errors.push(`${rel}: ${e}`));
      const article = {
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
        file: rel,
        hash: hash(source),
        ...(data.draft === true ? { draft: true } : {}),
      };
      articles.push(article);
      bodies.set(`${dir}/${id}`, body);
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

function chapterTitle(book, volume, chapter) {
  const v = book.volumes.find((x) => x.number === volume);
  return v?.chapters.find((c) => c.id === String(chapter))?.title;
}

function buildGallery(ctx, book, imageIds) {
  const data = readJson(ctx, 'content/gallery/gallery.json');
  const items = [];
  const ids = new Set();
  let planned = 0;
  for (const item of data?.items ?? []) {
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
    checkImage(ctx, imageIds, item.image, where);
    const out = { ...item };
    if (item.volume !== undefined && item.chapter !== undefined) {
      const title = chapterTitle(book, item.volume, item.chapter);
      if (title === undefined) ctx.warnings.push(`${where}: глава ${item.volume}/${item.chapter} не найдена`);
      else out.chapterTitle = title;
    }
    items.push(out);
  }
  return { items, planned };
}

function buildMap(ctx, imageIds) {
  const data = readJson(ctx, 'content/map/map.json');
  if (!data) return { layers: [] };
  const ids = new Set();
  for (const layer of data.layers ?? []) {
    const where = `content/map/map.json → слой «${layer.id}»`;
    if (ids.has(layer.id)) ctx.errors.push(`${where}: повторяющийся id`);
    ids.add(layer.id);
    if (!layer.image && !layer.svg) ctx.errors.push(`${where}: нужен image (растровый слой) или svg (векторный)`);
    if (layer.image) checkImage(ctx, imageIds, layer.image, where);
    if (layer.svg && !fs.existsSync(path.join(ctx.root, layer.svg))) ctx.errors.push(`${where}: файл ${layer.svg} не найден`);
  }
  if (data.defaultLayer && !ids.has(data.defaultLayer)) ctx.warnings.push(`content/map/map.json: defaultLayer «${data.defaultLayer}» не найден среди слоёв`);
  return stripComment(data);
}

/* ------------------------------------------------------------------ */
/* Проверка ссылок и иллюстраций                                        */
/* ------------------------------------------------------------------ */

function collectLinks(text) {
  return [...String(text).matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)].map((m) => m[1].trim());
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

function validateLinksAndFigures(ctx, { book, codex, bodies, characters, gallery }) {
  const resolve = createLinkResolver({ characters, articles: codex.articles });
  for (const article of codex.articles) {
    for (const target of collectLinks(bodies.get(`${article.category}/${article.id}`))) {
      if (!resolve(target)) ctx.warnings.push(`${article.file}: ссылка [[${target}]] никуда не ведёт`);
    }
  }
  for (const character of characters) {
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

function plainFromMarkdown(body) {
  return excerpt(body, Number.MAX_SAFE_INTEGER);
}

function buildSearch({ book, codex, bodies, characters }) {
  const docs = [];
  for (const c of characters) {
    docs.push({
      type: 'character',
      id: c.id,
      title: c.name,
      sub: c.role ?? '',
      href: `#/characters/${c.id}`,
      text: normalizeText([c.fullName, ...(c.aliases ?? []), c.role, c.teaser, c.summary, c.stats?.race, c.stats?.faction].filter(Boolean).join(' ')),
    });
  }
  const categoryTitle = new Map(codex.categories.map((c) => [c.id, c.title]));
  for (const a of codex.articles) {
    docs.push({
      type: 'codex',
      id: a.id,
      category: a.category,
      title: a.title,
      sub: a.region ? `${categoryTitle.get(a.category)}: ${a.region}` : categoryTitle.get(a.category),
      href: `#/codex/${a.category}/${a.id}`,
      text: normalizeText([...(a.aliases ?? []), ...(a.tags ?? []), plainFromMarkdown(bodies.get(`${a.category}/${a.id}`))].join(' ')),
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

export async function buildAll({ root = ROOT, write = true, drafts = false } = {}) {
  const ctx = { root, errors: [], warnings: [] };
  const imageIds = loadImageIds(ctx);

  const siteRaw = readJson(ctx, 'content/site.json');
  const book = buildBook(ctx, { drafts });
  const { index: characterIndex, full: characters } = buildCharacters(ctx, imageIds);
  const { codex, bodies } = buildCodex(ctx, book, { drafts });
  const gallery = buildGallery(ctx, book, imageIds);
  const map = buildMap(ctx, imageIds);
  for (const volume of book.volumes) checkImage(ctx, imageIds, volume.cover, `content/book/${volume.id}/volume.json`);
  validateLinksAndFigures(ctx, { book, codex, bodies, characters, gallery });

  // «Упоминается в»: какие статьи ссылаются на эту через [[…]]
  const backlinks = computeBacklinks(codex.articles, bodies, createLinkResolver({ characters, articles: codex.articles }));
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
    'map.json': map,
    'search.json': buildSearch({ book, codex, bodies, characters }),
  };
  const counts = {
    volumes: book.volumes.length,
    chapters: book.volumes.reduce((n, v) => n + v.chapters.length, 0),
    words: book.volumes.reduce((n, v) => n + v.words, 0),
    characters: characterIndex.length,
    articles: codex.articles.length,
    gallery: gallery.items.length,
    galleryPlanned: gallery.planned,
    mapLayers: (map.layers ?? []).length,
  };
  outputs['build.json'] = { version: hash(JSON.stringify(outputs)), counts };

  if (write && ctx.errors.length === 0) {
    const outDir = path.join(root, 'data');
    fs.mkdirSync(outDir, { recursive: true });
    for (const [name, value] of Object.entries(outputs)) {
      const file = path.join(outDir, name);
      const text = `${JSON.stringify(value)}\n`;
      if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) fs.writeFileSync(file, text);
    }
  }
  return { outputs, errors: ctx.errors, warnings: ctx.warnings, counts };
}

/* ------------------------------------------------------------------ */

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const check = process.argv.includes('--check');
  const drafts = process.argv.includes('--drafts');
  const { errors, warnings, counts } = await buildAll({ write: !check, drafts });
  for (const w of warnings) console.warn(`  ⚠ ${w}`);
  for (const e of errors) console.error(`  ✖ ${e}`);
  if (errors.length) {
    console.error(`\nСборка остановлена: ошибок — ${errors.length}. data/ не обновлён.`);
    process.exit(1);
  }
  console.log([
    `✓ ${check ? 'Проверка пройдена' : 'Собрано в data/'}:`,
    `томов ${counts.volumes}, глав ${counts.chapters} (${counts.words.toLocaleString('ru')} слов),`,
    `персонажей ${counts.characters}, статей ${counts.articles},`,
    `в галерее ${counts.gallery} (+${counts.galleryPlanned} заготовок), слоёв карты ${counts.mapLayers}.`,
    warnings.length ? `Предупреждений: ${warnings.length}.` : '',
  ].filter(Boolean).join(' '));
}
