/**
 * Каркас: подсветка текущего раздела в навигации и поиск по всему сайту.
 */
import { getJSON } from '../core/data.js';
import { html, raw, $, $$ } from '../core/dom.js';
import { searchDocs } from '../lib/search.js';
import { emblem } from './icons.js';
import { initToasts, toast } from './toast.js';
import { initShare } from './share.js';
import { initSpoilerGates } from './spoiler-gates.js';
import { loadSound } from './sound.js';

const SECTION_OF_ROUTE = {
  toc: 'read',
  chapter: 'read',
  characters: 'characters',
  character: 'characters',
  codex: 'codex',
  'codex-category': 'codex',
  article: 'codex',
  map: 'map',
  'map-layer': 'map',
  gallery: 'gallery',
  'gallery-item': 'gallery',
  settings: 'settings',
  bookmarks: 'read',
};

const KIND_LABEL = { character: 'Персонаж', codex: 'Кодекс', chapter: 'Глава' };

export function setActiveRoute(routeName) {
  const section = SECTION_OF_ROUTE[routeName] ?? null;
  document.documentElement.dataset.route = routeName; // на <html>: так его можно выставить ещё до отрисовки (index.html)
  for (const link of $$('[data-section]')) {
    if (link.dataset.section === section) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

/* ---------------- Ошибки загрузки ---------------- */

export function renderError(outlet, error) {
  outlet.innerHTML = String(html`
    <div class="page">
      <div class="state" role="alert">
        ${raw(emblem)}
        <h2>Страница не загрузилась</h2>
        <p>${error?.name === 'DataError' ? error.message : 'Не удалось открыть раздел. Проверьте подключение к интернету и попробуйте ещё раз.'}</p>
        <button class="btn" type="button" data-retry>Попробовать снова</button>
      </div>
    </div>`);
  outlet.querySelector('[data-retry]')?.addEventListener('click', () => window.location.reload());
}

/* ---------------- Поиск ---------------- */

function initSearch() {
  const dialog = $('#search-dialog');
  const input = $('#search-input');
  const results = $('#search-results');
  const status = $('#search-status');
  if (!dialog || !input || !results) return;
  let docs = null;

  async function ensureDocs() {
    if (docs) return docs;
    try {
      docs = (await getJSON('search')).docs;
    } catch {
      results.innerHTML = '<li class="search-empty">Поиск сейчас недоступен: не удалось загрузить данные.</li>';
      docs = null;
    }
    return docs;
  }

  function renderResults() {
    const query = input.value.trim();
    if (!query) {
      results.innerHTML = '<li class="search-empty">Начните вводить: имя героя, место, существо или название главы.</li>';
      status.textContent = '';
      return;
    }
    const found = searchDocs(docs ?? [], query, { limit: 30 });
    status.textContent = found.length ? `Найдено: ${found.length}` : 'Ничего не найдено';
    if (!found.length) {
      results.innerHTML = String(html`<li class="search-empty">По запросу «${query}» ничего не найдено. Попробуйте другое слово или начало слова.</li>`);
      return;
    }
    results.innerHTML = String(html`${found.map((doc) => html`
      <li>
        <a href="${doc.href}" class="search-result">
          <span class="result-title">${doc.title}</span>
          <span class="result-kind">${KIND_LABEL[doc.type] ?? ''}</span>
          <span class="result-sub">${doc.sub}</span>
        </a>
      </li>`)}`);
  }

  // Стрелки: из поля — к первому результату, между результатами, с первого — обратно в поле
  function moveFocus(delta) {
    const links = $$('.search-result', results);
    if (!links.length) return;
    const index = links.indexOf(document.activeElement);
    const next = index + delta;
    if (next < 0) input.focus();
    else links[Math.min(next, links.length - 1)].focus();
  }

  async function open() {
    if (dialog.open) return;
    dialog.showModal();
    input.select();
    await ensureDocs();
    renderResults();
  }

  input.addEventListener('input', renderResults);
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveFocus(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveFocus(-1);
    } else if (event.key === 'Enter' && document.activeElement === input) {
      const first = $('.search-result', results);
      if (first) {
        event.preventDefault();
        first.click();
      }
    }
  });
  results.addEventListener('click', (event) => {
    if (event.target.closest('a')) dialog.close();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close(); // клик по затемнению
  });
  $('[data-search-close]', dialog)?.addEventListener('click', () => dialog.close());
  for (const button of $$('[data-open-search]')) button.addEventListener('click', open);

  document.addEventListener('keydown', (event) => {
    const typing = /^(input|textarea|select)$/i.test(event.target.tagName) || event.target.isContentEditable;
    if ((event.key === '/' && !typing) || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k')) {
      event.preventDefault();
      open();
    }
  });
}

/** Спойлеры ||…|| в текстах раскрываются по нажатию или клавишей Enter/пробел. */
function initSpoilers() {
  const reveal = (el) => {
    el.classList.add('is-revealed');
    el.removeAttribute('role');
    el.removeAttribute('tabindex');
    el.removeAttribute('aria-label');
  };
  document.addEventListener('click', (event) => {
    const spoiler = event.target.closest?.('.spoiler:not(.is-revealed)');
    if (spoiler) {
      event.preventDefault();
      reveal(spoiler);
    }
  });
  document.addEventListener('keydown', (event) => {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.matches?.('.spoiler:not(.is-revealed)')) {
      event.preventDefault();
      reveal(event.target);
    }
  });
}

/** Кнопка фонового звука в шапке: модуль звука загружается только по первому нажатию. */
function initSoundButton() {
  const button = $('[data-sound-toggle]');
  if (!button) return;
  // Состояние кнопки обновляет сам модуль звука — и при включении из панели «Аа» читалки
  button.addEventListener('click', async () => (await loadSound()).toggle());
}

/** Связь пропала или вернулась — коротко сообщаем, что сохранённое по-прежнему читается. */
function initConnectionNotices() {
  window.addEventListener('offline', () => toast('Нет подключения к интернету. Открытые раньше главы и страницы доступны без сети.'));
  window.addEventListener('online', () => toast('Связь восстановлена.'));
}

export function initShell() {
  initToasts();
  initSearch();
  initSpoilers();
  initSpoilerGates();
  initShare();
  initSoundButton();
  initConnectionNotices();
  // «Перейти к содержанию» не меняет адрес (иначе hash-маршрутизатор принял бы его за страницу)
  $('.skip-link')?.addEventListener('click', (event) => {
    event.preventDefault();
    $('#view')?.focus();
  });
}
