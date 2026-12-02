/**
 * Каталог персонажей: портреты, поиск, фильтры по значимости и расе.
 * Рассчитан на сотню героев: фильтры появляются, только когда есть из чего выбирать.
 */
import { getJSON } from '../core/data.js';
import { html, raw, loadStyle, setTitle, plural } from '../core/dom.js';
import { loadImageManifest, imageTag } from '../core/images.js';
import { filterCharacters, raceGroup, TIER_LABELS } from '../lib/characters.js';

const TIER_ORDER = Object.keys(TIER_LABELS);

function card(c) {
  return html`
    <li>
      <a class="char-card" href="#/characters/${c.id}">
        <span class="char-card-portrait">${raw(imageTag(c.portrait, { alt: '', sizes: '(min-width: 60rem) 15rem, (min-width: 40rem) 30vw, 46vw' }))}</span>
        <span class="char-card-name">${c.name}</span>
        ${c.role ? html`<span class="char-card-role">${c.role}</span>` : ''}
        ${c.race ? html`<span class="char-card-race">${raceGroup(c.race)}</span>` : ''}
      </a>
    </li>`;
}

function chipGroup(name, label, options, active) {
  if (options.length < 2) return '';
  return html`
    <div class="chips" role="group" aria-label="${label}" data-group="${name}">
      <button class="chip" type="button" data-value="" aria-pressed="${active === '' ? 'true' : 'false'}">Все</button>
      ${options.map(([value, text]) => html`<button class="chip" type="button" data-value="${value}" aria-pressed="${active === value ? 'true' : 'false'}">${text}</button>`)}
    </div>`;
}

export async function mount(root) {
  const [index] = await Promise.all([getJSON('characters'), loadImageManifest(), loadStyle('src/styles/views/characters.css')]);
  const list = index.characters;
  setTitle('Персонажи');

  const tiers = TIER_ORDER.filter((tier) => list.some((c) => c.tier === tier));
  const races = [...new Set(list.map((c) => raceGroup(c.race)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));
  const state = { tier: '', race: '', query: '' };

  root.innerHTML = String(html`
    <div class="page characters-page">
      <header class="page-head">
        <h1 tabindex="-1">Персонажи</h1>
        <p>${list.length} ${plural(list.length, ['анкета', 'анкеты', 'анкет'])}. Откройте героя, чтобы увидеть характеристики, силу, оружие и связи.</p>
      </header>
      <div class="catalog-controls">
        <label class="visually-hidden" for="char-search">Найти персонажа</label>
        <input class="field" id="char-search" type="search" placeholder="Имя, прозвище или роль" autocomplete="off">
        ${chipGroup('tier', 'Значимость', tiers.map((t) => [t, TIER_LABELS[t]]), state.tier)}
        ${chipGroup('race', 'Раса', races.map((r) => [r, r]), state.race)}
      </div>
      <div class="catalog-results" aria-live="polite"></div>
    </div>`);

  const results = root.querySelector('.catalog-results');
  function render() {
    const found = filterCharacters(list, state);
    if (!found.length) {
      results.innerHTML = '<p class="catalog-empty">Таких героев нет. Измените запрос или сбросьте фильтры.</p>';
      return;
    }
    const groups = tiers
      .map((tier) => ({ tier, items: found.filter((c) => c.tier === tier) }))
      .filter((g) => g.items.length);
    const showHeadings = groups.length > 1 || tiers.length > 1;
    results.innerHTML = String(html`${groups.map((g) => html`
      <section class="char-group">
        ${showHeadings ? html`<h2 class="char-group-title">${TIER_LABELS[g.tier]}</h2>` : ''}
        <ul class="char-grid">${g.items.map(card)}</ul>
      </section>`)}`);
  }
  render();

  root.querySelector('#char-search').addEventListener('input', (event) => {
    state.query = event.target.value;
    render();
  });
  root.querySelector('.catalog-controls').addEventListener('click', (event) => {
    const chip = event.target.closest('.chip');
    if (!chip) return;
    const group = chip.closest('[data-group]');
    state[group.dataset.group] = chip.dataset.value;
    group.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
    render();
  });
}
