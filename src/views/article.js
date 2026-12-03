/**
 * Статья Кодекса: текст со ссылками [[…]], опасность, регион, источники в книге,
 * «Упоминается в», соседние статьи раздела.
 */
import { getJSON, getText } from '../core/data.js';
import { html, raw, loadStyle, setTitle } from '../core/dom.js';
import { loadImageManifest, imageTag } from '../core/images.js';
import { parseFrontMatter } from '../lib/frontmatter.js';
import { parseBlocks, renderBlocks } from '../lib/markdown.js';
import { createLinkResolver } from '../lib/links.js';
import { neighbours } from '../lib/codex.js';
import { emblem, divider, icons } from '../ui/icons.js';
import { dangerHtml } from '../ui/danger.js';
import { gateBlock } from '../ui/spoiler-gates.js';

function notFound(root, params) {
  setTitle('Статья не найдена');
  root.innerHTML = String(html`
    <div class="page"><div class="state">
      ${raw(emblem)}
      <h1 tabindex="-1">Такой статьи нет</h1>
      <p>Статья «${params.id}» не найдена. Возможно, её переименовали или перенесли в другой раздел.</p>
      <a class="btn" href="#/codex">В Кодекс</a>
    </div></div>`);
}

export async function mount(root, { params }) {
  const [codex, characters] = await Promise.all([
    getJSON('codex'),
    getJSON('characters'),
    loadImageManifest(),
    loadStyle('src/styles/views/codex.css'),
  ]);
  const article = codex.articles.find((a) => a.category === params.category && a.id === params.id);
  if (!article) {
    notFound(root, params);
    return;
  }
  const category = codex.categories.find((c) => c.id === article.category);
  const source = await getText(article.file, article.hash);
  const { body } = parseFrontMatter(source);
  const resolveLink = createLinkResolver({ characters: characters.characters, articles: codex.articles });
  const { prev, next } = neighbours(codex.articles, article);
  const regionLink = article.region && category?.groupLinks?.[article.region];
  const otherNames = article.aliases ?? [];
  setTitle(article.title, category?.title);

  root.innerHTML = String(html`
    <div class="page article-page">
      <nav class="crumbs" aria-label="Навигация">
        <a href="#/codex">Кодекс</a><span aria-hidden="true">/</span>
        <a href="#/codex/${article.category}">${category?.title ?? article.category}</a>
      </nav>

      <article class="article">
        <header class="article-head">
          <h1 tabindex="-1">${article.title}</h1>
          ${otherNames.length ? html`<p class="article-aka">Также: ${otherNames.join(', ')}</p>` : ''}
          ${article.region || article.danger ? html`
            <p class="article-meta">
              ${article.region ? html`<span class="article-region">Регион: ${regionLink ? html`<a href="#/codex/${regionLink}">${article.region}</a>` : article.region}</span>` : ''}
              ${article.danger ? raw(dangerHtml(article.danger)) : ''}
            </p>` : ''}
          <p class="share-row"><button class="share-button" type="button" data-share>${raw(icons.share)}<span>Поделиться</span></button></p>
        </header>
        ${article.image ? html`<figure class="article-figure">${raw(imageTag(article.image, { alt: article.title, sizes: '(min-width: 48rem) 44rem, 100vw' }))}</figure>` : ''}
        <div class="article-body">
          ${raw(gateBlock(article.unlockChapter, renderBlocks(parseBlocks(body, { mode: 'article' }), { resolveLink, headingOffset: 0 })))}
        </div>

        ${article.sources?.length || article.backlinks?.length || article.tags?.length ? html`
          <footer class="article-foot">
            ${raw(divider())}
            ${article.sources?.length ? html`
              <div class="article-foot-row"><h2>В книге</h2>
                <ul>${article.sources.map((s) => html`<li><a href="#/read/${s.volume}/${s.chapter}">${s.label}${s.title ? `. ${s.title}` : ''}</a></li>`)}</ul>
              </div>` : ''}
            ${article.backlinks?.length ? html`
              <div class="article-foot-row"><h2>Упоминается в</h2>
                <ul>${article.backlinks.map((b) => html`<li><a href="#/codex/${b.category}/${b.id}">${b.title}</a></li>`)}</ul>
              </div>` : ''}
            ${article.tags?.length ? html`
              <div class="article-foot-row"><h2>Метки</h2>
                <p class="article-tags">${article.tags.join(', ')}</p>
              </div>` : ''}
          </footer>` : ''}
      </article>

      <nav class="article-nav" aria-label="Соседние статьи раздела">
        ${prev ? html`<a class="chapter-like is-prev" href="#/codex/${prev.category}/${prev.id}"><span class="dir">Предыдущая</span><span class="name">${prev.title}</span></a>` : html`<span></span>`}
        ${next ? html`<a class="chapter-like is-next" href="#/codex/${next.category}/${next.id}"><span class="dir">Следующая</span><span class="name">${next.title}</span></a>` : ''}
      </nav>
    </div>`);
}
