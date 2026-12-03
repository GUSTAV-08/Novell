/**
 * «Мои закладки» (#/bookmarks): сохранённые места и цитаты по главам, переход к абзацу,
 * карточка-цитата, удаление и выгрузка списком.
 */
import { getJSON } from '../core/data.js';
import { html, raw, loadStyle, setTitle, plural } from '../core/dom.js';
import { store } from '../core/store.js';
import { groupBookmarks, removeBookmark, bookmarksText } from '../lib/bookmarks.js';
import { shareUrl } from '../lib/share.js';
import { icons, emblem } from '../ui/icons.js';
import { openQuoteCard } from '../ui/quote-card.js';
import { toast } from '../ui/toast.js';

const savedAt = (at) => new Date(at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });

function render(root, book) {
  const list = store().get('bookmarks') ?? [];
  const groups = groupBookmarks(list, book);
  root.innerHTML = String(html`
    <div class="page page-narrow bookmarks-page">
      <nav class="crumbs" aria-label="Навигация"><a href="#/read">Оглавление</a><span aria-hidden="true">/</span><span>Мои закладки</span></nav>
      <header class="page-head">
        <h1 tabindex="-1">Мои закладки</h1>
        <p>${list.length
    ? `${list.length} ${plural(list.length, ['закладка', 'закладки', 'закладок'])}. Хранятся в этом браузере.`
    : 'Выделите фрагмент в главе и нажмите «В закладки» — или кнопку-закладку в верхней панели читалки.'}</p>
        ${list.length ? html`<p><button class="text-link bookmarks-export" type="button" data-export>${raw(icons.download)}Скачать списком (.txt)</button></p>` : ''}
      </header>
      ${list.length ? '' : html`
        <div class="state">
          ${raw(emblem)}
          <p>Здесь будут любимые места книги: к ним можно вернуться одним нажатием или превратить цитату в красивую картинку.</p>
          <a class="btn" href="#/read">К оглавлению</a>
        </div>`}
      ${groups.map((group) => html`
        <section class="bookmarks-group" aria-labelledby="bm-${group.key.replace('/', '-')}">
          <h2 id="bm-${group.key.replace('/', '-')}"><a href="#/read/${group.volume}/${group.chapter}">${group.heading}</a></h2>
          <ul class="bookmarks-list">
            ${group.items.map((b) => html`
              <li class="bookmark">
                ${b.text ? html`<blockquote class="bookmark-text"><p>${b.text}</p></blockquote>` : html`<p class="bookmark-text muted">Закладка у абзаца ${b.p + 1}</p>`}
                <p class="bookmark-meta">Сохранено ${savedAt(b.at)}</p>
                <p class="bookmark-actions">
                  <a class="btn btn-small" href="#/read/${b.volume}/${b.chapter}?p=${b.p}">${raw(icons.read)}Читать отсюда</a>
                  ${b.text ? html`<button class="btn btn-small" type="button" data-card="${b.id}">${raw(icons.quote)}Карточка-цитата</button>` : ''}
                  <button class="btn btn-small btn-quiet" type="button" data-remove="${b.id}" aria-label="Удалить закладку">${raw(icons.close)}Удалить</button>
                </p>
              </li>`)}
          </ul>
        </section>`)}
    </div>`);
}

export async function mount(root) {
  const [book] = await Promise.all([getJSON('book'), loadStyle('src/styles/views/bookmarks.css')]);
  setTitle('Мои закладки');
  render(root, book);
  root.addEventListener('click', onClick);

  function onClick(event) {
    const removeId = event.target.closest('[data-remove]')?.dataset.remove;
    const cardId = event.target.closest('[data-card]')?.dataset.card;
    if (removeId) {
      store().set('bookmarks', removeBookmark(store().get('bookmarks'), removeId));
      store().flush();
      render(root, book);
      root.querySelector('h1')?.focus();
      toast('Закладка удалена.');
    } else if (cardId) {
      const bookmark = (store().get('bookmarks') ?? []).find((b) => b.id === cardId);
      const group = groupBookmarks([bookmark], book)[0];
      openQuoteCard({
        quote: bookmark.text,
        heading: group.heading,
        shareUrl: shareUrl(location.href, `#/read/${bookmark.volume}/${bookmark.chapter}`),
        fileBase: `${bookmark.volume}-${bookmark.chapter}`,
      });
    } else if (event.target.closest('[data-export]')) {
      const text = bookmarksText(groupBookmarks(store().get('bookmarks'), book));
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
      link.download = 'freydr-zakladki.txt';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    }
  }
  return () => root.removeEventListener('click', onClick);
}
