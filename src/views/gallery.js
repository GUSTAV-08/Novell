/**
 * Галерея: плитка разной высоты, фильтр по видам, полноэкранный просмотр с листанием.
 * Адрес #/gallery/<id> сразу открывает нужный арт.
 */
import { getJSON } from '../core/data.js';
import { html, raw, loadStyle, setTitle, plural } from '../core/dom.js';
import { loadImageManifest, imageTag } from '../core/images.js';
import { galleryKinds, filterGallery } from '../lib/gallery.js';
import { openSequence } from '../ui/lightbox.js';

function slide(item, characterNames) {
  const links = [];
  if (item.volume !== undefined && item.chapter !== undefined) {
    links.push({ href: `#/read/${item.volume}/${item.chapter}`, text: item.chapterTitle ? `Глава: ${item.chapterTitle}` : 'Читать главу' });
  }
  for (const id of item.characters ?? []) {
    if (characterNames.has(id)) links.push({ href: `#/characters/${id}`, text: characterNames.get(id) });
  }
  return { image: item.image, title: item.title, label: item.label, links };
}

export async function mount(root, { params }) {
  const [gallery, characters] = await Promise.all([
    getJSON('gallery'),
    getJSON('characters'),
    loadImageManifest(),
    loadStyle('src/styles/views/gallery.css'),
  ]);
  const items = gallery.items;
  const characterNames = new Map(characters.characters.map((c) => [c.id, c.name]));
  const kinds = galleryKinds(items);
  let kind = '';
  setTitle('Галерея');

  root.innerHTML = String(html`
    <div class="page gallery-page">
      <header class="page-head">
        <h1 tabindex="-1">Галерея</h1>
        <p>${items.length} ${plural(items.length, ['иллюстрация', 'иллюстрации', 'иллюстраций'])}: обложки, сцены из глав, герои и карты. Нажмите на арт, чтобы открыть его целиком.</p>
      </header>
      ${kinds.length > 1 ? html`
        <div class="chips gallery-filter" role="group" aria-label="Что показать">
          <button class="chip" type="button" data-kind="" aria-pressed="true">Все</button>
          ${kinds.map((k) => html`<button class="chip" type="button" data-kind="${k.id}" aria-pressed="false">${k.label}</button>`)}
        </div>` : ''}
      <ul class="masonry"></ul>
    </div>`);

  const grid = root.querySelector('.masonry');
  let shown = items;

  function render() {
    shown = filterGallery(items, kind);
    grid.innerHTML = String(html`${shown.map((item, index) => html`
      <li class="tile">
        <button class="tile-open" type="button" data-index="${index}" aria-label="Открыть «${item.title}»">
          ${raw(imageTag(item.image, { alt: item.title, sizes: '(min-width: 70rem) 22rem, (min-width: 40rem) 45vw, 92vw' }))}
        </button>
        <p class="tile-caption">
          <span class="tile-label">${item.label}</span>
          <span class="tile-title">${item.title}</span>
        </p>
      </li>`)}`);
  }
  render();

  const open = (index) => openSequence(shown.map((item) => slide(item, characterNames)), index, {
    // Адрес следует за открытым артом — им можно поделиться
    onChange: (_, i) => history.replaceState(null, '', `#/gallery/${shown[i].id}`),
    onClose: () => {
      if (location.hash.startsWith('#/gallery/')) history.replaceState(null, '', '#/gallery');
      setTitle('Галерея');
    },
  });

  grid.addEventListener('click', (event) => {
    const button = event.target.closest('[data-index]');
    if (button) open(Number(button.dataset.index));
  });
  root.querySelector('.gallery-filter')?.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-kind]');
    if (!chip) return;
    kind = chip.dataset.kind;
    chip.parentElement.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
    render();
  });

  if (params.id) {
    const index = shown.findIndex((item) => item.id === params.id);
    if (index !== -1) open(index);
  }
}
