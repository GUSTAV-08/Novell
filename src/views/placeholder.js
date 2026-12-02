/**
 * Временная страница для разделов, которые переезжают в новый дизайн на этапах 2–4.
 * Показывает, что уже есть в данных, и ведёт обратно.
 */
import { getJSON } from '../core/data.js';
import { html, raw, setTitle, plural } from '../core/dom.js';
import { emblem } from '../ui/icons.js';

const SECTIONS = {
  read: { title: 'Читальня', stage: 'этапе 2', fact: (b) => `В книге ${b.counts.chapters} ${plural(b.counts.chapters, ['глава', 'главы', 'глав'])}.` },
  characters: { title: 'Персонажи', stage: 'этапе 3', fact: (b) => `Анкет героев: ${b.counts.characters}.` },
  codex: { title: 'Кодекс', stage: 'этапе 3', fact: (b) => `Статей о мире: ${b.counts.articles}.` },
  map: { title: 'Карта мира', stage: 'этапе 4', fact: (b) => `Слоёв карты: ${b.counts.mapLayers}.` },
  gallery: { title: 'Галерея', stage: 'этапе 4', fact: (b) => `Иллюстраций: ${b.counts.gallery}.` },
};

const ROUTE_SECTION = {
  toc: 'read', chapter: 'read',
  characters: 'characters', character: 'characters',
  codex: 'codex', 'codex-category': 'codex', article: 'codex',
  map: 'map', 'map-layer': 'map',
  gallery: 'gallery', 'gallery-item': 'gallery',
};

export async function mount(root, { name }) {
  const section = SECTIONS[ROUTE_SECTION[name]] ?? SECTIONS.read;
  const build = await getJSON('build');
  setTitle(section.title);
  root.innerHTML = String(html`
    <div class="page">
      <header class="page-head">
        <h1 tabindex="-1">${section.title}</h1>
      </header>
      <div class="state">
        ${raw(emblem)}
        <h2>Раздел переносится в новый дизайн</h2>
        <p>${section.fact(build)} Новая версия раздела появится на ${section.stage} пересборки сайта.</p>
        <a class="btn" href="#/">На главную</a>
      </div>
    </div>`);
}
