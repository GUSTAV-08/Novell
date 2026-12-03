/**
 * Кодекс: все разделы (#/codex) и отдельный раздел (#/codex/bestiary).
 * Мгновенный поиск, фильтр по регионам, сортировка бестиария по опасности.
 */
import { getJSON } from '../core/data.js';
import { html, raw, loadStyle, setTitle, plural } from '../core/dom.js';
import { searchDocs } from '../lib/search.js';
import { groupArticles } from '../lib/codex.js';
import { emblem } from '../ui/icons.js';
import { dangerHtml } from '../ui/danger.js';
import { gateBlock } from '../ui/spoiler-gates.js';
import { escapeHtml } from '../lib/markdown.js';

const PREVIEW_COUNT = 6;

const articleWord = (n) => plural(n, ['статья', 'статьи', 'статей']);

function row(article, { showCategory = null, showRegion = true } = {}) {
  const meta = [
    showCategory ? html`<span>${showCategory}</span>` : '',
    showRegion && article.region ? html`<span>${article.region}</span>` : '',
  ].filter(Boolean);
  return html`
    <li>
      <a class="codex-row" href="#/codex/${article.category}/${article.id}">
        <span class="codex-row-title">${article.title}</span>
        ${article.excerpt ? html`<span class="codex-row-excerpt">${article.unlockChapter
    ? raw(gateBlock(article.unlockChapter, escapeHtml(article.excerpt), { tag: 'span', isStatic: true }))
    : article.excerpt}</span>` : ''}
        ${meta.length || article.danger ? html`
          <span class="codex-row-meta">${meta}${article.danger ? raw(dangerHtml(article.danger, { label: false })) : ''}</span>` : ''}
      </a>
    </li>`;
}

function categoryNav(categories, active, total) {
  return html`
    <nav class="codex-cats" aria-label="Разделы Кодекса">
      <a class="chip" href="#/codex"${active ? '' : raw(' aria-current="page"')}>Все разделы <span class="chip-count">${total}</span></a>
      ${categories.map((c) => html`<a class="chip" href="#/codex/${c.id}"${active?.id === c.id ? raw(' aria-current="page"') : ''}>${c.title} <span class="chip-count">${c.count}</span></a>`)}
    </nav>`;
}

function notFound(root, id) {
  setTitle('Раздел не найден');
  root.innerHTML = String(html`
    <div class="page"><div class="state">
      ${raw(emblem)}
      <h1 tabindex="-1">Такого раздела нет</h1>
      <p>Раздел «${id}» не найден в Кодексе.</p>
      <a class="btn" href="#/codex">Все разделы</a>
    </div></div>`);
}

export async function mount(root, { params }) {
  const [codex] = await Promise.all([getJSON('codex'), loadStyle('src/styles/views/codex.css')]);
  const categories = codex.categories.filter((c) => c.count > 0);
  const active = params.category ? categories.find((c) => c.id === params.category) : null;
  if (params.category && !active) {
    notFound(root, params.category);
    return;
  }
  const articles = active ? codex.articles.filter((a) => a.category === active.id) : codex.articles;
  const hasDanger = Boolean(active) && articles.some((a) => a.danger?.level != null);
  setTitle(active?.title ?? 'Кодекс', active ? 'Кодекс' : '');

  const state = { query: '', group: '', sort: 'order' };

  root.innerHTML = String(html`
    <div class="page codex-page">
      ${active ? html`<nav class="crumbs" aria-label="Навигация"><a href="#/codex">Кодекс</a><span aria-hidden="true">/</span><span>${active.title}</span></nav>` : ''}
      <header class="page-head">
        <h1 tabindex="-1">${active?.title ?? 'Кодекс'}</h1>
        <p>${active
          ? `${active.description ?? ''} ${active.count} ${articleWord(active.count)}.`
          : `${codex.articles.length} ${articleWord(codex.articles.length)} о землях, народах, чудовищах и преданиях мира Фрейдра.`}</p>
      </header>
      ${categoryNav(categories, active, codex.articles.length)}
      <div class="codex-tools">
        <label class="visually-hidden" for="codex-search">Найти в Кодексе</label>
        <input class="field" id="codex-search" type="search" placeholder="${active ? `Искать в разделе «${active.title}»` : 'Искать во всём Кодексе'}" autocomplete="off">
        ${active?.groupBy ? html`
          <div class="chips" role="group" aria-label="Регион" data-filter="group">
            <button class="chip" type="button" data-value="" aria-pressed="true">Все регионы</button>
            ${groupArticles(articles, active).map((g) => html`<button class="chip" type="button" data-value="${g.group}" aria-pressed="false">${g.group}</button>`)}
          </div>` : ''}
        ${hasDanger ? html`
          <label class="codex-sort">Порядок
            <select data-filter="sort">
              <option value="order">как в Кодексе</option>
              <option value="danger">сначала самые опасные</option>
              <option value="title">по алфавиту</option>
            </select>
          </label>` : ''}
      </div>
      <div class="codex-results" aria-live="polite"></div>
    </div>`);

  const results = root.querySelector('.codex-results');
  const categoryTitle = new Map(codex.categories.map((c) => [c.id, c.title]));
  let fullText = null; // search.json подгружается при первом запросе

  function sortList(list) {
    if (state.sort === 'title') return [...list].sort((a, b) => a.title.localeCompare(b.title, 'ru'));
    if (state.sort === 'danger') return [...list].sort((a, b) => (b.danger?.level ?? -1) - (a.danger?.level ?? -1) || a.title.localeCompare(b.title, 'ru'));
    return list;
  }

  function render() {
    let list = articles;
    if (state.group) list = list.filter((a) => (a[active.groupBy] ?? 'Прочее') === state.group);

    if (state.query.trim()) {
      const docs = list.map((a) => ({ ...a, text: [...(a.aliases ?? []), ...(a.tags ?? []), a.excerpt, fullText?.get(`${a.category}/${a.id}`) ?? ''].join(' ') }));
      const found = searchDocs(docs, state.query, { limit: 100 });
      results.innerHTML = found.length
        ? String(html`<p class="codex-count">${found.length} ${articleWord(found.length)}</p><ul class="codex-list">${found.map((a) => row(a, { showCategory: active ? null : categoryTitle.get(a.category) }))}</ul>`)
        : String(html`<p class="catalog-empty">По запросу «${state.query.trim()}» ничего не нашлось. Попробуйте начало слова или другое название.</p>`);
      return;
    }

    if (!active) {
      // Все разделы: по нескольку статей из каждого
      results.innerHTML = String(html`${categories.map((c) => {
        const inCategory = codex.articles.filter((a) => a.category === c.id);
        return html`
          <section class="codex-section" aria-labelledby="cat-${c.id}">
            <div class="section-head">
              <h2 id="cat-${c.id}"><a href="#/codex/${c.id}">${c.title}</a></h2>
              <a class="text-link" href="#/codex/${c.id}">${inCategory.length > PREVIEW_COUNT ? `Все ${inCategory.length} ${articleWord(inCategory.length)}` : 'Открыть раздел'}</a>
            </div>
            ${c.description ? html`<p class="codex-section-desc">${c.description}</p>` : ''}
            <ul class="codex-list">${inCategory.slice(0, PREVIEW_COUNT).map((a) => row(a))}</ul>
          </section>`;
      })}`);
      return;
    }

    const groups = groupArticles(sortList(list), active);
    results.innerHTML = String(html`${groups.map((g) => html`
      <section class="codex-group">
        ${g.group ? html`
          <h2 class="codex-group-title">${active.groupLinks?.[g.group]
            ? html`<a href="#/codex/${active.groupLinks[g.group]}" title="Статья о регионе">${g.group}</a>`
            : g.group}<span class="codex-group-count">${g.articles.length}</span></h2>` : ''}
        <ul class="codex-list">${g.articles.map((a) => row(a, { showRegion: !active.groupBy }))}</ul>
      </section>`)}`);
  }
  render();

  const search = root.querySelector('#codex-search');
  search.addEventListener('input', () => {
    state.query = search.value;
    render();
  });
  search.addEventListener('focus', async () => {
    if (fullText) return;
    try {
      const { docs } = await getJSON('search');
      fullText = new Map(docs.filter((d) => d.type === 'codex').map((d) => [`${d.category}/${d.id}`, d.text]));
      if (state.query) render();
    } catch {
      // Без полного текста ищем по названиям и выдержкам.
    }
  }, { once: true });
  root.querySelector('[data-filter="group"]')?.addEventListener('click', (event) => {
    const chip = event.target.closest('.chip');
    if (!chip) return;
    state.group = chip.dataset.value;
    chip.parentElement.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
    render();
  });
  root.querySelector('[data-filter="sort"]')?.addEventListener('change', (event) => {
    state.sort = event.target.value;
    render();
  });
}
