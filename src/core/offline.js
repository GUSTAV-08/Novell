/**
 * Чтение без интернета: регистрация Service Worker (sw.js) и сохранение всей книги на устройство.
 * Уже открытые главы и страницы sw.js сохраняет сам; здесь — кнопка «Скачать книгу» в настройках.
 * Имена кэшей совпадают с sw.js.
 */
import { getJSON, buildVersion } from './data.js';

export const CACHES = {
  shell: 'freydr-shell-v1',
  data: 'freydr-data-v1',
  content: 'freydr-content-v1',
  images: 'freydr-images-v1',
};
const DATA = ['site', 'book', 'characters', 'codex', 'gallery', 'map', 'search', 'images'];
const PARALLEL = 6;

export const offlineSupported = () => 'serviceWorker' in navigator && 'caches' in window && window.isSecureContext;

export function registerServiceWorker() {
  if (!offlineSupported()) return;
  // После загрузки страницы: первый показ не делит сеть с фоновым сохранением файлов
  const register = () => navigator.serviceWorker.register('sw.js').catch((error) => console.warn('Service Worker не зарегистрирован:', error));
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

/** Адреса всех текстов сайта в том виде, в каком их запрашивают страницы (с ?v=версия). */
async function offlineUrls() {
  const [version, book, characters, codex] = await Promise.all([buildVersion(), getJSON('book'), getJSON('characters'), getJSON('codex')]);
  const versioned = (item) => `${item.file}?v=${item.hash}`;
  return {
    data: DATA.map((name) => `data/${name}.json?v=${version}`),
    chapters: book.volumes.flatMap((volume) => volume.chapters.map(versioned)),
    other: [...characters.characters.map(versioned), ...codex.articles.map(versioned)],
  };
}

/** Сколько глав уже на устройстве и сколько места занято. */
export async function offlineStatus() {
  if (!offlineSupported()) return { supported: false };
  const { chapters } = await offlineUrls();
  const cache = await caches.open(CACHES.content);
  const found = await Promise.all(chapters.map((url) => cache.match(url)));
  const estimate = await navigator.storage?.estimate?.().catch(() => null);
  return {
    supported: true,
    chapters: chapters.length,
    saved: found.filter(Boolean).length,
    usage: estimate?.usage ?? null,
  };
}

async function putReplacing(cache, url, response) {
  const absolute = new URL(url, document.baseURI).href;
  for (const old of await cache.keys(absolute, { ignoreSearch: true })) {
    if (old.url !== absolute) await cache.delete(old);
  }
  await cache.put(absolute, response);
}

/**
 * Сохраняет книгу, анкеты и Кодекс (только тексты; картинки — по мере просмотра).
 * @param {{ onProgress?: (done: number, total: number) => void }} [options]
 */
export async function saveForOffline({ onProgress } = {}) {
  const urls = await offlineUrls();
  navigator.storage?.persist?.().catch(() => {}); // просим браузер не удалять копию при нехватке места
  const jobs = [
    ...urls.data.map((url) => [CACHES.data, url]),
    ...urls.chapters.map((url) => [CACHES.content, url]),
    ...urls.other.map((url) => [CACHES.content, url]),
  ];
  const opened = new Map();
  let done = 0;
  let failed = 0;
  let next = 0;
  async function worker() {
    while (next < jobs.length) {
      const [name, url] = jobs[next];
      next += 1;
      try {
        if (!opened.has(name)) opened.set(name, caches.open(name));
        const cache = await opened.get(name);
        if (!(await cache.match(url))) {
          const response = await fetch(url);
          if (!response.ok) throw new Error(String(response.status));
          await putReplacing(cache, url, response);
        }
      } catch {
        failed += 1;
      }
      done += 1;
      onProgress?.(done, jobs.length);
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  return { total: jobs.length, failed };
}

/** Удаляет сохранённые главы, статьи и картинки (сам сайт по-прежнему откроется без сети). */
export async function clearOffline() {
  await Promise.all([caches.delete(CACHES.content), caches.delete(CACHES.images)]);
}
