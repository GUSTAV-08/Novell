/**
 * Временная страница для разделов, которые переезжают в новый дизайн на этапе 4 (карта, галерея).
 * Показывает, что уже есть в данных, и ведёт обратно.
 */
import { getJSON } from '../core/data.js';
import { html, raw, setTitle } from '../core/dom.js';
import { emblem } from '../ui/icons.js';

const SECTIONS = {
  map: { title: 'Карта мира', stage: 'этапе 4', fact: (b) => `Слоёв карты: ${b.counts.mapLayers}.` },
  gallery: { title: 'Галерея', stage: 'этапе 4', fact: (b) => `Иллюстраций: ${b.counts.gallery}.` },
};

const ROUTE_SECTION = {
  map: 'map', 'map-layer': 'map',
  gallery: 'gallery', 'gallery-item': 'gallery',
};

export async function mount(root, { name }) {
  const section = SECTIONS[ROUTE_SECTION[name]] ?? SECTIONS.map;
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
