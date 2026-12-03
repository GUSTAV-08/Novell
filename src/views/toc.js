/**
 * Оглавление: тома, главы, прочитанное и место, где читатель остановился.
 */
import { trackEvent } from '../core/analytics.js';
import { getJSON } from '../core/data.js';
import { html, raw, loadStyle, setTitle, plural } from '../core/dom.js';
import { loadImageManifest, imageTag } from '../core/images.js';
import { store } from '../core/store.js';
import { formatChapterHeading } from '../lib/book.js';
import { chapterKey, readingState, continueTarget } from '../lib/reader.js';
import { normalizeText } from '../lib/search.js';
import { icons, othala } from '../ui/icons.js';
import { newChapterKeys, NEW_BADGE } from '../ui/news.js';
import { formatPublishDate } from '../lib/news.js';
import { nextChapterNote } from '../ui/next-chapter.js';

function readingTime(words) {
  const minutes = Math.round(words / 170);
  if (minutes < 90) return `${minutes} ${plural(minutes, ['минута', 'минуты', 'минут'])} чтения`;
  const hours = Math.round(minutes / 60);
  return `около ${hours} ${plural(hours, ['часа', 'часов', 'часов'])} чтения`;
}

function continueCard(book, progress) {
  const target = continueTarget(book, progress);
  if (!target) return '';
  const href = `#/read/${target.volume.number}/${target.chapter.id}`;
  return html`
    <section class="toc-continue frame" aria-label="Продолжить чтение">
      <div class="toc-continue-text">
        <p>${target.fresh ? 'Следующая глава' : `Вы остановились${target.percent ? ` на ${target.percent}%` : ''}`}</p>
        <p class="toc-continue-title">${formatChapterHeading(target.chapter)}</p>
      </div>
      <a class="btn btn-primary" href="${href}">Продолжить чтение</a>
    </section>`;
}

function chapterRow(volume, chapter, progress, currentKey, fresh) {
  const key = chapterKey(volume.number, chapter.id);
  const { state, percent } = readingState(progress.chapters?.[key]);
  const numbered = /^Глава\s/.test(chapter.label);
  const title = numbered ? chapter.title || chapter.label : formatChapterHeading(chapter);
  const isCurrent = key === currentKey && state !== 'done';
  let meta;
  if (state === 'done') meta = html`${raw(icons.check)}<span class="visually-hidden">прочитано, </span>${chapter.minutes} мин`;
  else if (state === 'progress') meta = html`<span>прочитано ${percent}%</span>`;
  else meta = html`${chapter.minutes} мин`;
  const searchText = normalizeText(`${chapter.label} ${chapter.title} ${chapter.id}`);
  return html`
    <li data-search="${searchText}">
      <a class="row-link toc-row is-${state}${isCurrent ? ' is-current' : ''}" href="#/read/${volume.number}/${chapter.id}"${isCurrent ? raw(' aria-current="location"') : ''}>
        <span class="row-num">${numbered ? chapter.id : raw(othala)}</span>
        <span class="row-title">${title}${fresh.has(key) ? raw(` ${NEW_BADGE}`) : ''}${isCurrent ? html` <span class="toc-here">— вы здесь</span>` : ''}${chapter.publishedAt && fresh.has(key) ? html`<span class="row-date">${formatPublishDate(chapter.publishedAt)}</span>` : ''}</span>
        <span class="row-meta">${meta}</span>
      </a>
    </li>`;
}

/** Том без опубликованных глав (анонс или все главы по расписанию): «Скоро», без скачивания и прогресса. */
function upcomingVolume(volume, book) {
  return html`
    <section class="toc-volume is-upcoming" aria-labelledby="vol-${volume.number}">
      <div class="toc-volume-head">
        ${volume.cover ? html`<span class="toc-cover">${raw(imageTag(volume.cover, { alt: '', sizes: '6.5rem' }))}</span>` : html`<span></span>`}
        <div>
          <h2 id="vol-${volume.number}">${volume.title}</h2>
          ${volume.subtitle ? html`<p>${volume.subtitle}</p>` : ''}
          <p>Скоро.</p>
          ${nextChapterNote(book, { volume: volume.number, compact: true })}
        </div>
      </div>
    </section>`;
}

function volumeSection(volume, progress, currentKey, fresh, book) {
  const total = volume.chapters.length;
  if (!total) return upcomingVolume(volume, book);
  const done = volume.chapters.filter((c) => progress.chapters?.[chapterKey(volume.number, c.id)]?.done).length;
  const status = volume.status === 'complete' ? 'Завершён' : 'Выходит';
  return html`
    <section class="toc-volume" aria-labelledby="vol-${volume.number}">
      <div class="toc-volume-head">
        ${volume.cover ? html`<span class="toc-cover">${raw(imageTag(volume.cover, { alt: '', sizes: '6.5rem' }))}</span>` : html`<span></span>`}
        <div>
          <h2 id="vol-${volume.number}">${volume.title}</h2>
          ${volume.subtitle ? html`<p>${volume.subtitle}</p>` : ''}
          <p>${status}: ${total} ${plural(total, ['глава', 'главы', 'глав'])}, ${readingTime(volume.words)}.</p>
          <p>${done ? `Прочитано ${done} из ${total}.` : 'Вы ещё не начинали этот том.'}</p>
          ${nextChapterNote(book, { volume: volume.number, compact: true })}
          <div class="toc-volume-bar" aria-hidden="true"><span style="transform: scaleX(${total ? done / total : 0})"></span></div>
          <div class="toc-download">
            <button class="btn btn-small" type="button" data-ebook="fb2" data-volume="${volume.number}">${raw(icons.download)}Скачать ${volume.title} (.fb2)</button>
            <button class="btn btn-small" type="button" data-ebook="epub" data-volume="${volume.number}">${raw(icons.download)}Скачать ${volume.title} (.epub)</button>
            <p class="toc-download-hint">FB2 — для PocketBook и FBReader, EPUB — для Kindle (через «Send to Kindle»), Apple Books и Google Play Книг. Книга собирается прямо на устройстве.</p>
            <p class="toc-download-status" role="status" aria-live="polite"></p>
          </div>
        </div>
      </div>
      <ol class="rows toc-list">
        ${volume.chapters.map((chapter) => chapterRow(volume, chapter, progress, currentKey, fresh))}
      </ol>
    </section>`;
}

export async function mount(root) {
  const [book] = await Promise.all([getJSON('book'), loadStyle('src/styles/views/reader.css'), loadImageManifest()]);
  setTitle('Оглавление');
  const progress = store().get('progress');
  const last = progress.last;
  const currentKey = last ? chapterKey(last.volume, last.chapter) : null;
  const fresh = newChapterKeys(book);

  root.innerHTML = String(html`
    <div class="page toc-page">
      <header class="page-head">
        <h1 tabindex="-1">Читальня</h1>
        <p>Главы по порядку. Прочитанные отмечаются сами, место в каждой главе запоминается.</p>
        <p class="toc-links">
          <a class="text-link" href="#/bookmarks">${raw(icons.bookmark)}Мои закладки</a>
          <a class="text-link" href="feed.xml" type="application/rss+xml">${raw(icons.rss)}RSS новых глав</a>
        </p>
      </header>
      ${continueCard(book, progress)}
      <div class="toc-filter">
        <label class="visually-hidden" for="toc-filter">Найти главу</label>
        <input id="toc-filter" type="search" placeholder="Найти главу по номеру или названию" autocomplete="off">
      </div>
      ${book.volumes.map((volume) => volumeSection(volume, progress, currentKey, fresh, book))}
      <p class="toc-empty" hidden>Таких глав нет. Попробуйте номер или другое слово из названия.</p>
    </div>`);

  // Скачать том для электронной читалки: сборщик загружается только по нажатию
  root.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-ebook]');
    if (!button || button.getAttribute('aria-disabled') === 'true') return;
    const volume = book.volumes.find((v) => v.number === Number(button.dataset.volume));
    const status = button.closest('.toc-download').querySelector('.toc-download-status');
    const buttons = button.closest('.toc-download').querySelectorAll('[data-ebook]');
    buttons.forEach((b) => b.setAttribute('aria-disabled', 'true'));
    status.textContent = 'Собираем книгу…';
    try {
      const { buildVolumeFile, saveFile } = await import('../ui/ebook-export.js');
      const { blob, name, missingImages } = await buildVolumeFile(volume, button.dataset.ebook, { onProgress: (text) => { status.textContent = text; } });
      saveFile(blob, name);
      trackEvent(`download-${button.dataset.ebook}-vol-${volume.number}`, `Скачан ${volume.title} (.${button.dataset.ebook})`);
      status.textContent = `Готово: файл ${name}, ${(blob.size / 1048576).toLocaleString('ru', { maximumFractionDigits: 1 })} МБ.${missingImages ? ' Часть иллюстраций без сети не загрузилась — книга собрана без них.' : ''}`;
    } catch (error) {
      console.error(error);
      status.textContent = navigator.onLine === false
        ? 'Без сети книга собирается только из сохранённых глав: скачайте книгу в «Настройках» → «Чтение без интернета», пока есть связь.'
        : 'Не получилось собрать книгу. Попробуйте ещё раз.';
    } finally {
      buttons.forEach((b) => b.removeAttribute('aria-disabled'));
    }
  });

  const input = root.querySelector('#toc-filter');
  const rows = [...root.querySelectorAll('.toc-list li')];
  const empty = root.querySelector('.toc-empty');
  input.addEventListener('input', () => {
    const query = normalizeText(input.value);
    let shown = 0;
    for (const row of rows) {
      const match = !query || row.dataset.search.split(' ').some((word) => word.startsWith(query)) || row.dataset.search.includes(query);
      row.hidden = !match;
      if (match) shown += 1;
    }
    empty.hidden = shown > 0;
  });
}
