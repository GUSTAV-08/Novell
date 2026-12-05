/**
 * Страница главы: текст, оформление под читателя, запоминание места до абзаца,
 * переходы между главами кнопками, клавишами ← → и свайпом.
 */
import { getJSON, getText } from '../core/data.js';
import { html, raw, loadStyle, setTitle, plural } from '../core/dom.js';
import { loadImageManifest, imageTag } from '../core/images.js';
import { store } from '../core/store.js';
import { renderBlocks, escapeHtml } from '../lib/markdown.js';
import { formatChapterHeading, chapterBlocks } from '../lib/book.js';
import { locateChapter, chapterKey, paragraphAt, swipeAction, startsWithLetter, neighbourTitle } from '../lib/reader.js';
import { icons, emblem, divider } from '../ui/icons.js';
import { openImage } from '../ui/lightbox.js';
import { attachSelectionMenu } from '../ui/selection-menu.js';
import { attachGlossary } from '../ui/glossary.js';
import { mountComments, discussionTerm } from '../ui/comments.js';
import { loadSound, loadedSound } from '../ui/sound.js';
import { createLinkResolver } from '../lib/links.js';
import { openQuoteCard } from '../ui/quote-card.js';
import { toast } from '../ui/toast.js';
import { addBookmark } from '../lib/bookmarks.js';
import { shareUrl } from '../lib/share.js';
import { nextChapterNote } from '../ui/next-chapter.js';
import { subscribeLinks } from '../ui/subscribe.js';

/** Роутер не трогает прокрутку: читалка сама возвращает к нужному абзацу. */
export const manageScroll = true;

const FONTS = {
  garamond: 'var(--font-text)',
  literata: "'Literata', Georgia, 'Noto Serif', serif",
  sans: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', sans-serif",
};
const LEADING = { compact: 1.5, normal: 1.68, relaxed: 1.88 };
const MEASURE = { narrow: '30em', normal: '35em', wide: '42em' };
const SIZE = { min: 15, max: 28 };
const THEME_COLOR = { obsidian: '#0c1017', sepia: '#211b15', parchment: '#efe6d0' };

const CHOICES = [
  { name: 'theme', legend: 'Тема', kind: 'theme', options: [['obsidian', 'Обсидиан'], ['sepia', 'Сепия'], ['parchment', 'Пергамент']] },
  { name: 'font', legend: 'Шрифт', kind: 'font', options: [['garamond', 'Гарамонд'], ['literata', 'Литерата'], ['sans', 'Без засечек']] },
  { name: 'lineHeight', legend: 'Межстрочный интервал', options: [['compact', 'Плотно'], ['normal', 'Обычно'], ['relaxed', 'Свободно']] },
  { name: 'width', legend: 'Ширина строки', className: 'rs-width', options: [['narrow', 'Узко'], ['normal', 'Обычно'], ['wide', 'Широко']] },
  { name: 'align', legend: 'Выравнивание', options: [['left', 'По левому краю'], ['justify', 'По ширине']] },
];

const clampSize = (n) => Math.min(SIZE.max, Math.max(SIZE.min, Math.round(Number(n) || 19)));
const chapterHref = ({ volume, chapter }) => `#/read/${volume.number}/${chapter.id}`;

function minutesText(n) {
  return `${n} ${plural(n, ['минута', 'минуты', 'минут'])} чтения`;
}

/* ------------------------------------------------------------------ */
/* Разметка                                                             */
/* ------------------------------------------------------------------ */

// Фоновый звук (src/ui/ambient-sound.js загружается только по первому выбору)
const SOUND_CHOICES = [['off', 'Тишина'], ['wind', 'Ветер'], ['fire', 'Костёр'], ['storm', 'Буря']];

function settingsPanel(reader) {
  return html`
    <dialog class="reader-settings" id="reader-settings" aria-labelledby="rs-title">
      <div class="rs-head">
        <h2 id="rs-title">Оформление</h2>
        <button class="icon-button" type="button" data-close-settings aria-label="Закрыть">${raw(icons.close)}</button>
      </div>
      ${CHOICES.map((choice) => html`
        <fieldset class="rs-group ${choice.className ?? ''}">
          <legend>${choice.legend}</legend>
          <div class="segmented">
            ${choice.options.map(([value, label]) => html`
              <label class="seg${choice.kind ? ` seg-${choice.kind}` : ''}" data-swatch="${value}" data-font="${value}">
                <input type="radio" name="${choice.name}" value="${value}" ${reader[choice.name] === value ? 'checked' : ''}>
                <span>${label}</span>
              </label>`)}
          </div>
        </fieldset>`)}
      <div class="rs-group">
        <p class="rs-label" id="rs-size-label">Размер текста</p>
        <div class="stepper" role="group" aria-labelledby="rs-size-label">
          <button type="button" data-size="-1" aria-label="Уменьшить текст">А−</button>
          <output aria-live="polite">${clampSize(reader.fontSize)}</output>
          <button type="button" data-size="1" aria-label="Увеличить текст">А+</button>
        </div>
      </div>
      <fieldset class="rs-group rs-sound">
        <legend>Фоновый звук</legend>
        <div class="segmented">
          ${SOUND_CHOICES.map(([value, label]) => html`
            <label class="seg">
              <input type="radio" name="ambient-sound" value="${value}" ${value === 'off' ? 'checked' : ''}>
              <span>${label}</span>
            </label>`)}
        </div>
        <label class="rs-volume"><span>Громкость</span><input type="range" name="ambient-volume" min="0" max="1" step="0.05" value="${store().get('ambient.volume')}"></label>
        <p class="rs-note">Звук рождается прямо в браузере — ничего не скачивается. Только в режиме «Стандарт».</p>
      </fieldset>
      <label class="rs-toggle rs-swipe">
        <input type="checkbox" name="swipe" ${reader.swipe ? 'checked' : ''}>
        Листать главы свайпом влево и вправо
      </label>
      <button class="rs-reset" type="button" data-reset-reader>Вернуть оформление по умолчанию</button>
    </dialog>`;
}

function chapterNav(at, book, site) {
  const prev = at.prev
    ? html`<a class="chapter-nav-link is-prev" href="${chapterHref(at.prev)}" rel="prev">
        <span class="chapter-nav-dir">Предыдущая</span>
        <span class="chapter-nav-title">${neighbourTitle(at, at.prev)}</span></a>`
    : '';
  const next = at.next
    ? html`<a class="chapter-nav-link is-next" href="${chapterHref(at.next)}" rel="next">
        <span class="chapter-nav-dir">Следующая</span>
        <span class="chapter-nav-title">${neighbourTitle(at, at.next)}</span></a>`
    : html`<div class="chapter-nav-last"><p>Это последняя опубликованная глава.</p>${nextChapterNote(book) || html`<p>Продолжение следует.</p>`}${subscribeLinks(site)}</div>`;
  return html`
    <nav class="chapter-nav" aria-label="Соседние главы">
      ${prev}${next}
      <a class="chapter-nav-toc text-link" href="#/read">Оглавление</a>
    </nav>`;
}

function readerDock(at) {
  const link = (target, label, icon, rel) => (target
    ? html`<a href="${chapterHref(target)}" rel="${rel}">${rel === 'prev' ? raw(icon) : ''}${label}${rel === 'next' ? raw(icon) : ''}</a>`
    : html`<a aria-disabled="true" tabindex="-1">${label}</a>`);
  return html`
    <nav class="reader-dock" aria-label="Переход между главами">
      ${link(at.prev, 'Назад', icons.back, 'prev')}
      <span class="reader-dock-position">${at.chapter.label}</span>
      ${link(at.next, 'Далее', icons.forward, 'next')}
    </nav>`;
}

function figureResolver(gallery) {
  const items = new Map((gallery?.items ?? []).map((item) => [item.id, item]));
  return (ref, caption, index) => {
    const item = items.get(ref);
    if (!item) return null;
    const title = caption || item.title;
    return `<figure class="chapter-figure" data-i="${index}">
      <button class="figure-open" type="button" data-figure="${escapeHtml(item.image)}" data-caption="${escapeHtml(title)}" aria-label="Открыть иллюстрацию «${escapeHtml(title)}» крупно">${imageTag(item.image, { alt: title, sizes: '(min-width: 48rem) 42rem, 100vw' })}</button>
      <figcaption>${escapeHtml(title)}</figcaption>
    </figure>`;
  };
}

function notFound(root, params) {
  setTitle('Глава не найдена');
  root.innerHTML = String(html`
    <div class="page">
      <div class="state">
        ${raw(emblem)}
        <h1 tabindex="-1">Такой главы нет</h1>
        <p>Глава ${params.chapter} тома ${params.volume} не найдена. Возможно, ссылка устарела.</p>
        <a class="btn" href="#/read">К оглавлению</a>
      </div>
    </div>`);
  window.scrollTo(0, 0);
}

/* ------------------------------------------------------------------ */
/* Страница                                                             */
/* ------------------------------------------------------------------ */

export async function mount(root, { params, query }) {
  const [book, site] = await Promise.all([
    getJSON('book'),
    getJSON('site').catch(() => null),
    loadStyle('src/styles/views/reader.css'),
    loadStyle('src/styles/quote-card.css'),
    loadImageManifest(),
  ]);
  const at = locateChapter(book, params.volume, params.chapter);
  if (!at) {
    notFound(root, params);
    return undefined;
  }
  const { volume, chapter } = at;
  const [text, gallery] = await Promise.all([
    getText(chapter.file, chapter.hash),
    chapter.figures?.length ? getJSON('gallery') : null,
  ]);
  // Ссылки [[…]] в главе открывают мини-карточки Кодекса — индексы нужны, только если ссылки есть
  const hasLinks = /\[\[(?!\])/.test(text.replace(/!\[\[[^\]]*\]\]/g, ''));
  const [characters, codex] = hasLinks ? await Promise.all([getJSON('characters'), getJSON('codex')]) : [null, null];
  const resolveLink = hasLinks ? createLinkResolver({ characters: characters.characters, articles: codex.articles }) : undefined;

  const key = chapterKey(volume.number, chapter.id);
  const heading = formatChapterHeading(chapter);
  const hasTitle = Boolean(chapter.title);
  setTitle(heading);

  const reader = store().get('reader');
  root.innerHTML = String(html`
    <div class="reader">
      <header class="reader-bar">
        <a class="reader-home" href="#/" aria-label="На главную">${raw(emblem)}</a>
        <a class="reader-toc-link" href="#/read" aria-label="Оглавление">${raw(icons.list)}<span>Оглавление</span></a>
        <p class="reader-bar-title">${hasTitle ? html`<b>${chapter.label}.</b> ${chapter.title}` : html`<b>${chapter.label}</b>`}</p>
        <button class="icon-button" type="button" data-bookmark-here aria-label="Закладка на этом месте" title="Закладка на этом месте">${raw(icons.bookmark)}</button>
        <button class="icon-button" type="button" data-open-settings aria-label="Аа — оформление текста" aria-controls="reader-settings" aria-expanded="false"><span class="reader-aa" aria-hidden="true">Аа</span></button>
        <div class="reader-progress" aria-hidden="true"></div>
      </header>

      <article class="chapter" lang="ru">
        <header class="chapter-head">
          ${hasTitle ? html`<p class="chapter-label">${chapter.label}</p>` : ''}
          <h1 class="chapter-title" tabindex="-1">${hasTitle ? chapter.title : chapter.label}</h1>
          <p class="chapter-meta">${volume.title}, ${minutesText(chapter.minutes)}</p>
          ${raw(divider())}
        </header>
        <div class="chapter-text">
          ${raw(renderBlocks(chapterBlocks(text), { skipH1: true, resolveFigure: figureResolver(gallery), resolveLink }))}
        </div>
        <footer class="chapter-end">
          ${raw(divider())}
          <p class="chapter-end-note">Конец главы</p>
          <p class="share-row"><button class="share-button" type="button" data-share>${raw(icons.share)}<span>Поделиться главой</span></button></p>
          ${chapterNav(at, book, site)}
        </footer>
      </article>

      <section class="comments" aria-labelledby="comments-title">
        <h2 id="comments-title">${raw(icons.comment)}Обсуждение главы</h2>
        <div class="comments-body"><p class="comments-note">Комментарии загрузятся, когда вы дочитаете до конца главы.</p></div>
      </section>

      ${readerDock(at)}
      ${settingsPanel(reader)}
    </div>`);

  const shell = root.querySelector('.reader');
  const article = root.querySelector('.chapter');
  const textEl = root.querySelector('.chapter-text');
  const bar = root.querySelector('.reader-bar');
  const progressEl = root.querySelector('.reader-progress');
  const dialog = root.querySelector('#reader-settings');
  const settingsButton = root.querySelector('[data-open-settings]');
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const firstParagraph = textEl.querySelector(':scope > p[data-i]');
  if (firstParagraph && startsWithLetter(firstParagraph.textContent)) firstParagraph.classList.add('has-dropcap');

  /* ---------- Оформление ---------- */
  function applyStyle() {
    const r = store().get('reader');
    document.documentElement.dataset.readerTheme = r.theme;
    window.dispatchEvent(new CustomEvent('freydr:reader-theme', { detail: r.theme }));
    themeMeta?.setAttribute('content', THEME_COLOR[r.theme] ?? THEME_COLOR.obsidian);
    article.style.setProperty('--reader-font', FONTS[r.font] ?? FONTS.garamond);
    article.style.setProperty('--reader-size', `${clampSize(r.fontSize)}px`);
    article.style.setProperty('--reader-leading', String(LEADING[r.lineHeight] ?? LEADING.normal));
    article.style.setProperty('--reader-measure', MEASURE[r.width] ?? MEASURE.normal);
    article.dataset.align = r.align === 'justify' ? 'justify' : 'left';
    const size = clampSize(r.fontSize);
    dialog.querySelector('output').textContent = String(size);
    dialog.querySelector('[data-size="-1"]').disabled = size <= SIZE.min;
    dialog.querySelector('[data-size="1"]').disabled = size >= SIZE.max;
  }
  applyStyle();

  /* ---------- Позиция чтения ---------- */
  let blocks = [];
  let offsets = null;
  const measure = () => {
    blocks = [...textEl.querySelectorAll(':scope > [data-i]')];
    offsets = blocks.map((el) => el.getBoundingClientRect().top + window.scrollY);
  };
  const topInset = () => bar.offsetHeight + 12;
  const currentParagraph = () => {
    if (!offsets) measure();
    // +2px: после прокрутки к абзацу его верх может оказаться на дробной позиции (68.4 вместо 68)
    return Number(blocks[paragraphAt(offsets, window.scrollY + topInset() + 2)]?.dataset.i ?? 0);
  };
  const ratio = () => {
    const start = textEl.getBoundingClientRect().top + window.scrollY - topInset();
    const end = textEl.getBoundingClientRect().bottom + window.scrollY - window.innerHeight;
    if (end <= start) return 1;
    return Math.min(1, Math.max(0, (window.scrollY - start) / (end - start)));
  };
  const scrollToParagraph = (index) => {
    const el = textEl.querySelector(`:scope > [data-i="${index}"]`);
    if (!el) return false;
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - topInset());
    return true;
  };

  let endReached = false;
  function save() {
    const r = ratio();
    const chapters = store().get('progress.chapters') ?? {};
    const done = Boolean(chapters[key]?.done) || endReached || r >= 0.985;
    const p = currentParagraph();
    store().set(`progress.chapters.${key}`, { p, ratio: done ? 1 : Number(r.toFixed(3)), done, at: Date.now() });
    store().set('progress.last', { volume: volume.number, chapter: chapter.id, p, ratio: Number(r.toFixed(3)), at: Date.now() });
  }

  // Куда вернуть читателя: ?p= из ссылки, иначе сохранённое место (если глава не дочитана).
  const saved = store().get('progress.chapters')?.[key];
  const target = query.p !== undefined ? Number(query.p) : saved && !saved.done ? saved.p : null;
  let userMoved = false;
  const restore = () => {
    if (userMoved) return;
    if (!(target && scrollToParagraph(target))) window.scrollTo(0, 0);
    offsets = null;
  };
  // Переход из закладки или по ссылке на абзац: ненадолго подсвечиваем его
  if (query.p !== undefined) {
    const marked = textEl.querySelector(`:scope > [data-i="${Number(query.p)}"]`);
    marked?.classList.add('is-target');
    setTimeout(() => marked?.classList.remove('is-target'), 2600);
  }
  restore();
  document.fonts?.ready.then(() => {
    offsets = null;
    restore();
  });
  const markMoved = () => {
    userMoved = true;
  };
  window.addEventListener('wheel', markMoved, { passive: true, once: true });
  window.addEventListener('touchstart', markMoved, { passive: true, once: true });
  window.addEventListener('keydown', markMoved, { once: true });
  root.querySelector('.chapter-title').focus({ preventScroll: true });
  save();

  /* ---------- Прокрутка: прогресс, скрытие панелей, сохранение ---------- */
  let lastY = window.scrollY;
  let ticking = false;
  let saveTimer = null;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const y = window.scrollY;
      const r = ratio();
      progressEl.style.setProperty('--progress', r.toFixed(4));
      if (Math.abs(y - lastY) > 6) {
        const showChrome = y < lastY || y < 80 || r > 0.98 || dialog.open;
        shell.classList.toggle('chrome-hidden', !showChrome);
        lastY = y;
      }
      clearTimeout(saveTimer);
      saveTimer = setTimeout(save, 400);
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  const onResize = () => {
    offsets = null;
  };
  window.addEventListener('resize', onResize);
  onScroll();

  const endObserver = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) {
      endReached = true;
      save();
    }
  });
  endObserver.observe(root.querySelector('.chapter-end-note'));

  const onHide = () => {
    if (document.visibilityState === 'hidden') {
      save();
      store().flush();
    }
  };
  document.addEventListener('visibilitychange', onHide);

  /* ---------- Иллюстрации ---------- */
  textEl.addEventListener('click', (event) => {
    const button = event.target.closest('[data-figure]');
    if (button) openImage(button.dataset.figure, { caption: button.dataset.caption });
  });

  /* ---------- Панель «Оформление» ---------- */
  const openSettings = () => {
    dialog.show();
    settingsButton.setAttribute('aria-expanded', 'true');
    shell.classList.remove('chrome-hidden');
    dialog.querySelector('input:checked')?.focus();
  };
  const closeSettings = () => {
    if (!dialog.open) return;
    dialog.close();
    settingsButton.setAttribute('aria-expanded', 'false');
    settingsButton.focus({ preventScroll: true });
  };
  settingsButton.addEventListener('click', () => (dialog.open ? closeSettings() : openSettings()));
  dialog.querySelector('[data-close-settings]').addEventListener('click', closeSettings);
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeSettings();
    }
  });
  const onPointerDown = (event) => {
    if (dialog.open && !dialog.contains(event.target) && !settingsButton.contains(event.target)) closeSettings();
  };
  document.addEventListener('pointerdown', onPointerDown);

  // Меняем оформление, не теряя абзац, который читали.
  const keepPlace = (change) => {
    const p = currentParagraph();
    change();
    applyStyle();
    offsets = null;
    if (p > 0) scrollToParagraph(p);
  };
  dialog.addEventListener('change', async (event) => {
    const input = event.target;
    if (input.name === 'ambient-sound') {
      const sound = await loadSound();
      if (input.value === 'off') sound.stop();
      else await sound.play(input.value);
      return;
    }
    if (input.name === 'ambient-volume') return;
    if (input.name === 'swipe') store().set('reader.swipe', input.checked);
    else if (input.type === 'radio') keepPlace(() => store().set(`reader.${input.name}`, input.value));
  });
  dialog.querySelector('[name="ambient-volume"]').addEventListener('input', async (event) => {
    (await loadSound()).setVolume(event.target.value);
  });
  const syncSound = () => {
    const sound = loadedSound()?.state();
    const playing = sound?.playing ? sound.sound : 'off';
    for (const input of dialog.querySelectorAll('input[name="ambient-sound"]')) input.checked = input.value === playing;
  };
  settingsButton.addEventListener('click', syncSound);
  dialog.querySelectorAll('[data-size]').forEach((button) => button.addEventListener('click', () => {
    keepPlace(() => store().set('reader.fontSize', clampSize(store().get('reader.fontSize') + Number(button.dataset.size))));
  }));
  dialog.querySelector('[data-reset-reader]').addEventListener('click', () => {
    keepPlace(() => store().reset('reader'));
    for (const input of dialog.querySelectorAll('input[type="radio"]:not([name^="ambient"])')) input.checked = store().get(`reader.${input.name}`) === input.value;
    dialog.querySelector('input[name="swipe"]').checked = store().get('reader.swipe');
  });

  /* ---------- Клавиши и свайпы ---------- */
  const go = (direction) => {
    const target = direction === 'next' ? at.next : at.prev;
    if (target) window.location.hash = chapterHref(target);
  };
  const onKey = (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (dialog.open || document.querySelector('dialog[open]:not(#reader-settings)')) return;
    if (/^(input|textarea|select)$/i.test(event.target.tagName)) return;
    if (event.key === 'ArrowRight') go('next');
    else if (event.key === 'ArrowLeft') go('prev');
  };
  document.addEventListener('keydown', onKey);

  let touch = null;
  article.addEventListener('touchstart', (event) => {
    if (event.touches.length !== 1) {
      touch = null;
      return;
    }
    const t = event.touches[0];
    touch = { x: t.clientX, y: t.clientY, time: performance.now() };
  }, { passive: true });
  article.addEventListener('touchend', (event) => {
    if (!touch || !store().get('reader.swipe')) return;
    const t = event.changedTouches[0];
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed) return;
    const action = swipeAction({
      dx: t.clientX - touch.x,
      dy: t.clientY - touch.y,
      dt: performance.now() - touch.time,
      startX: touch.x,
      viewportWidth: window.innerWidth,
    });
    touch = null;
    if (action) go(action);
  }, { passive: true });

  /* ---------- Закладки и карточки-цитаты ---------- */
  const bookmark = ({ text, p }) => {
    store().set('bookmarks', addBookmark(store().get('bookmarks'), { volume: volume.number, chapter: chapter.id, p, text }));
    store().flush();
    toast('Сохранено в закладки. Все закладки — в оглавлении, «Мои закладки».');
  };
  const detachComments = mountComments(root.querySelector('.comments'), {
    term: discussionTerm(volume.number, chapter.id),
    site,
    readerTheme: () => store().get('reader').theme,
    lite: () => document.documentElement.dataset.mode === 'lite',
  });
  const detachGlossary = hasLinks ? attachGlossary(textEl, { characters: characters.characters, codex }) : () => {};
  const detachSelection = attachSelectionMenu(textEl, {
    onBookmark: bookmark,
    onQuote: ({ text }) => openQuoteCard({
      quote: text,
      heading,
      shareUrl: shareUrl(location.href, `#/read/${volume.number}/${chapter.id}`),
      fileBase: `${volume.number}-${chapter.id}`,
    }),
  });
  root.querySelector('[data-bookmark-here]').addEventListener('click', () => {
    const p = currentParagraph();
    const paragraph = textEl.querySelector(`:scope > [data-i="${p}"]`);
    const snippet = (paragraph?.textContent ?? '').replace(/\s+/g, ' ').trim();
    bookmark({ p, text: snippet.length > 220 ? `${snippet.slice(0, 220).replace(/\s+\S*$/, '')}…` : snippet });
  });

  // Следующую главу загружаем заранее — переход будет мгновенным.
  if (at.next) getText(at.next.chapter.file, at.next.chapter.hash).catch(() => {});

  return () => {
    detachSelection();
    detachGlossary();
    detachComments();
    save();
    store().flush();
    clearTimeout(saveTimer);
    endObserver.disconnect();
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('wheel', markMoved);
    window.removeEventListener('touchstart', markMoved);
    window.removeEventListener('keydown', markMoved);
    document.removeEventListener('visibilitychange', onHide);
    document.removeEventListener('pointerdown', onPointerDown);
    document.removeEventListener('keydown', onKey);
    delete document.documentElement.dataset.readerTheme;
    themeMeta?.setAttribute('content', THEME_COLOR.obsidian);
  };
}
