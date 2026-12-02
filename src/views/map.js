/**
 * Интерактивная карта: слои, приближение (колесо, щипок, двойное касание, кнопки, клавиши)
 * и перетаскивание. Сначала грузится лёгкая версия слоя, при приближении — полная.
 * Поддерживает растровые слои (image) и векторные (svg) — для будущей перерисовки карты.
 */
import { getJSON } from '../core/data.js';
import { html, raw, loadStyle, setTitle } from '../core/dom.js';
import { loadImageManifest, imageInfo, imageAttrs, isLite, IMAGE_ROOT } from '../core/images.js';
import { fitView, clampView, zoomAt, centerOf, viewAtCenter } from '../lib/viewport.js';
import { escapeHtml } from '../lib/markdown.js';

const MAX_ZOOM = 8; // во сколько раз можно приблизить относительно «вся карта»
const MAX_NATIVE = 2;

let onRoute = null;
export function update(info) {
  onRoute?.(info);
} // но не крупнее двойного размера исходника — дальше только пиксели

function layerSource(layer, manifest) {
  if (layer.svg) {
    const width = layer.width ?? 2000;
    return { kind: 'svg', width, height: layer.height ?? 1000, steps: [{ w: Infinity, url: layer.svg }] };
  }
  const info = imageInfo(layer.image);
  if (!info || !imageAttrs(manifest, layer.image)) return null;
  return {
    kind: 'image',
    width: info.w,
    height: info.h,
    color: info.color,
    steps: info.widths.map((w) => ({ w, url: `${IMAGE_ROOT}${layer.image}-${w}.webp${info.fp ? `?v=${info.fp}` : ''}` })),
  };
}

/** Наименьшая ступень, которой хватает для текущего масштаба (иначе — самая крупная). */
function stepFor(source, displayWidth) {
  return source.steps.find((s) => s.w >= displayWidth * 0.9) ?? source.steps.at(-1);
}

export async function mount(root, { params }) {
  const [map, manifest] = await Promise.all([getJSON('map'), loadImageManifest(), loadStyle('src/styles/views/map.css')]);
  const layers = map.layers.filter((layer) => layerSource(layer, manifest));
  let layer = layers.find((l) => l.id === params.layer) ?? layers.find((l) => l.id === map.defaultLayer) ?? layers[0];
  setTitle(layer?.name, 'Карта');

  root.innerHTML = String(html`
    <div class="map-page">
      <div class="map-bar">
        <h1 class="map-title" tabindex="-1">${map.title ?? 'Карта мира'}</h1>
        <div class="map-layers" role="group" aria-label="Слой карты">
          ${layers.map((l) => html`<button class="chip" type="button" data-layer="${l.id}" aria-pressed="${l.id === layer.id}">${l.name}</button>`)}
        </div>
      </div>
      <div class="map-stage" tabindex="0" role="application" aria-roledescription="карта"
           aria-label="Карта мира. Перетаскивайте, чтобы двигать; колесо, щипок, двойное касание или клавиши плюс и минус — приблизить; ноль — вся карта.">
        <div class="map-canvas">
          <img class="map-image" alt="" draggable="false" decoding="async">
          <div class="map-markers"></div>
        </div>
        <div class="map-controls">
          <button class="icon-button" type="button" data-zoom="in" aria-label="Приблизить">+</button>
          <button class="icon-button" type="button" data-zoom="out" aria-label="Отдалить">−</button>
          <button class="icon-button" type="button" data-zoom="fit" aria-label="Показать всю карту">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>
          </button>
        </div>
        <p class="map-hint">Тяните, чтобы двигать. Колесо или два пальца — приблизить.</p>
        <p class="map-offline" role="status" hidden>Этот слой карты ещё не сохранён на устройстве. Откройте его, когда появится интернет, — дальше он будет доступен и без сети.</p>
      </div>
    </div>`);

  const stage = root.querySelector('.map-stage');
  const canvas = root.querySelector('.map-canvas');
  const image = root.querySelector('.map-image');
  const markersEl = root.querySelector('.map-markers');
  const hint = root.querySelector('.map-hint');
  const offlineNote = root.querySelector('.map-offline');
  // Без сети вместо несохранённой картинки приходит пустая заглушка (sw.js) — объясняем, что случилось
  const isBlank = (img) => img.naturalWidth <= 1;
  image.addEventListener('load', () => { offlineNote.hidden = !isBlank(image); });
  image.addEventListener('error', () => { offlineNote.hidden = false; });

  let source = null;
  let view = { scale: 1, x: 0, y: 0 };
  let fit = 1;
  let loadedWidth = 0; // ширина загруженной версии слоя
  const box = () => ({ width: stage.clientWidth, height: stage.clientHeight });
  const content = () => ({ width: source.width, height: source.height });
  const limits = () => ({ min: fit, max: Math.max(fit * 2, Math.min(fit * MAX_ZOOM, MAX_NATIVE)) });

  function apply() {
    view = clampView(view, box(), content(), limits());
    canvas.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
    canvas.style.setProperty('--inverse', String(1 / view.scale));
    stage.classList.toggle('is-zoomed', view.scale > fit * 1.01);
    // Подгружаем более чёткую ступень, когда приближение её требует (в Лайте — без учёта ретины)
    const density = isLite() ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    const step = stepFor(source, view.scale * source.width * density);
    if (step.w > loadedWidth) {
      loadedWidth = step.w;
      const loader = new Image();
      loader.onload = () => {
        if (!isBlank(loader) && image.dataset.current === layer.id && step.w >= loadedWidth) image.src = step.url;
      };
      loader.src = step.url;
    }
  }

  let animation = 0;
  function animateTo(target, duration = 220) {
    cancelAnimationFrame(animation);
    const from = { ...view };
    const to = clampView(target, box(), content(), limits());
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const e = 1 - (1 - t) ** 3;
      view = { scale: from.scale + (to.scale - from.scale) * e, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e };
      apply();
      if (t < 1) animation = requestAnimationFrame(tick);
    };
    animation = requestAnimationFrame(tick);
  }

  function renderMarkers() {
    const markers = (map.markers ?? []).filter((m) => !m.layers || m.layers.includes(layer.id));
    markersEl.innerHTML = markers.map((m) => {
      const label = escapeHtml(m.label ?? '');
      const inner = `<span class="map-marker-dot"></span><span class="map-marker-label">${label}</span>`;
      const style = `left:${m.x * 100}%;top:${m.y * 100}%`;
      return m.href
        ? `<a class="map-marker" href="${escapeHtml(m.href)}" style="${style}">${inner}</a>`
        : `<span class="map-marker" style="${style}">${inner}</span>`;
    }).join('');
  }

  /** Смена слоя: смотрим в ту же точку мира с тем же приближением. */
  function selectLayer(next, { keepView = true } = {}) {
    const previous = source && keepView ? { center: centerOf(view, box(), content()), zoom: view.scale / fit } : null;
    layer = next;
    source = layerSource(layer, manifest);
    canvas.style.width = `${source.width}px`;
    canvas.style.height = `${source.height}px`;
    image.dataset.current = layer.id;
    image.style.backgroundColor = source.color ?? '';
    fit = fitView(box(), content()).scale;
    const first = stepFor(source, fit * source.width * (isLite() ? 1 : Math.min(window.devicePixelRatio || 1, 2)));
    loadedWidth = first.w;
    offlineNote.hidden = true;
    image.src = first.url;
    image.alt = `${map.title ?? 'Карта мира'}: ${layer.name}`;
    fit = fitView(box(), content()).scale;
    view = previous ? viewAtCenter(previous.center, previous.zoom * fit, box(), content()) : fitView(box(), content());
    apply();
    renderMarkers();
    root.querySelectorAll('.map-layers [data-layer]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.layer === layer.id)));
    setTitle(layer.name, 'Карта');
    // Адрес слоя без перерисовки страницы
    history.replaceState(null, '', `#/map/${layer.id}`);
  }

  if (!layer) {
    stage.innerHTML = '<p class="catalog-empty">Слои карты не найдены. Проверьте content/map/map.json и запустите «npm run images».</p>';
    return undefined;
  }
  selectLayer(layer, { keepView: false });

  /* ---------- Указатели: перетаскивание и щипок ---------- */
  const pointers = new Map();
  let last = null; // { x, y, dist }
  const midpoint = () => {
    const [a, b] = [...pointers.values()];
    return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dist: Math.hypot(a.x - b.x, a.y - b.y) } : { x: a.x, y: a.y, dist: 0 };
  };
  const local = (event) => {
    const rect = stage.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  stage.addEventListener('pointerdown', (event) => {
    if (event.target.closest('.map-controls, .map-marker')) return;
    stage.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, local(event));
    last = midpoint();
    cancelAnimationFrame(animation);
    stage.classList.add('is-dragging');
    hint.classList.add('is-hidden');
  });
  stage.addEventListener('pointermove', (event) => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, local(event));
    const now = midpoint();
    let next = { ...view, x: view.x + now.x - last.x, y: view.y + now.y - last.y };
    if (pointers.size === 2 && last.dist > 0) next = zoomAt(next, now.dist / last.dist, now);
    view = next;
    last = now;
    apply();
  });
  const release = (event) => {
    pointers.delete(event.pointerId);
    if (pointers.size) last = midpoint();
    else stage.classList.remove('is-dragging');
  };
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);

  stage.addEventListener('wheel', (event) => {
    event.preventDefault();
    hint.classList.add('is-hidden');
    const factor = Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.05 : 0.0018));
    view = zoomAt(view, factor, local(event));
    apply();
  }, { passive: false });

  stage.addEventListener('dblclick', (event) => {
    if (event.target.closest('.map-controls, .map-marker')) return;
    const p = local(event);
    animateTo(view.scale >= limits().max * 0.99 ? fitView(box(), content()) : zoomAt(view, 2, p));
  });

  /* ---------- Кнопки и клавиши ---------- */
  const center = () => ({ x: box().width / 2, y: box().height / 2 });
  const zoomBy = (factor) => animateTo(zoomAt(view, factor, center()));
  root.querySelector('.map-controls').addEventListener('click', (event) => {
    const button = event.target.closest('[data-zoom]');
    if (!button) return;
    const action = button.dataset.zoom;
    if (action === 'in') zoomBy(1.6);
    else if (action === 'out') zoomBy(1 / 1.6);
    else animateTo(fitView(box(), content()));
  });
  stage.addEventListener('keydown', (event) => {
    const pan = 80;
    const actions = {
      '+': () => zoomBy(1.4), '=': () => zoomBy(1.4), '-': () => zoomBy(1 / 1.4), _: () => zoomBy(1 / 1.4),
      0: () => animateTo(fitView(box(), content())),
      ArrowLeft: () => animateTo({ ...view, x: view.x + pan }, 120),
      ArrowRight: () => animateTo({ ...view, x: view.x - pan }, 120),
      ArrowUp: () => animateTo({ ...view, y: view.y + pan }, 120),
      ArrowDown: () => animateTo({ ...view, y: view.y - pan }, 120),
    };
    const action = actions[event.key];
    if (action) {
      event.preventDefault();
      action();
    }
  });

  root.querySelector('.map-layers').addEventListener('click', (event) => {
    const button = event.target.closest('[data-layer]');
    const next = button && layers.find((l) => l.id === button.dataset.layer);
    if (next && next !== layer) selectLayer(next);
  });

  /* ---------- Размер окна ---------- */
  const resize = new ResizeObserver(() => {
    const previous = { center: centerOf(view, box(), content()), zoom: view.scale / fit };
    fit = fitView(box(), content()).scale;
    view = viewAtCenter(previous.center, previous.zoom * fit, box(), content());
    apply();
  });
  resize.observe(stage);

  onRoute = ({ params: next }) => {
    const target = layers.find((l) => l.id === next.layer);
    if (target && target !== layer) selectLayer(target);
  };

  return () => {
    onRoute = null;
    resize.disconnect();
    cancelAnimationFrame(animation);
  };
}
