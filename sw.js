/*
 * Хроники Фрейдра — Service Worker: чтение без интернета.
 *
 * Что и как кэшируется:
 *   оболочка (index.html, src/**, манифест, иконки) — сначала сеть, без сети — сохранённая копия:
 *     после обновления сайта читатель сразу получает свежий код, а офлайн всё равно открывается;
 *   data/*.json, главы и статьи (content/**) — адреса с ?v=версия, поэтому берутся из кэша,
 *     а новая версия скачивается один раз и вытесняет старую;
 *   картинки (assets/img, assets/og) — тоже по версии (?v=отпечаток), не больше IMAGE_LIMIT штук;
 *   шрифты — из кэша (не меняются).
 * Запросы к другим сайтам (например, к GitHub API из админки) не трогаются.
 *
 * Имена кэшей совпадают с src/core/offline.js — там кнопка «Скачать книгу» в настройках.
 */
'use strict';

const CACHES = {
  shell: 'freydr-shell-v1',
  data: 'freydr-data-v1',
  content: 'freydr-content-v1',
  images: 'freydr-images-v1',
};
const DATA = ['site', 'book', 'characters', 'codex', 'gallery', 'map', 'search', 'images'];
const IMAGE_LIMIT = 180;
const NETWORK_TIMEOUT = 4000;

/* Список файлов оболочки пересобирает npm run build. */
/* shell:start */
const SHELL = [
  './',
  'manifest.webmanifest',
  'favicon.svg',
  'assets/icons/icon-192.png',
  'src/core/analytics.js',
  'src/core/data.js',
  'src/core/dom.js',
  'src/core/images.js',
  'src/core/offline.js',
  'src/core/router.js',
  'src/core/store.js',
  'src/lib/analytics.js',
  'src/lib/book.js',
  'src/lib/bookmarks.js',
  'src/lib/characters.js',
  'src/lib/codex.js',
  'src/lib/deploy-status.js',
  'src/lib/ebook.js',
  'src/lib/frontmatter.js',
  'src/lib/gallery.js',
  'src/lib/glossary.js',
  'src/lib/images.js',
  'src/lib/links.js',
  'src/lib/markdown.js',
  'src/lib/news.js',
  'src/lib/quotecard.js',
  'src/lib/reader.js',
  'src/lib/search.js',
  'src/lib/share.js',
  'src/lib/slug.js',
  'src/lib/social.js',
  'src/lib/spoilers.js',
  'src/lib/viewport.js',
  'src/lib/zip.js',
  'src/main.js',
  'src/styles/ambient.css',
  'src/styles/base.css',
  'src/styles/components.css',
  'src/styles/lightbox.css',
  'src/styles/quote-card.css',
  'src/styles/shell.css',
  'src/styles/tokens.css',
  'src/styles/views/bookmarks.css',
  'src/styles/views/characters.css',
  'src/styles/views/codex.css',
  'src/styles/views/gallery.css',
  'src/styles/views/home.css',
  'src/styles/views/map.css',
  'src/styles/views/reader.css',
  'src/styles/views/settings.css',
  'src/ui/ambient-sound.js',
  'src/ui/ambient.js',
  'src/ui/comments.js',
  'src/ui/danger.js',
  'src/ui/ebook-export.js',
  'src/ui/glossary.js',
  'src/ui/icons.js',
  'src/ui/lightbox.js',
  'src/ui/mode.js',
  'src/ui/news.js',
  'src/ui/next-chapter.js',
  'src/ui/quote-card.js',
  'src/ui/selection-menu.js',
  'src/ui/share.js',
  'src/ui/shell.js',
  'src/ui/sound.js',
  'src/ui/spoiler-gates.js',
  'src/ui/subscribe.js',
  'src/ui/toast.js',
  'src/views/article.js',
  'src/views/bookmarks.js',
  'src/views/chapter.js',
  'src/views/character.js',
  'src/views/characters.js',
  'src/views/codex.js',
  'src/views/gallery.js',
  'src/views/home.js',
  'src/views/map.js',
  'src/views/not-found.js',
  'src/views/settings.js',
  'src/views/toc.js',
];
/* shell:end */

const SCOPE = new URL(self.registration.scope);
const isLocal = (url) => url.origin === SCOPE.origin && url.pathname.startsWith(SCOPE.pathname);
const relPath = (url) => decodeURIComponent(url.pathname.slice(SCOPE.pathname.length));

/* ---------------- Установка и активация ---------------- */

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(CACHES.shell);
    // По одному файлу: отсутствие одного файла не должно срывать установку
    await Promise.all(SHELL.map((path) => shell.add(new Request(path, { cache: 'reload' })).catch(() => {})));
    try {
      const response = await fetch('data/build.json', { cache: 'no-cache' });
      if (response.ok) {
        const data = await caches.open(CACHES.data);
        await data.put('data/build.json', response.clone());
        const { version } = await response.json();
        await Promise.all(DATA.map((name) => saveVersioned(data, new Request(`data/${name}.json?v=${version}`)).catch(() => {})));
      }
    } catch {
      // нет сети — данные сохранятся при первом открытии страниц
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set(Object.values(CACHES));
    for (const name of await caches.keys()) {
      if (name.startsWith('freydr-') && !keep.has(name)) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

/* ---------------- Стратегии ---------------- */

function timeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((value) => { clearTimeout(timer); resolve(value); }, (error) => { clearTimeout(timer); reject(error); });
  });
}

/** Кладёт ответ в кэш, убирая прежние версии того же файла (другие ?v=…). */
async function putReplacing(cache, request, response) {
  for (const old of await cache.keys(request, { ignoreSearch: true })) {
    if (old.url !== request.url) await cache.delete(old);
  }
  await cache.put(request, response);
}

async function saveVersioned(cache, request) {
  if (await cache.match(request)) return;
  const response = await fetch(request);
  if (response.ok) await putReplacing(cache, request, response);
}

/** Сначала сеть (с тайм-аутом), без сети — копия из кэша; удачный ответ обновляет копию. */
async function networkFirst(event, cacheName, { ignoreSearch = false, fallback = null } = {}) {
  const { request } = event;
  const cache = await caches.open(cacheName);
  const network = fetch(request).then(async (response) => {
    if (response.ok && response.type === 'basic') await cache.put(fallback && request.mode === 'navigate' ? fallback : request, response.clone());
    return response;
  });
  event.waitUntil(network.catch(() => {}));
  try {
    return await timeout(network, NETWORK_TIMEOUT);
  } catch {
    const copy = (await cache.match(request, { ignoreSearch })) ?? (fallback ? await cache.match(fallback) : undefined);
    return copy ?? network; // копии нет — ждём сеть дальше
  }
}

/** Файлы с версией в адресе: из кэша, иначе из сети; без сети — хотя бы прежняя версия. */
async function versioned(event, cacheName, { limit = 0 } = {}) {
  const { request } = event;
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  try {
    const response = await fetch(request);
    if (response.ok && response.type === 'basic') {
      event.waitUntil(putReplacing(cache, request, response.clone()).then(() => (limit ? trim(cache, limit) : undefined)));
    }
    return response;
  } catch (error) {
    const old = await cache.match(request, { ignoreSearch: true });
    if (old) return old;
    throw error;
  }
}

async function cacheFirst(event, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(event.request);
  if (hit) return hit;
  const response = await fetch(event.request);
  if (response.ok && response.type === 'basic') event.waitUntil(cache.put(event.request, response.clone()));
  return response;
}

async function trim(cache, limit) {
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - limit))) await cache.delete(key);
}

/** Картинки нет ни в сети, ни в кэше — прозрачная заглушка: под ней видна размытая подложка. */
function blankImage() {
  return new Response('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>', {
    headers: { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' },
  });
}

/** Страница-превью s/…html без сети: сразу переводим в приложение. */
function shareRedirect(path) {
  const route = path.replace(/^s\//, '').replace(/\.html$/, '');
  const target = `${'../'.repeat(route.split('/').length)}#/${route}`;
  return new Response(`<!doctype html><meta charset="utf-8"><script>location.replace(${JSON.stringify(target)})</script>`, {
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}

/* ---------------- Маршрутизация запросов ---------------- */

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (!isLocal(url)) return;
  const path = relPath(url);

  // deploy.json — что сейчас выложено (для админки): только из сети, никогда из кэша
  if (path === 'sw.js' || path === 'deploy.json') return;
  if (path.startsWith('s/')) {
    event.respondWith(fetch(request).catch(() => shareRedirect(path)));
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(event, CACHES.shell, { ignoreSearch: true, fallback: './' }));
    return;
  }
  if (path === 'data/build.json') {
    event.respondWith(networkFirst(event, CACHES.data, { ignoreSearch: true }));
    return;
  }
  if (path.startsWith('data/') || path.startsWith('content/')) {
    const cacheName = path.startsWith('data/') ? CACHES.data : CACHES.content;
    event.respondWith(url.searchParams.has('v') ? versioned(event, cacheName) : networkFirst(event, cacheName, { ignoreSearch: true }));
    return;
  }
  if (path.startsWith('assets/img/') || path.startsWith('assets/og/')) {
    const image = url.searchParams.has('v') ? versioned(event, CACHES.images, { limit: IMAGE_LIMIT }) : networkFirst(event, CACHES.images);
    event.respondWith(image.catch(blankImage));
    return;
  }
  if (path.startsWith('assets/fonts/') || path.startsWith('assets/icons/')) {
    event.respondWith(cacheFirst(event, CACHES.shell));
    return;
  }
  event.respondWith(networkFirst(event, CACHES.shell));
});
