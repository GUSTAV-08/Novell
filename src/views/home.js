/**
 * Главная: обложка-оклад, продолжение чтения, свежие главы, герои, эпиграф, мир.
 */
import { getJSON } from '../core/data.js';
import { html, raw, loadStyle, setTitle, plural, formatNumber } from '../core/dom.js';
import { loadImageManifest, imageTag } from '../core/images.js';
import { store } from '../core/store.js';
import { emblem, divider, icons } from '../ui/icons.js';
import { renderInline } from '../lib/markdown.js';
import { formatChapterHeading } from '../lib/book.js';
import { continueTarget, chapterKey } from '../lib/reader.js';
import { parsePublishDate, formatPublishDate } from '../lib/news.js';
import { newChapterKeys, NEW_BADGE } from '../ui/news.js';
import { nextChapterNote } from '../ui/next-chapter.js';
import { subscribeLinks } from '../ui/subscribe.js';

const LATEST_COUNT = 7;

function readingHours(words) {
  const minutes = Math.round(words / 170);
  if (minutes < 90) return `${minutes} ${plural(minutes, ['минута', 'минуты', 'минут'])} чтения`;
  const hours = Math.round(minutes / 60);
  return `около ${hours} ${plural(hours, ['часа', 'часов', 'часов'])} чтения`;
}

function findChapter(book, ref) {
  if (!ref) return null;
  const volume = book.volumes.find((v) => v.number === Number(ref.volume));
  const chapter = volume?.chapters.find((c) => c.id === String(ref.chapter));
  return chapter ? { volume, chapter } : null;
}

function continueAction(book) {
  const target = continueTarget(book, store().get('progress'));
  if (target) {
    const done = target.percent > 0 && target.percent < 100 ? `, прочитано ${target.percent}%` : '';
    return html`
      <a class="btn btn-primary btn-stack" href="#/read/${target.volume.number}/${target.chapter.id}">
        ${target.fresh ? 'Читать дальше' : 'Продолжить чтение'}
        <span class="btn-sub">${formatChapterHeading(target.chapter)}${done}</span>
      </a>`;
  }
  const first = book.volumes[0];
  const prologue = first?.chapters[0];
  if (!prologue) return '';
  return html`
    <a class="btn btn-primary btn-stack" href="#/read/${first.number}/${prologue.id}">
      Начать читать
      <span class="btn-sub">${formatChapterHeading(prologue)}</span>
    </a>`;
}

/** Последний том, в котором уже есть главы: анонсированный пустой том не ломает главную. */
function currentVolume(book) {
  return [...book.volumes].reverse().find((v) => v.chapters.length) ?? book.volumes.at(-1);
}

/** В книге уже больше одного тома с главами — тогда номера глав без тома неоднозначны. */
const severalVolumes = (book) => book.volumes.filter((v) => v.chapters.length).length > 1;

/**
 * Строка под обложкой. Один том — «Том I выходит прямо сейчас: 73 главы, около 6 часов чтения.»;
 * томов несколько — главы и часы считаются по всей книге и идут отдельной фразой,
 * чтобы не казалось, что все они — в последнем томе.
 */
export function coverFacts(book) {
  const volume = currentVolume(book);
  if (!volume) return '';
  const chapters = book.volumes.reduce((n, v) => n + v.chapters.length, 0);
  const words = book.volumes.reduce((n, v) => n + v.words, 0);
  const status = volume.status === 'complete' ? 'завершён' : 'выходит прямо сейчас';
  const size = `${chapters} ${plural(chapters, ['глава', 'главы', 'глав'])}, ${readingHours(words)}`;
  return severalVolumes(book) ? `${volume.title} ${status}. Всего ${size}.` : `${volume.title} ${status}: ${size}.`;
}

function cover(site, book) {
  return html`
    <section class="cover" aria-labelledby="cover-title">
      <div class="cover-plate frame">
        <span class="cover-emblem">${raw(emblem)}</span>
        <h1 id="cover-title" class="cover-title" tabindex="-1">${site.title}</h1>
        <p class="cover-latin" lang="en">${site.titleLatin}</p>
        ${raw(divider('cover-divider'))}
        <p class="cover-annotation">${site.annotation}</p>
        <div class="cover-actions">
          ${continueAction(book)}
          <a class="btn" href="#/read">${raw(icons.list)}Оглавление</a>
        </div>
        <p class="cover-facts">${coverFacts(book)}</p>
        <p class="cover-author">${site.author}</p>
      </div>
    </section>`;
}

/**
 * Последние главы: сначала свежие по дате публикации, без даты — с конца книги.
 * note — строка под названием: дата выхода, а если томов несколько — ещё и том («Том II · 2 декабря»).
 */
export function latestList(book) {
  const time = (c) => parsePublishDate(c.publishedAt)?.getTime() ?? -Infinity;
  const several = severalVolumes(book);
  return book.volumes
    .flatMap((volume, v) => volume.chapters.filter((c) => !c.draft).map((chapter, c) => ({ volume, chapter, v, c })))
    .sort((a, b) => (time(b.chapter) - time(a.chapter)) || (b.v - a.v) || (b.c - a.c))
    .slice(0, LATEST_COUNT)
    .map(({ volume, chapter }) => ({
      volume,
      chapter,
      note: [several ? volume.title : '', chapter.publishedAt ? formatPublishDate(chapter.publishedAt) : ''].filter(Boolean).join(' · '),
    }));
}

function latestChapters(site, book, fresh) {
  const volume = currentVolume(book);
  if (!volume) return '';
  const latest = latestList(book);
  const count = latest.filter(({ volume: v, chapter }) => fresh.has(chapterKey(v.number, chapter.id))).length;
  return html`
    <section class="section home-volume" aria-labelledby="latest-title">
      <div class="section-head">
        <h2 id="latest-title">Что нового${count ? html` <span class="badge-new badge-count">${count} ${plural(count, ['новая глава', 'новые главы', 'новых глав'])}</span>` : ''}</h2>
        <span class="section-links">
          ${subscribeLinks(site, { compact: true })}
          <a class="text-link" href="#/read">Всё оглавление</a>
        </span>
      </div>
      ${nextChapterNote(book)}
      <div class="home-volume-body">
        ${volume.cover ? html`
          <a class="volume-cover frame" href="#/read" aria-label="${volume.title}: оглавление">
            <span class="media">${raw(imageTag(volume.cover, { alt: '', sizes: '(min-width: 60rem) 18rem, 100vw' }))}</span>
            <span class="volume-cover-title">${volume.title}</span>
          </a>` : ''}
        <ul class="rows">
          ${latest.map(({ volume: v, chapter, note }) => html`
            <li>
              <a class="row-link" href="#/read/${v.number}/${chapter.id}">
                <span class="row-num">${chapter.id}</span>
                <span class="row-title">${chapter.title || chapter.label}${fresh.has(chapterKey(v.number, chapter.id)) ? raw(` ${NEW_BADGE}`) : ''}${note ? html`<span class="row-date">${note}</span>` : ''}</span>
                <span class="row-meta">${chapter.minutes} мин</span>
              </a>
            </li>`)}
        </ul>
      </div>
    </section>`;
}

function heroes(characters) {
  const main = characters.filter((c) => c.tier === 'main');
  if (!main.length) return '';
  return html`
    <section class="section" aria-labelledby="heroes-title">
      <div class="section-head">
        <h2 id="heroes-title">Герои</h2>
        <a class="text-link" href="#/characters">Все персонажи</a>
      </div>
      <ul class="hero-strip">
        ${main.map((c) => html`
          <li>
            <a class="hero-card" href="#/characters/${c.id}">
              <span class="hero-portrait">${raw(imageTag(c.portrait, { alt: '', sizes: '(min-width: 60rem) 16rem, 42vw' }))}</span>
              <span class="hero-name">${c.name}</span>
              <span class="hero-role">${c.role ?? ''}</span>
            </a>
          </li>`)}
      </ul>
    </section>`;
}

function epigraph(site, book) {
  const list = site.epigraphs ?? [];
  if (!list.length) return '';
  const item = list[Math.floor(Math.random() * list.length)];
  const [volumeNumber, chapterId] = String(item.chapter ?? '').split('/');
  const found = findChapter(book, { volume: volumeNumber, chapter: chapterId });
  return html`
    <figure class="section epigraph">
      <blockquote><p>${raw(renderInline(item.text, { spoilers: false, quoteDepth: 1 }))}</p></blockquote>
      <figcaption>
        <span class="epigraph-author">${item.author}</span>
        ${found ? html`<a href="#/read/${found.volume.number}/${found.chapter.id}">${found.volume.title}, ${found.chapter.label.toLowerCase()}</a>` : ''}
        ${item.article ? html`<a href="#/codex/${item.article}">Читать в Кодексе</a>` : ''}
      </figcaption>
    </figure>`;
}

function world(map, codex) {
  const firstLayer = map.layers?.find((l) => l.id === map.defaultLayer) ?? map.layers?.[0];
  const visibleCategories = codex.categories.filter((c) => c.count > 0);
  return html`
    <section class="section home-world" aria-labelledby="world-title">
      <div class="section-head">
        <h2 id="world-title">Мир Фрейдра</h2>
      </div>
      <div class="home-world-body">
        ${firstLayer?.image ? html`
          <a class="world-map frame" href="#/map" aria-label="Открыть карту мира">
            <span class="media">${raw(imageTag(firstLayer.image, { alt: 'Карта мира Фрейдра', sizes: '(min-width: 60rem) 40rem, 100vw' }))}</span>
          </a>` : ''}
        <div class="world-text">
          <p>Карта континента в ${map.layers.length} ${plural(map.layers.length, ['слое', 'слоях', 'слоях'])}: от границ держав до климатических поясов. Её можно приближать и двигать.</p>
          <p><a class="btn" href="#/map">${raw(icons.map)}Открыть карту</a></p>
          <p>В Кодексе ${formatNumber(codex.articles.length)} ${plural(codex.articles.length, ['статья', 'статьи', 'статей'])} о народах, землях, чудовищах и преданиях Севера.</p>
          <ul class="world-categories">
            ${visibleCategories.map((c) => html`<li><a href="#/codex/${c.id}">${c.title}</a></li>`)}
          </ul>
        </div>
      </div>
    </section>`;
}

export async function mount(root) {
  const [site, book, characters, map, codex] = await Promise.all([
    getJSON('site'),
    getJSON('book'),
    getJSON('characters'),
    getJSON('map'),
    getJSON('codex'),
    loadImageManifest(),
    loadStyle('src/styles/views/home.css'),
  ]);
  setTitle();
  root.innerHTML = String(html`
    ${cover(site, book)}
    <div class="page">
      ${latestChapters(site, book, newChapterKeys(book))}
      ${heroes(characters.characters)}
      ${epigraph(site, book)}
      ${world(map, codex)}
    </div>
    <footer class="app-footer">
      <span>© ${site.author}, ${site.copyrightYear}. «${site.title}»</span>
      <a href="#/settings">Настройки сайта</a>
    </footer>`);

  // На телефоне наведения нет — эмблема проворачивается по касанию (и обратно по второму)
  root.querySelector('.cover-emblem')?.addEventListener('click', (event) => {
    event.currentTarget.classList.toggle('is-spun');
  });
}
