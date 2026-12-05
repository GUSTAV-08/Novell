/**
 * Рабочая копия репозитория в браузере автора: тексты content/**, манифест картинок, index.html
 * (в нём сборка обновляет мета-теги главной) и список файлов.
 * Публикация = изменить копию → пересобрать индексы (тем же сборщиком, что и npm run build) →
 * отправить ОДИН коммит только с реально изменившимися файлами.
 */
import { buildIndexes, isGeneratedPath } from '../lib/indexer.js';
import { gitBlobSha } from './authoring.js';

const TEXT_PATH = /^content\/.+\.(md|json)$/;
export const MANIFEST_PATH = 'data/images.json';
const INDEX_PATH = 'index.html';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class ValidationError extends Error {
  constructor(errors, warnings = []) {
    super(`Сборка остановлена: ${errors.length} ${errors.length === 1 ? 'ошибка' : 'ошибок'} в данных.`);
    this.name = 'ValidationError';
    this.errors = errors;
    this.warnings = warnings;
  }
}

/* ---------------- Кэш содержимого по git-хэшу ---------------- */

/** Повторный вход скачивает только изменившиеся файлы: содержимое хранится по git-хэшу. */
export function createBlobCache() {
  const memory = new Map();
  const store = globalThis.caches ? globalThis.caches.open('admin-blobs-v1').catch(() => null) : Promise.resolve(null);
  const key = (sha) => new URL(`__admin-blob/${sha}`, globalThis.location?.href ?? 'https://localhost/').href;
  return {
    async get(sha) {
      if (memory.has(sha)) return memory.get(sha);
      const cache = await store;
      const hit = cache && (await cache.match(key(sha)));
      if (!hit) return undefined;
      const text = await hit.text();
      memory.set(sha, text);
      return text;
    },
    async put(sha, text) {
      memory.set(sha, text);
      const cache = await store;
      await cache?.put(key(sha), new Response(text, { headers: { 'content-type': 'text/plain; charset=utf-8' } }));
    },
  };
}

async function pool(items, size, worker) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      await worker(item);
    }
  }));
}

async function readText(client, cache, sha) {
  const cached = await cache.get(sha);
  if (cached !== undefined) return cached;
  const text = decoder.decode(await client.blob(sha));
  await cache.put(sha, text);
  return text;
}

/* ---------------- Загрузка ---------------- */

export async function loadWorkspace(client, { onProgress, cache = createBlobCache() } = {}) {
  const head = await client.head();
  const tree = await client.tree(head.tree);
  const wanted = [...tree.entries()].filter(([path]) => TEXT_PATH.test(path) || path === MANIFEST_PATH || path === INDEX_PATH);
  const texts = new Map();
  let done = 0;
  await pool(wanted, 8, async ([path, entry]) => {
    texts.set(path, await readText(client, cache, entry.sha));
    done += 1;
    onProgress?.(done, wanted.length);
  });
  const manifest = texts.get(MANIFEST_PATH);
  const indexHtml = texts.get(INDEX_PATH) ?? null;
  texts.delete(MANIFEST_PATH);
  texts.delete(INDEX_PATH);
  return { head, tree, files: texts, imageManifest: manifest ? JSON.parse(manifest) : { images: {} }, indexHtml, cache };
}

/** Индексы текущей копии — для списков в админке (drafts: true — вместе с черновиками и запланированными). */
export function buildWorkspace(ws, { drafts = false, now = Date.now() } = {}) {
  return buildIndexes(ws.files, { imageManifest: ws.imageManifest, drafts, now, exists: (path) => ws.tree.has(path) });
}

/** Манифест картинок в том же виде, что пишет npm run images: id по алфавиту. */
export function manifestText(manifest) {
  const images = {};
  for (const id of Object.keys(manifest.images ?? {}).sort((a, b) => a.localeCompare(b, 'en'))) images[id] = manifest.images[id];
  return `${JSON.stringify({ ...manifest, images })}\n`;
}

/* ---------------- Публикация ---------------- */

/**
 * @param {object} ws — рабочая копия (обновляется после успешной публикации)
 * @param {object} client — createClient()
 * @param {object} change
 * @param {string} change.message — описание изменения (сообщение коммита)
 * @param {(draft: { files: Map<string, string>, manifest: object, tree: Map }) => void | Promise<void>} [change.apply]
 *   — меняет копии файлов; удалить файл — files.delete(path). При повторе после конфликта
 *   вызывается снова на свежих данных, поэтому должна только описывать изменение.
 * @param {{ path: string, bytes: Uint8Array, sha?: string }[]} [change.uploads] — новые бинарные файлы
 * @param {string[]} [change.removals] — бинарные файлы, которые надо удалить
 */
export async function publish(ws, client, change, { onStatus, now } = {}) {
  let base = ws;
  for (let attempt = 1; ; attempt += 1) {
    onStatus?.('Собираем индексы…');
    const files = new Map(base.files);
    const manifest = structuredClone(base.imageManifest);
    await change.apply?.({ files, manifest, tree: base.tree });
    const uploads = change.uploads ?? [];
    const build = buildIndexes(files, {
      imageManifest: manifest,
      indexHtml: base.indexHtml ?? null,
      now: now ?? Date.now(),
      exists: (path) => base.tree.has(path) || uploads.some((u) => u.path === path),
    });
    if (build.errors.length) throw new ValidationError(build.errors, build.warnings);

    // Кандидаты: изменённые тексты, все сгенерированные файлы и манифест — лишнее отсеет хэш
    const texts = new Map();
    for (const [path, text] of files) if (base.files.get(path) !== text) texts.set(path, text);
    for (const path of base.files.keys()) if (!files.has(path)) texts.set(path, null);
    for (const [path, text] of Object.entries(build.files)) texts.set(path, text);
    texts.set(MANIFEST_PATH, manifestText(manifest));
    for (const path of base.tree.keys()) if (isGeneratedPath(path) && !(path in build.files)) texts.set(path, null);

    const entries = [];
    const shas = new Map();
    for (const [path, text] of texts) {
      if (text === null) {
        if (base.tree.has(path)) entries.push({ path, sha: null });
        continue;
      }
      const sha = await gitBlobSha(encoder.encode(text));
      shas.set(path, sha);
      if (base.tree.get(path)?.sha !== sha) entries.push({ path, content: text });
    }
    if (uploads.length) onStatus?.('Загружаем картинки…');
    for (const upload of uploads) {
      upload.sha ??= await client.createBlob(upload.bytes);
      shas.set(upload.path, upload.sha);
      if (base.tree.get(upload.path)?.sha !== upload.sha) entries.push({ path: upload.path, sha: upload.sha });
    }
    for (const path of change.removals ?? []) {
      if (base.tree.has(path) && !entries.some((e) => e.path === path)) entries.push({ path, sha: null });
    }
    if (!entries.length) return { unchanged: true, warnings: build.warnings, changed: 0 };

    onStatus?.('Отправляем в GitHub…');
    let result;
    try {
      result = await client.commit({ base: base.head, entries, message: change.message });
    } catch (error) {
      if (error.status === 422 && attempt === 1) {
        // Ветка ушла вперёд (правка с другого устройства) — берём свежие данные и повторяем
        onStatus?.('Сайт изменился в другом месте — обновляем данные и повторяем…');
        base = await loadWorkspace(client, { cache: ws.cache });
        continue;
      }
      throw error;
    }

    const tree = new Map(base.tree);
    for (const entry of entries) {
      if (entry.sha === null) tree.delete(entry.path);
      else tree.set(entry.path, { sha: shas.get(entry.path), mode: '100644' });
    }
    if (ws.cache) {
      for (const entry of entries) {
        if (entry.content !== undefined && (entry.path.startsWith('content/') || entry.path === MANIFEST_PATH || entry.path === INDEX_PATH)) {
          await ws.cache.put(shas.get(entry.path), entry.content);
        }
      }
    }
    const indexHtml = build.files[INDEX_PATH] ?? base.indexHtml ?? null;
    Object.assign(ws, { head: { commit: result.commit, tree: result.tree }, tree, files, imageManifest: manifest, indexHtml });
    return { ...result, warnings: build.warnings, changed: entries.length, paths: entries.map((e) => e.path) };
  }
}
