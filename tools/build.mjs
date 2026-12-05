#!/usr/bin/env node
/**
 * Сборка контента: content/ → data/*.json (индексы для сайта), страницы-превью для соцсетей s/**.html,
 * sitemap.xml и мета-теги главной в index.html. Без зависимостей.
 *
 *   npm run build            — собрать и записать
 *   npm run build -- --check — только проверить (ничего не записывать)
 *   npm run build -- --drafts — включить черновики (draft: true) — для предпросмотра
 *   BUILD_NOW=2026-12-11T18:00+05:00 npm run build — собрать «на момент» (главы по расписанию);
 *   BUILD_NOW=committed — на момент прошлой сборки (для проверки, что файлы в репозитории свежие)
 *
 * Сама сборка — src/lib/indexer.js: её же запускает админка в браузере, поэтому результат одинаков.
 * Ошибки (битый JSON, неизвестная связь, повтор id…) останавливают сборку.
 * Предупреждения (битая ссылка [[…]], нет картинки…) — нет.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIndexes, isGeneratedPath } from '../src/lib/indexer.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT_FILE = /\.(md|json)$/;
// Код админки и сборки нужен только автору — читателям его заранее не скачиваем
const AUTHOR_ONLY = /^src\/(admin\/|lib\/(indexer|imageplan|content|static-pages|hash)\.js$|styles\/views\/admin\.css$)/;

function walk(root, rel) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return [];
  return fs.readdirSync(abs, { withFileTypes: true }).flatMap((entry) => {
    const child = `${rel}/${entry.name}`;
    return entry.isDirectory() ? walk(root, child) : [child];
  });
}

function readIfExists(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

/**
 * Список файлов оболочки для Service Worker (sw.js, между метками shell:start/shell:end):
 * они сохраняются при первом визите, чтобы сайт открывался без интернета.
 */
function serviceWorkerFile(root) {
  const file = path.join(root, 'sw.js');
  const source = readIfExists(file);
  if (source === null) return null;
  const shell = [
    './',
    'manifest.webmanifest',
    'favicon.svg',
    'assets/icons/icon-192.png',
    ...walk(root, 'src').filter((f) => /\.(js|css)$/.test(f) && !AUTHOR_ONLY.test(f)).sort(),
  ];
  const start = '/* shell:start */';
  const end = '/* shell:end */';
  const from = source.indexOf(start);
  const to = source.indexOf(end);
  if (from === -1 || to < from) return null;
  const block = `const SHELL = [\n${shell.map((f) => `  '${f}',`).join('\n')}\n];`;
  return `${source.slice(0, from + start.length)}\n${block}\n${source.slice(to)}`;
}

/** Убирает пустые папки, оставшиеся после удаления устаревших страниц. */
function pruneEmptyDirs(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) pruneEmptyDirs(path.join(dir, entry.name));
  }
  if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
}

/**
 * «Сейчас», при котором собраны данные в репозитории: раньше выхода ближайшей запланированной главы
 * из data/book.json (если её срок уже прошёл, а данные не пересобраны, — как будто он ещё не настал).
 */
export function committedNow(bookText, fallback = Date.now()) {
  let at = Number.NaN;
  try {
    at = Date.parse(JSON.parse(bookText)?.next?.at ?? '');
  } catch {
    // нет или битый data/book.json — собираем на текущий момент
  }
  return Number.isFinite(at) ? Math.min(fallback, at - 1) : fallback;
}

/** BUILD_NOW: пусто — текущее время, «committed» — момент прошлой сборки, иначе дата ISO. */
export function resolveNow(value, root = ROOT) {
  const text = String(value ?? '').trim();
  if (!text) return Date.now();
  if (text === 'committed') return committedNow(readIfExists(path.join(root, 'data/book.json')) ?? '');
  const time = Date.parse(text);
  if (!Number.isFinite(time)) throw new Error(`BUILD_NOW «${text}» не похоже на дату: нужен вид 2026-12-11T18:00+05:00 или committed`);
  return time;
}

export async function buildAll({ root = ROOT, write = true, drafts = false, now = Date.now() } = {}) {
  const files = new Map();
  for (const rel of walk(root, 'content').filter((f) => CONTENT_FILE.test(f))) {
    files.set(rel, fs.readFileSync(path.join(root, rel), 'utf8'));
  }
  const manifest = readIfExists(path.join(root, 'data/images.json'));
  const result = buildIndexes(files, {
    imageManifest: manifest ? JSON.parse(manifest) : null,
    drafts,
    now,
    indexHtml: readIfExists(path.join(root, 'index.html')),
    exists: (p) => fs.existsSync(path.join(root, p)),
  });

  if (write && result.errors.length === 0) {
    const sw = serviceWorkerFile(root);
    if (sw !== null) result.files['sw.js'] = sw;
    let changed = 0;
    for (const [rel, text] of Object.entries(result.files)) {
      const file = path.join(root, rel);
      if (readIfExists(file) === text) continue;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
      changed += 1;
    }
    let removed = 0;
    for (const rel of walk(root, 's')) {
      if (isGeneratedPath(rel) && !(rel in result.files)) {
        fs.rmSync(path.join(root, rel));
        removed += 1;
      }
    }
    pruneEmptyDirs(path.join(root, 's'));
    result.written = { changed, removed };
  }
  return result;
}

/* ------------------------------------------------------------------ */

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const check = process.argv.includes('--check');
  const drafts = process.argv.includes('--drafts');
  let now;
  try {
    now = resolveNow(process.env.BUILD_NOW);
  } catch (error) {
    console.error(`  ✖ ${error.message}`);
    process.exit(1);
  }
  const { errors, warnings, counts, written, outputs } = await buildAll({ write: !check, drafts, now });
  for (const w of warnings) console.warn(`  ⚠ ${w}`);
  for (const e of errors) console.error(`  ✖ ${e}`);
  if (errors.length) {
    console.error(`\nСборка остановлена: ошибок — ${errors.length}. Файлы не обновлены.`);
    process.exit(1);
  }
  console.log([
    `✓ ${check ? 'Проверка пройдена' : 'Собрано'}:`,
    `томов ${counts.volumes}, глав ${counts.chapters} (${counts.words.toLocaleString('ru')} слов),`,
    `персонажей ${counts.characters}, статей ${counts.articles},`,
    `в галерее ${counts.gallery} (+${counts.galleryPlanned} заготовок), слоёв карты ${counts.mapLayers}.`,
    counts.scheduled ? `По расписанию: ${counts.scheduled} (ближайшая — ${outputs['book.json'].next.label}, ${outputs['book.json'].next.at}).` : '',
    written ? `Обновлено файлов: ${written.changed}, удалено устаревших: ${written.removed}.` : '',
    warnings.length ? `Предупреждений: ${warnings.length}.` : '',
  ].filter(Boolean).join(' '));
}
