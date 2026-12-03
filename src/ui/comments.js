/**
 * Комментарии под главой — Giscus (GitHub Discussions репозитория сайта).
 *
 * Скрипт giscus.app грузится лениво: в «Стандарте» — когда читатель докрутил до конца главы,
 * в «Лайте» — по кнопке. Без сети — подсказка, текст главы это не задерживает.
 * Тема обсуждения следует за темой читалки («Обсидиан», «Сепия», «Пергамент»).
 *
 * Настройки — content/site.json → comments: { repo, repoId, category, categoryId }.
 * categoryId можно не указывать: сайт спросит его у giscus.app сам.
 */
import { escapeHtml } from '../lib/markdown.js';
import { icons } from './icons.js';

const GISCUS = 'https://giscus.app';
const READER_THEMES = { obsidian: 'obsidian', sepia: 'sepia', parchment: 'parchment' };
const CATEGORY_TTL = 7 * 86400000;

export const giscusTheme = (readerTheme, siteUrl) => `${siteUrl}assets/giscus/${READER_THEMES[readerTheme] ?? 'obsidian'}.css`;

/** Обсуждение главы: стабильное название, не зависящее от переименований главы. */
export const discussionTerm = (volume, chapterId) => `Том ${volume}, глава ${chapterId}`;

async function resolveCategory(config) {
  if (config.categoryId) return { id: config.categoryId, name: config.category };
  const key = `freydr:giscus:${config.repo}`;
  try {
    const cached = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (cached?.id && Date.now() - cached.at < CATEGORY_TTL) return cached;
  } catch {
    // нет хранилища — спросим заново
  }
  try {
    const response = await fetch(`${GISCUS}/api/discussions/categories?repo=${encodeURIComponent(config.repo)}`);
    if (!response.ok) return null;
    const list = (await response.json()).categories ?? [];
    const pick = list.find((c) => c.name === config.category) ?? list.find((c) => /announce|объявл/i.test(c.name)) ?? list[0];
    if (!pick) return null;
    const value = { id: pick.id, name: pick.name, at: Date.now() };
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // ignore
    }
    return value;
  } catch {
    return null;
  }
}

/**
 * @param {HTMLElement} section — <section class="comments"> в конце главы
 * @param {{ term: string, site: object, readerTheme: () => string, lite: () => boolean }} options
 * @returns {() => void} снять наблюдателей
 */
export function mountComments(section, { term, site, readerTheme, lite }) {
  const config = site?.comments;
  if (!config?.repo || !config?.repoId || !site?.url) {
    section.remove();
    return () => {};
  }
  const body = section.querySelector('.comments-body');
  let loaded = false;
  let observer = null;

  const note = (text, button = '') => {
    body.innerHTML = `<p class="comments-note">${escapeHtml(text)}</p>${button}`;
  };

  async function load() {
    if (loaded) return;
    if (navigator.onLine === false) {
      note('Комментарии появятся, когда будет интернет.');
      window.addEventListener('online', load, { once: true });
      return;
    }
    loaded = true;
    observer?.disconnect();
    note('Загружаем обсуждение…');
    const category = await resolveCategory(config);
    if (!category) {
      loaded = false;
      note('Обсуждение скоро откроется.');
      console.info('Giscus: не удалось определить категорию обсуждений. Укажите comments.categoryId в content/site.json (см. README).');
      return;
    }
    body.innerHTML = '<div class="giscus"></div>';
    const script = document.createElement('script');
    script.src = `${GISCUS}/client.js`;
    script.async = true;
    script.crossOrigin = 'anonymous';
    const attrs = {
      repo: config.repo,
      'repo-id': config.repoId,
      category: category.name ?? config.category ?? '',
      'category-id': category.id,
      mapping: 'specific',
      term,
      strict: '1',
      'reactions-enabled': '1',
      'emit-metadata': '0',
      'input-position': 'top',
      theme: giscusTheme(readerTheme(), site.url),
      lang: 'ru',
      loading: 'lazy',
    };
    for (const [name, value] of Object.entries(attrs)) script.setAttribute(`data-${name}`, value);
    body.append(script);
  }

  // Читалка сменила тему — обсуждение перекрашивается без перезагрузки
  const onTheme = () => {
    const frame = section.querySelector('iframe.giscus-frame');
    frame?.contentWindow?.postMessage({ giscus: { setConfig: { theme: giscusTheme(readerTheme(), site.url) } } }, GISCUS);
  };
  window.addEventListener('freydr:reader-theme', onTheme);

  if (lite()) {
    note('В режиме «Лайт» обсуждение загружается по кнопке — так экономится трафик.',
      `<button class="btn btn-small" type="button" data-load-comments>${icons.comment}Показать комментарии</button>`);
    body.querySelector('[data-load-comments]').addEventListener('click', load);
  } else if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) load();
    }, { rootMargin: '600px 0px' });
    observer.observe(section);
  } else {
    load();
  }

  return () => {
    observer?.disconnect();
    window.removeEventListener('freydr:reader-theme', onTheme);
    window.removeEventListener('online', load);
  };
}
