/**
 * Статические страницы s/** для поисковиков и соцсетей: полный текст глав, оглавление, анкеты,
 * статьи Кодекса, галерея и разделы — без JavaScript, со своими стилями в <head>.
 *
 * Кто что видит: новый читатель и поисковик — страницу целиком; кто уже пользовался приложением
 * (в localStorage есть хранилище freydr:v2) — сразу попадает в приложение на тот же маршрут.
 * Спойлеры ||sp:N|…|| и ||…|| и закрытое unlockChapter на эти страницы не попадают — только плашки.
 *
 * Чистый модуль (без Node API и DOM): его вызывает единый сборщик src/lib/indexer.js — и в Node,
 * и в админке, поэтому страницы совпадают байт в байт.
 */
import { parseBlocks, renderBlocks, renderInline, escapeHtml } from './markdown.js';
import { excerpt } from './content.js';
import { createLinkResolver } from './links.js';
import { spoilerLabel } from './spoilers.js';
import { imageAttrs } from './images.js';
import { readingTimeText } from './book.js';
import { parsePublishDate, hasPublishTime } from './news.js';
import { parseTelegramChannel, telegramUrl } from './social.js';
import { labeledRows, STAT_LABELS, APPEARANCE_LABELS, COMBAT_LABELS, TIER_LABELS } from './characters.js';
import { groupArticles } from './codex.js';
import { hashText } from './hash.js';

/** Карточки для соцсетей (assets/og/*.jpg) — стандартный размер превью ссылок. */
export const OG_CARD = { width: 1200, height: 630, root: 'assets/og/' };
export const DESCRIPTION_LENGTH = 200;
const THEME_COLOR = '#0c1017';
const STORE_KEY = 'freydr:v2';

const attr = (value) => escapeHtml(String(value ?? '').replace(/\s+/g, ' ').trim());
const ld = (value) => JSON.stringify(value).replace(/</g, '\\u003c');
const headingOf = (chapter) => [chapter.label, chapter.title].filter(Boolean).join('. ');
const published = (chapter) => !chapter.draft && !chapter.scheduled;

/* ------------------------------------------------------------------ */
/* Адреса                                                               */
/* ------------------------------------------------------------------ */

/** Путь до корня сайта со страницы s/<route>.html: «read/1/12» → «../../../». */
const upFrom = (route) => '../'.repeat(route.split('/').length);

/** Относительная ссылка со страницы s/<from>.html на s/<to>.html: «read/1/1» → «read» = «../../read.html». */
export function relativeHref(from, to) {
  const dir = from.split('/').slice(0, -1);
  const target = `${to}.html`.split('/');
  let common = 0;
  while (common < dir.length && common < target.length - 1 && dir[common] === target[common]) common += 1;
  return '../'.repeat(dir.length - common) + target.slice(common).join('/');
}

/** Абсолютный адрес картинки-превью: карточка 1200×630 из data/images.json или общая обложка сайта. */
export function ogImage(ctx, site, candidates) {
  for (const id of candidates) {
    if (id && ctx.imageManifest?.images?.[id]?.og) return `${site.url}${OG_CARD.root}${id}.jpg`;
  }
  return site.socialImage ? `${site.url}${site.socialImage}` : null;
}

/** canonical, Open Graph и Twitter — для главной (index.html) и всех страниц s/**. */
export function ogTags({ site, type, title, description, url, image, imageAlt }) {
  return [
    `<link rel="canonical" href="${attr(url)}">`,
    `<meta property="og:site_name" content="${attr(site.title)}">`,
    '<meta property="og:locale" content="ru_RU">',
    `<meta property="og:type" content="${type}">`,
    `<meta property="og:title" content="${attr(title)}">`,
    `<meta property="og:description" content="${attr(description)}">`,
    `<meta property="og:url" content="${attr(url)}">`,
    ...(image ? [
      `<meta property="og:image" content="${attr(image)}">`,
      `<meta property="og:image:width" content="${OG_CARD.width}">`,
      `<meta property="og:image:height" content="${OG_CARD.height}">`,
      `<meta property="og:image:alt" content="${attr(imageAlt ?? title)}">`,
    ] : []),
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">`,
  ];
}

/* ------------------------------------------------------------------ */
/* Общая вёрстка                                                        */
/* ------------------------------------------------------------------ */

const FONTS = [
  ['Forum', 400, 'normal', 'forum-cyrillic-400-normal', 'cyrillic'],
  ['Forum', 400, 'normal', 'forum-latin-400-normal', 'latin'],
  ['EB Garamond', 400, 'normal', 'eb-garamond-cyrillic-400-normal', 'cyrillic'],
  ['EB Garamond', 400, 'normal', 'eb-garamond-latin-400-normal', 'latin'],
  ['EB Garamond', 400, 'italic', 'eb-garamond-cyrillic-400-italic', 'cyrillic'],
  ['EB Garamond', 600, 'normal', 'eb-garamond-cyrillic-600-normal', 'cyrillic'],
];
const RANGES = {
  cyrillic: 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116',
  latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2212,U+FEFF,U+FFFD',
};
/** Шрифты, без которых первый экран перестраивается: текст и заголовки кириллицей. */
const PRELOAD = ['eb-garamond-cyrillic-400-normal', 'forum-cyrillic-400-normal'];

const fontFaces = (up) => FONTS.map(([family, weight, style, file, range]) => `@font-face{font-family:'${family}';font-style:${style};font-weight:${weight};font-display:swap;src:url(${up}assets/fonts/${file}.woff2) format('woff2');unicode-range:${RANGES[range]}}`).join('');

// Палитра сайта (src/styles/tokens.css): обсидиан, графит, тусклое золото
const STYLE = ':root{color-scheme:dark;--bg:#0c1017;--surface:#151b24;--line:#2a3340;--text:#dbe0e7;--muted:#8e98a6;--gold:#c2a36b;--gold-light:#e0c58f;--display:Forum,\'Times New Roman\',serif}'
  + 'html{background:var(--bg);color:var(--text);font:1.1875rem/1.6 \'EB Garamond\',Georgia,\'Noto Serif\',\'Times New Roman\',serif;-webkit-text-size-adjust:100%}'
  + 'body{margin:0}a{color:var(--gold)}a:hover{color:var(--gold-light)}:focus-visible{outline:2px solid var(--gold-light);outline-offset:2px}'
  + '.skip{position:absolute;left:-999px}.skip:focus{left:1rem;top:1rem;background:var(--surface);padding:.5rem 1rem;z-index:1}'
  + '.top{display:grid;grid-template-columns:1fr auto;grid-template-areas:"brand open" "nav nav";align-items:center;gap:.5rem 1rem;max-width:62rem;margin:0 auto;padding:.75rem 1rem;border-bottom:1px solid var(--line)}'
  + '.brand{grid-area:brand;min-width:0;overflow:hidden;text-overflow:ellipsis;font-family:var(--display);font-size:1.125rem;color:var(--gold-light);text-decoration:none;white-space:nowrap}.top>.btn{grid-area:open;white-space:nowrap}'
  + '.sections{grid-area:nav;display:flex;gap:1.1rem;overflow-x:auto;white-space:nowrap;font-size:.9375rem}.sections a{color:var(--text);text-decoration:none;padding:.25rem 0}.sections a:hover{color:var(--gold-light)}'
  + '.btn{display:inline-block;padding:.4em 1em;border:1px solid var(--gold);border-radius:999px;color:var(--gold-light);text-decoration:none;font-size:.9375rem;line-height:1.4}.btn:hover{background:rgb(194 163 107/.12)}.top>.btn{padding:.35em .8em;font-size:.875rem}'
  + '@media (min-width:48rem){.top{grid-template-columns:auto 1fr auto;grid-template-areas:"brand nav open";padding:.875rem 1.25rem}.brand{font-size:1.375rem}.sections{justify-content:center;font-size:1rem}.top>.btn{padding:.4em 1em;font-size:.9375rem}}'
  + 'main{max-width:36em;margin:0 auto;padding:1rem 1.25rem 3rem}'
  + '.crumbs ol{list-style:none;display:flex;flex-wrap:wrap;gap:.25rem .5rem;margin:0 0 1.25rem;padding:0;font-size:.875rem;color:var(--muted)}.crumbs li+li::before{content:"›";margin-right:.5rem}'
  + 'h1,h2,h3{font-family:var(--display);font-weight:400;line-height:1.2;color:var(--gold-light)}h1{font-size:2.25rem;margin:.25rem 0 .75rem}h2{font-size:1.5rem;margin:2rem 0 .75rem}h3{font-size:1.25rem}'
  + '.kicker{margin:0;color:var(--muted);font-size:.8125rem;letter-spacing:.12em;text-transform:uppercase}.meta{color:var(--muted);font-size:1rem;margin:0 0 1.5rem}'
  + '.text{font-kerning:normal;font-variant-numeric:oldstyle-nums}.text p{margin:0 0 .8em}.md-scene-title{text-align:center;margin:2em 0 1em!important}.md-break{border:0;margin:2em 0;text-align:center;color:var(--gold)}.md-break::after{content:"❖"}'
  + '.md-quote{margin:1.5em 0;padding-left:1em;border-left:2px solid var(--gold)}.md-list{padding-left:1.25em}'
  + 'figure{margin:2em 0}figure img{display:block;width:100%;height:auto;border-radius:4px;background:var(--surface)}figcaption{margin-top:.5em;color:var(--muted);font-size:.9375rem;text-align:center}'
  + '.sp-locked{display:inline-block;padding:0 .5em;border:1px dashed var(--line);border-radius:4px;color:var(--muted);font-size:.9em}'
  + '.pager{display:flex;flex-wrap:wrap;justify-content:space-between;gap:.75rem 1.5rem;margin:2.5rem 0 0;padding-top:1.25rem;border-top:1px solid var(--line);font-size:1rem}.pager a{text-decoration:none}'
  + '.toc{padding-left:0;list-style:none}.toc li{padding:.3rem 0;border-bottom:1px solid var(--line)}.toc a{text-decoration:none}'
  + '.cta{margin-top:2.5rem;padding:1.25rem 1.5rem;border:1px solid var(--line);border-radius:6px;background:var(--surface)}.cta h2{margin-top:0}.cta p{margin:.5rem 0}'
  + 'footer{max-width:36em;margin:0 auto;padding:1.5rem 1.25rem 2.5rem;color:var(--muted);font-size:.9375rem;border-top:1px solid var(--line)}'
  + '.muted{color:var(--muted)}.lead{font-size:1.25rem}.portrait{max-width:20rem;margin:1rem 0 1.5rem}'
  + '.facts{display:grid;grid-template-columns:minmax(6rem,auto) 1fr;gap:.35rem 1rem;margin:1rem 0}.facts dt{color:var(--muted)}.facts dd{margin:0}'
  + '.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(9.5rem,1fr));gap:1.25rem 1rem;margin:0;padding:0;list-style:none}.cards li{display:flex;flex-direction:column;gap:.25rem;font-size:1rem}.cards img{display:block;width:100%;height:auto;border-radius:4px;background:var(--surface)}.cards a{text-decoration:none}.cards a span{display:block;margin-top:.35rem}'
  + '@media (max-width:30rem){h1{font-size:1.875rem}}';

const SECTIONS = [['read', 'Оглавление'], ['characters', 'Персонажи'], ['codex', 'Кодекс'], ['gallery', 'Галерея']];

/** «Подписаться»: Telegram (если канал задан в site.json) и RSS. */
function subscribe(site, up) {
  const channel = parseTelegramChannel(site.telegram);
  const links = [
    ...(channel ? [`<a href="${attr(telegramUrl(channel))}" rel="noopener">Telegram</a>`] : []),
    `<a href="${up}feed.xml">RSS</a>`,
  ];
  return `<p>Новые главы: ${links.join(' · ')}</p>`;
}

/** Блок «Читать в приложении» — что даёт читалка, кнопка и подписка. */
function appBlock(site, route, up, button = 'Открыть в читалке') {
  return `<aside class="cta" aria-labelledby="cta-title">
<h2 id="cta-title">Читать в приложении</h2>
<p>Закладки и цитаты, прогресс чтения, темы и шрифты, чтение без интернета — всё в читалке «${attr(site.title)}».</p>
<p><a class="btn" href="${up}#/${route}">${attr(button)}</a></p>
${subscribe(site, up)}
</aside>`;
}

/**
 * Общая вёрстка страницы s/<route>.html.
 * @param {{
 *   site: object, route: string, title: string, description: string, image?: string|null, imageAlt?: string,
 *   type?: string, breadcrumbs?: { name: string, route?: string }[], body: string, jsonLd?: object[], noindex?: boolean,
 * }} page — breadcrumbs: route — маршрут страницы s/ («read»), '' — главная, нет — текущая страница
 */
export function staticPage({ site, route, title, description, image = null, imageAlt, type = 'article', breadcrumbs = [], body, jsonLd = [], noindex = false }) {
  const up = upFrom(route);
  const url = `${site.url}s/${route}.html`;
  const fullTitle = `${title} — ${site.title}`;
  const hrefOf = (target) => (target === '' ? up : relativeHref(route, target));
  const urlOf = (target) => (target === undefined ? url : target === '' ? site.url : `${site.url}s/${target}.html`);
  const crumbs = breadcrumbs.length ? `<nav class="crumbs" aria-label="Вы здесь"><ol>${breadcrumbs.map((c) => (c.route === undefined
    ? `<li aria-current="page">${attr(c.name)}</li>`
    : `<li><a href="${hrefOf(c.route)}">${attr(c.name)}</a></li>`)).join('')}</ol></nav>\n` : '';
  const trail = breadcrumbs.length ? [{
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: urlOf(c.route) })),
  }] : [];
  const year = site.copyrightYear ? `${site.copyrightYear} ` : '';
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>try{if(localStorage.getItem('${STORE_KEY}')!==null)location.replace('${up}#/${route}')}catch(e){}</script>
<title>${attr(fullTitle)}</title>
<meta name="description" content="${attr(description)}">
${noindex ? '<meta name="robots" content="noindex, follow">\n' : ''}${ogTags({ site, type, title: fullTitle, description, url, image, imageAlt }).join('\n')}
<meta name="theme-color" content="${THEME_COLOR}">
<link rel="icon" href="${up}favicon.svg" type="image/svg+xml">
<link rel="alternate" type="application/rss+xml" title="${attr(site.title)} — новые главы" href="${up}feed.xml">
${PRELOAD.map((file) => `<link rel="preload" href="${up}assets/fonts/${file}.woff2" as="font" type="font/woff2" crossorigin>`).join('\n')}
<style>${fontFaces(up)}${STYLE}</style>
${[...jsonLd, ...trail].map((item) => `<script type="application/ld+json">${ld(item)}</script>`).join('\n')}
</head>
<body>
<a class="skip" href="#main">К содержанию</a>
<header class="top">
<a class="brand" href="${up}">${attr(site.title)}</a>
<nav class="sections" aria-label="Разделы">${SECTIONS.map(([target, name]) => `<a href="${relativeHref(route, target)}">${name}</a>`).join('')}</nav>
<a class="btn" href="${up}#/${route}">Открыть в читалке</a>
</header>
<main id="main">
${crumbs}${body}
</main>
<footer>
<p>© ${year}${attr(site.author ?? '')} · «${attr(site.title)}»</p>
</footer>
</body>
</html>
`;
}

/* ------------------------------------------------------------------ */
/* Тексты                                                               */
/* ------------------------------------------------------------------ */

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

/** «3 декабря 2026» — день так, как его записал автор (без Intl: одинаково в Node и в браузере). */
function dayText(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ''));
  return match ? `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}` : '';
}

/** Машинная дата публикации: время — в UTC (ISO), просто день — как есть. */
function isoDate(value) {
  const date = parsePublishDate(value);
  if (!date) return null;
  return hasPublishTime(value) ? date.toISOString() : String(value).trim().slice(0, 10);
}

/** Ссылки [[…]] — на статические страницы; для каждой страницы — относительный адрес. */
function linkResolver(characters, articles) {
  const toRoute = createLinkResolver({ characters, articles }, { toHref: (route) => route });
  return (from) => (target) => {
    const route = toRoute(target);
    return route ? relativeHref(from, route) : null;
  };
}

/** <figure> иллюстрации из галереи: картинка с srcset от корня сайта. */
function figureHtml(ctx, item, caption, up) {
  const attrs = imageAttrs(ctx.imageManifest?.images, item.image);
  if (!attrs) return null;
  const srcset = attrs.srcset.split(', ').map((part) => `${up}${part}`).join(', ');
  const title = caption || item.title;
  return `<figure><img src="${up}${attrs.src}" srcset="${srcset}" sizes="(min-width: 46rem) 43rem, 100vw" width="${attrs.width}" height="${attrs.height}" alt="${attr(title)}" loading="lazy" decoding="async"><figcaption>${attr(title)}</figcaption></figure>`;
}

/* ------------------------------------------------------------------ */
/* Главы и оглавление                                                   */
/* ------------------------------------------------------------------ */

function chapterPages(ctx, site, { book, bookBodies, galleryById, links }) {
  const list = book.volumes.flatMap((volume) => volume.chapters.filter(published).map((chapter) => ({ volume, chapter })));
  const bookLd = { '@type': 'Book', name: site.title, ...(site.author ? { author: { '@type': 'Person', name: site.author } } : {}), url: site.url };
  const pages = [];
  list.forEach(({ volume, chapter }, index) => {
    const route = `read/${volume.number}/${chapter.id}`;
    const up = upFrom(route);
    const heading = headingOf(chapter);
    const body = bookBodies.get(`${volume.number}/${chapter.id}`) ?? '';
    const resolveLink = links(route);
    const text = renderBlocks(parseBlocks(body), {
      skipH1: true,
      spoilers: 'static',
      spoilerLabel: (ref) => spoilerLabel(ref, book),
      resolveLink,
      resolveFigure: (ref, caption) => {
        const item = galleryById.get(ref);
        return item ? figureHtml(ctx, item, caption, up) : null;
      },
    });
    const neighbour = (other, rel, arrowLeft) => {
      if (!other) return '';
      const prefix = other.volume.number !== volume.number ? `${other.volume.title} · ` : '';
      const name = `${prefix}${headingOf(other.chapter)}`;
      const href = relativeHref(route, `read/${other.volume.number}/${other.chapter.id}`);
      return `<a rel="${rel}" href="${href}">${arrowLeft ? `← ${attr(name)}` : `${attr(name)} →`}</a>`;
    };
    const date = isoDate(chapter.publishedAt);
    const meta = [date ? `<time datetime="${date}">${dayText(chapter.publishedAt)}</time>` : '', readingTimeText(chapter.words)].filter(Boolean).join(' · ');
    const figure = chapter.figures.map((ref) => galleryById.get(ref)).find(Boolean);
    pages.push({
      route,
      lastmod: date,
      html: staticPage({
        site,
        route,
        title: heading,
        description: excerpt(body, DESCRIPTION_LENGTH) || site.description,
        image: ogImage(ctx, site, [figure?.image]),
        imageAlt: figure?.title ?? heading,
        breadcrumbs: [{ name: site.title, route: '' }, { name: 'Оглавление', route: 'read' }, { name: heading }],
        jsonLd: [{
          '@context': 'https://schema.org',
          '@type': 'Chapter',
          name: heading,
          url: `${site.url}s/${route}.html`,
          inLanguage: 'ru',
          ...(date ? { datePublished: date } : {}),
          isPartOf: bookLd,
        }],
        body: `<article>
<p class="kicker">${attr(volume.title)}</p>
<h1>${attr(heading)}</h1>
<p class="meta">${meta}</p>
<div class="text">
${text}
</div>
<nav class="pager" aria-label="Главы">${neighbour(list[index - 1], 'prev', true)}<a href="${relativeHref(route, 'read')}">Оглавление</a>${neighbour(list[index + 1], 'next', false)}</nav>
</article>
${appBlock(site, route, up, 'Открыть главу в читалке')}`,
      }),
    });
  });
  return pages;
}

function tocPage(site, book) {
  const route = 'read';
  const volumes = book.volumes.map((volume) => {
    const chapters = volume.chapters.filter(published);
    if (!chapters.length) return '';
    const items = chapters.map((chapter) => `<li><a href="${relativeHref(route, `read/${volume.number}/${chapter.id}`)}">${attr(headingOf(chapter))}</a></li>`).join('\n');
    const words = chapters.reduce((sum, c) => sum + c.words, 0);
    return `<section aria-labelledby="vol-${volume.number}">
<h2 id="vol-${volume.number}">${attr(volume.title)}</h2>
${volume.subtitle ? `<p class="kicker">${attr(volume.subtitle)}</p>\n` : ''}${volume.description ? `<p>${attr(volume.description)}</p>\n` : ''}<p class="meta">${readingTimeText(words)}</p>
<ol class="toc">
${items}
</ol>
</section>`;
  }).filter(Boolean).join('\n');
  return {
    route,
    html: staticPage({
      site,
      route,
      title: 'Оглавление',
      description: site.description,
      image: site.socialImage ? `${site.url}${site.socialImage}` : null,
      imageAlt: site.socialImageAlt ?? site.title,
      type: 'website',
      breadcrumbs: [{ name: site.title, route: '' }, { name: 'Оглавление' }],
      jsonLd: [{
        '@context': 'https://schema.org',
        '@type': 'Book',
        name: site.title,
        ...(site.titleLatin ? { alternateName: site.titleLatin } : {}),
        ...(site.author ? { author: { '@type': 'Person', name: site.author } } : {}),
        ...(site.genre ? { genre: site.genre } : {}),
        inLanguage: 'ru',
        description: site.description,
        url: site.url,
      }],
      body: `<p class="kicker">${attr(site.title)}</p>
<h1>Оглавление</h1>
${site.annotation ? `<p>${attr(site.annotation)}</p>\n` : ''}${volumes}
${appBlock(site, route, upFrom(route), 'Читать в приложении')}`,
    }),
  };
}

/* ------------------------------------------------------------------ */
/* Анкеты персонажей                                                    */
/* ------------------------------------------------------------------ */

/** Открыто ли для всех: элементы с unlockChapter на статические страницы не попадают совсем. */
const isOpen = (item) => !(item && typeof item === 'object' && item.unlockChapter !== undefined && item.unlockChapter !== null);

/** Маленькая картинка для сеток разделов. */
function thumb(ctx, id, up, alt = '') {
  const attrs = imageAttrs(ctx.imageManifest?.images, id);
  if (!attrs) return '';
  const srcset = attrs.srcset.split(', ').map((part) => `${up}${part}`).join(', ');
  return `<img src="${up}${attrs.src}" srcset="${srcset}" sizes="(min-width: 40rem) 11rem, 45vw" width="${attrs.width}" height="${attrs.height}" alt="${attr(alt)}" loading="lazy" decoding="async">`;
}

const definitions = (rows, inline) => (rows.length
  ? `<dl class="facts">${rows.map((row) => `<dt>${attr(row.label)}</dt><dd>${inline(row.value)}</dd>`).join('')}</dl>`
  : '');

function characterPage(ctx, site, c, { book, byId, links }) {
  const route = `characters/${c.id}`;
  const up = upFrom(route);
  const resolveLink = links(route);
  const inline = (text, extra = {}) => renderInline(String(text ?? ''), { spoilers: 'static', spoilerLabel: (ref) => spoilerLabel(ref, book), resolveLink, ...extra });
  const items = (list, tag = 'ul') => (list.length ? `<${tag}>${list.map((t) => `<li>${inline(t)}</li>`).join('')}</${tag}>` : '');
  const sections = [];
  const add = (title, body) => body && sections.push(`<section>\n<h2>${title}</h2>\n${body}\n</section>`);

  add('Описание', c.summary && `<p>${inline(c.summary)}</p>`);
  add('Характер', [c.personality ? `<p>${inline(c.personality)}</p>` : '', items(c.traits ?? [])].join(''));
  add('История', c.biography && `<p>${inline(c.biography)}</p>`);
  const weapons = (c.weapons ?? []).filter(isOpen);
  const skills = (c.skills ?? []).filter(isOpen);
  add('В бою', [
    weapons.length ? `<h3>Оружие</h3><ol>${weapons.map((w) => `<li>${attr(w.name)}${w.since ? ` <span class="muted">(${attr(w.since)})</span>` : ''}${w.note ? ` — ${inline(w.note)}` : ''}</li>`).join('')}</ol>` : '',
    definitions(labeledRows(c.combat, COMBAT_LABELS), inline),
    skills.length ? `<h3>Способности</h3><dl class="facts">${skills.map((k) => `<dt>${attr(k.name)}</dt><dd>${inline(k.text ?? '')}</dd>`).join('')}</dl>` : '',
  ].join(''));
  add('Внешность', definitions(labeledRows(c.appearance, APPEARANCE_LABELS), inline));
  const relations = [...(c.relations ?? []), ...(c.relatedBy ?? [])].filter(isOpen)
    .map((link) => ({ link, other: byId.get(link.id) }))
    .filter(({ other }) => other);
  add('Связи', relations.length && `<ul>${relations.map(({ link, other }) => `<li><a href="${relativeHref(route, `characters/${other.id}`)}">${attr(other.name)}</a>${link.relation ? ` — ${inline(link.relation)}` : ''}</li>`).join('')}</ul>`);
  add('Путь', items(c.timeline ?? [], 'ol'));
  add('Интересные факты', items(c.trivia ?? []));

  const art = c.hero ?? c.portrait;
  const attrs = art ? imageAttrs(ctx.imageManifest?.images, art) : null;
  const portrait = attrs ? `<figure class="portrait"><img src="${up}${attrs.src}" srcset="${attrs.srcset.split(', ').map((part) => `${up}${part}`).join(', ')}" sizes="(min-width: 40rem) 20rem, 100vw" width="${attrs.width}" height="${attrs.height}" alt="${attr(c.name)}" decoding="async"></figure>\n` : '';
  const otherNames = [c.fullName, ...(c.aliases ?? [])].filter((n) => n && n !== c.name);
  return {
    route,
    html: staticPage({
      site,
      route,
      title: c.name,
      description: excerpt(c.teaser ?? '', DESCRIPTION_LENGTH) || excerpt(c.summary ?? '', DESCRIPTION_LENGTH) || c.role || site.description,
      image: ogImage(ctx, site, [c.hero, c.portrait, ...(c.images ?? []), ...(c.sheets ?? []).map((s) => s.image)]),
      imageAlt: c.name,
      type: 'profile',
      breadcrumbs: [{ name: site.title, route: '' }, { name: 'Персонажи', route: 'characters' }, { name: c.name }],
      body: `<article>
<p class="kicker">${attr(c.role ?? 'Персонажи')}</p>
<h1>${attr(c.name)}</h1>
${otherNames.length ? `<p class="muted">Также: ${attr(otherNames.join(', '))}</p>\n` : ''}${portrait}${c.quote ? `<blockquote class="md-quote"><p>${inline(c.quote, { quoteDepth: 1 })}</p></blockquote>\n` : ''}${c.teaser ? `<p class="lead">${inline(c.teaser)}</p>\n` : ''}${definitions(labeledRows(c.stats, STAT_LABELS), inline)}
${sections.join('\n')}
</article>
${appBlock(site, route, up)}`,
    }),
  };
}

function charactersHub(ctx, site, characters) {
  const route = 'characters';
  const up = upFrom(route);
  const groups = Object.entries(TIER_LABELS)
    .map(([tier, title]) => ({ title, list: characters.filter((c) => (c.tier ?? 'minor') === tier) }))
    .filter((g) => g.list.length);
  const card = (c) => `<li>${thumb(ctx, c.portrait, up, '')}<a href="${relativeHref(route, `characters/${c.id}`)}">${attr(c.name)}</a>${c.role ? `<span class="muted">${attr(c.role)}</span>` : ''}${c.teaser ? `<span>${attr(excerpt(c.teaser, 160))}</span>` : ''}</li>`;
  return {
    route,
    html: staticPage({
      site,
      route,
      title: 'Персонажи',
      description: `Герои «${site.title}»: анкеты, связи, оружие и путь каждого.`,
      image: site.socialImage ? `${site.url}${site.socialImage}` : null,
      imageAlt: site.socialImageAlt ?? site.title,
      type: 'website',
      breadcrumbs: [{ name: site.title, route: '' }, { name: 'Персонажи' }],
      body: `<h1>Персонажи</h1>
${groups.map((g) => `<section>\n<h2>${attr(g.title)}</h2>\n<ul class="cards">${g.list.map(card).join('')}</ul>\n</section>`).join('\n')}
${appBlock(site, route, up)}`,
    }),
  };
}

/* ------------------------------------------------------------------ */
/* Кодекс                                                               */
/* ------------------------------------------------------------------ */

/** «Скрыто до Главы 5» → «Статья откроется в приложении после Главы 5.» */
function unlockNote(ref, book) {
  const label = spoilerLabel(ref, book);
  return label.startsWith('Скрыто до ')
    ? `Статья откроется в приложении после ${label.slice('Скрыто до '.length)}.`
    : 'Статья о событиях будущих глав — она откроется в приложении позже.';
}

function articlePage(ctx, site, a, { book, codexBodies, categoryTitle, links, chapterRoutes, neighbours }) {
  const route = `codex/${a.category}/${a.id}`;
  const up = upFrom(route);
  const category = categoryTitle.get(a.category) ?? a.category;
  const breadcrumbs = [{ name: site.title, route: '' }, { name: 'Кодекс', route: 'codex' }, { name: category, route: `codex/${a.category}` }, { name: a.title }];
  const head = `<p class="kicker">Кодекс · ${attr(category)}</p>\n<h1>${attr(a.title)}</h1>\n`;
  const common = { site, route, title: a.title, image: ogImage(ctx, site, [a.image]), imageAlt: a.title, breadcrumbs };
  if (a.unlockChapter) {
    return {
      route,
      noindex: true,
      html: staticPage({
        ...common,
        description: `Статья из Кодекса мира «${site.title}».`,
        noindex: true,
        body: `<article>\n${head}<p>${attr(unlockNote(a.unlockChapter, book))}</p>\n</article>\n${appBlock(site, route, up)}`,
      }),
    };
  }
  const resolveLink = links(route);
  const text = renderBlocks(parseBlocks(codexBodies.get(`${a.category}/${a.id}`) ?? '', { mode: 'article' }), {
    headingOffset: 0, spoilers: 'static', spoilerLabel: (ref) => spoilerLabel(ref, book), resolveLink,
  });
  const meta = [a.region ? `Регион: ${attr(a.region)}` : '', a.danger?.raw ? `Опасность: ${attr(a.danger.raw)}` : ''].filter(Boolean).join(' · ');
  const figure = a.image ? figureHtml(ctx, { image: a.image, title: a.title }, '', up) : null;
  const sources = (a.sources ?? []).map((src) => {
    const name = [src.label, src.title].filter(Boolean).join('. ');
    const target = `read/${src.volume}/${src.chapter}`;
    return `<li>${chapterRoutes.has(target) ? `<a href="${relativeHref(route, target)}">${attr(name)}</a>` : attr(name)}</li>`;
  });
  const backlinks = (a.backlinks ?? []).map((b) => `<li><a href="${relativeHref(route, `codex/${b.category}/${b.id}`)}">${attr(b.title)}</a></li>`);
  const { prev, next } = neighbours;
  const pager = `<nav class="pager" aria-label="Статьи раздела">${prev ? `<a rel="prev" href="${relativeHref(route, `codex/${prev.category}/${prev.id}`)}">← ${attr(prev.title)}</a>` : ''}<a href="${relativeHref(route, `codex/${a.category}`)}">${attr(category)}</a>${next ? `<a rel="next" href="${relativeHref(route, `codex/${next.category}/${next.id}`)}">${attr(next.title)} →</a>` : ''}</nav>`;
  return {
    route,
    html: staticPage({
      ...common,
      description: a.excerpt || site.description,
      jsonLd: [{
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: a.title,
        url: `${site.url}s/${route}.html`,
        inLanguage: 'ru',
        ...(common.image ? { image: common.image } : {}),
        isPartOf: { '@type': 'Book', name: site.title, url: site.url },
      }],
      body: `<article>
${head}${a.aliases?.length ? `<p class="muted">Также: ${attr(a.aliases.join(', '))}</p>\n` : ''}${meta ? `<p class="meta">${meta}</p>\n` : ''}${figure ? `${figure}\n` : ''}<div class="text">
${text}
</div>
${sources.length ? `<section>\n<h2>В книге</h2>\n<ul>${sources.join('')}</ul>\n</section>\n` : ''}${backlinks.length ? `<section>\n<h2>Упоминается в</h2>\n<ul>${backlinks.join('')}</ul>\n</section>\n` : ''}${pager}
</article>
${appBlock(site, route, up)}`,
    }),
  };
}

function categoryPage(site, category, articles, { book }) {
  const route = `codex/${category.id}`;
  const up = upFrom(route);
  const row = (a) => `<li><a href="${relativeHref(route, `codex/${a.category}/${a.id}`)}">${attr(a.title)}</a>${a.unlockChapter
    ? `<br><span class="muted">${attr(spoilerLabel(a.unlockChapter, book))}</span>`
    : a.excerpt ? `<br><span class="muted">${attr(excerpt(a.excerpt, 160))}</span>` : ''}</li>`;
  const groups = groupArticles(articles, category);
  const list = groups.map((g) => `${g.group ? `<h2>${attr(g.group)}</h2>\n` : ''}<ul class="toc">${g.articles.map(row).join('')}</ul>`).join('\n');
  return {
    route,
    html: staticPage({
      site,
      route,
      title: category.title,
      description: category.description ? `${category.description} Кодекс мира «${site.title}».` : `Кодекс мира «${site.title}»: ${category.title}.`,
      image: site.socialImage ? `${site.url}${site.socialImage}` : null,
      imageAlt: site.socialImageAlt ?? site.title,
      type: 'website',
      breadcrumbs: [{ name: site.title, route: '' }, { name: 'Кодекс', route: 'codex' }, { name: category.title }],
      body: `<p class="kicker">Кодекс</p>
<h1>${attr(category.title)}</h1>
${category.description ? `<p>${attr(category.description)}</p>\n` : ''}${list}
${appBlock(site, route, up)}`,
    }),
  };
}

function codexHub(site, categories, counts) {
  const route = 'codex';
  const up = upFrom(route);
  const items = categories.map((c) => `<li><a href="${relativeHref(route, `codex/${c.id}`)}">${attr(c.title)}</a> <span class="muted">· ${counts.get(c.id)}</span>${c.description ? `<br><span class="muted">${attr(c.description)}</span>` : ''}</li>`).join('');
  return {
    route,
    html: staticPage({
      site,
      route,
      title: 'Кодекс',
      description: `Кодекс мира «${site.title}»: земли, народы, бестиарий, мифы и артефакты.`,
      image: site.socialImage ? `${site.url}${site.socialImage}` : null,
      imageAlt: site.socialImageAlt ?? site.title,
      type: 'website',
      breadcrumbs: [{ name: site.title, route: '' }, { name: 'Кодекс' }],
      body: `<h1>Кодекс</h1>
<p>Энциклопедия мира Фрейдра: земли и народы, звери и чудовища, мифы, артефакты и учения.</p>
<ul class="toc">${items}</ul>
${appBlock(site, route, up)}`,
    }),
  };
}

/* ------------------------------------------------------------------ */
/* Галерея                                                              */
/* ------------------------------------------------------------------ */

function galleryPage(ctx, site, item, { characterName, chapterRoutes, book, links }) {
  const route = `gallery/${item.id}`;
  const up = upFrom(route);
  const attrs = imageAttrs(ctx.imageManifest?.images, item.image);
  const largest = attrs ? attrs.srcset.split(', ').at(-1).split(' ')[0] : null;
  const picture = attrs ? `<figure><img src="${up}${largest}" srcset="${attrs.srcset.split(', ').map((part) => `${up}${part}`).join(', ')}" sizes="(min-width: 46rem) 43rem, 100vw" width="${attrs.width}" height="${attrs.height}" alt="${attr(item.title)}" decoding="async"></figure>\n` : '';
  const chapter = item.volume !== undefined && item.chapter !== undefined ? `read/${item.volume}/${item.chapter}` : null;
  const chapterInfo = chapter && chapterRoutes.get(chapter);
  const names = (item.characters ?? []).filter((id) => characterName.has(id));
  const parts = [item.label];
  if (item.caption) parts.push(excerpt(item.caption, DESCRIPTION_LENGTH));
  if (item.chapterTitle) parts.push(`Иллюстрация к главе «${item.chapterTitle}»`);
  if (names.length) parts.push(names.map((id) => characterName.get(id)).join(', '));
  const inline = (text) => renderInline(String(text ?? ''), { spoilers: 'static', spoilerLabel: (ref) => spoilerLabel(ref, book), resolveLink: links(route) });
  return {
    route,
    html: staticPage({
      site,
      route,
      title: item.title,
      description: parts.filter(Boolean).join(' · ') || site.description,
      image: ogImage(ctx, site, [item.image]),
      imageAlt: item.title,
      breadcrumbs: [{ name: site.title, route: '' }, { name: 'Галерея', route: 'gallery' }, { name: item.title }],
      jsonLd: largest ? [{ '@context': 'https://schema.org', '@type': 'ImageObject', name: item.title, contentUrl: `${site.url}${largest}`, ...(item.caption ? { caption: excerpt(item.caption, DESCRIPTION_LENGTH) } : {}) }] : [],
      body: `<article>
<p class="kicker">Галерея${item.label ? ` · ${attr(item.label)}` : ''}</p>
<h1>${attr(item.title)}</h1>
${picture}${item.caption ? `<p>${inline(item.caption)}</p>\n` : ''}${chapterInfo ? `<p>Иллюстрация к главе: <a href="${relativeHref(route, chapter)}">${attr(chapterInfo)}</a></p>\n` : ''}${names.length ? `<p>Персонажи: ${names.map((id) => `<a href="${relativeHref(route, `characters/${id}`)}">${attr(characterName.get(id))}</a>`).join(', ')}</p>\n` : ''}</article>
${appBlock(site, route, up)}`,
    }),
  };
}

function galleryHub(ctx, site, items) {
  const route = 'gallery';
  const up = upFrom(route);
  const cards = items.map((item) => `<li><a href="${relativeHref(route, `gallery/${item.id}`)}">${thumb(ctx, item.image, up, item.title)}<span>${attr(item.title)}</span></a></li>`).join('');
  return {
    route,
    html: staticPage({
      site,
      route,
      title: 'Галерея',
      description: `Арты «${site.title}»: сцены, персонажи, карты и обложки.`,
      image: site.socialImage ? `${site.url}${site.socialImage}` : null,
      imageAlt: site.socialImageAlt ?? site.title,
      type: 'website',
      breadcrumbs: [{ name: site.title, route: '' }, { name: 'Галерея' }],
      body: `<h1>Галерея</h1>
<ul class="cards">${cards}</ul>
${appBlock(site, route, up)}`,
    }),
  };
}

/* ------------------------------------------------------------------ */
/* Сборка                                                               */
/* ------------------------------------------------------------------ */

/**
 * Все страницы s/** и записи для sitemap.xml.
 * @returns {{ files: Record<string, string>, entries: { path: string, lastmod?: string, noindex?: boolean }[] }}
 */
export function buildStaticPages(ctx, site, { book, bookBodies, characters, codex, codexBodies, gallery }) {
  const galleryById = new Map(gallery.items.map((item) => [item.id, item]));
  const articles = codex.articles.filter((a) => !a.draft);
  const links = linkResolver(characters, articles);
  // Вышедшие главы: маршрут → «Глава 12. След взрослого» (ссылки из статей и галереи — только на них)
  const chapterRoutes = new Map(book.volumes.flatMap((v) => v.chapters.filter(published).map((c) => [`read/${v.number}/${c.id}`, headingOf(c)])));
  const byId = new Map(characters.map((c) => [c.id, c]));
  const characterName = new Map(characters.map((c) => [c.id, c.name]));
  const categoryTitle = new Map(codex.categories.map((c) => [c.id, c.title]));
  const counts = new Map(codex.categories.map((c) => [c.id, articles.filter((a) => a.category === c.id).length]));
  const categories = codex.categories.filter((c) => counts.get(c.id) > 0);
  const neighbours = (a) => {
    const list = articles.filter((x) => x.category === a.category);
    const i = list.indexOf(a);
    return { prev: list[i - 1] ?? null, next: list[i + 1] ?? null };
  };
  const pages = [
    tocPage(site, book),
    ...chapterPages(ctx, site, { book, bookBodies, galleryById, links }),
    charactersHub(ctx, site, characters),
    ...characters.map((c) => characterPage(ctx, site, c, { book, byId, links })),
    codexHub(site, categories, counts),
    ...categories.map((c) => categoryPage(site, c, articles.filter((a) => a.category === c.id), { book })),
    ...articles.map((a) => articlePage(ctx, site, a, { book, codexBodies, categoryTitle, links, chapterRoutes, neighbours: neighbours(a) })),
    galleryHub(ctx, site, gallery.items),
    ...gallery.items.map((item) => galleryPage(ctx, site, item, { characterName, chapterRoutes, book, links })),
  ];
  const files = {};
  const entries = [];
  for (const page of pages) {
    const path = `s/${page.route}.html`;
    files[path] = page.html;
    entries.push({ path, ...(page.lastmod ? { lastmod: page.lastmod } : {}), ...(page.noindex ? { noindex: true } : {}) });
  }
  return { files, entries };
}

/** sitemap.xml: главная и страницы s/** (кроме закрытых noindex); у глав — день выхода по UTC. */
export function sitemapXml(site, entries) {
  const urls = [{ loc: site.url }, ...entries.filter((e) => !e.noindex).map((e) => ({ loc: `${site.url}${e.path}`, lastmod: e.lastmod?.slice(0, 10) }))];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${escapeHtml(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`;
}

/**
 * robots.txt — только если сайт в корне домена: поисковики читают его лишь там
 * (у …github.io/Novell/ корень чужой). Иначе null.
 */
export function robotsTxt(site) {
  let url;
  try {
    url = new URL(site.url);
  } catch {
    return null;
  }
  if (url.pathname !== '/') return null;
  return `User-agent: *\nAllow: /\n\nSitemap: ${url.origin}/sitemap.xml\n`;
}

/**
 * Ключ IndexNow — 32 шестнадцатеричных знака из адреса сайта: настраивать нечего.
 * Файл s/<ключ>.txt подтверждает, что адреса s/… отправляет владелец (область ключа — папка s/).
 */
export function indexNowKey(siteUrl) {
  const url = String(siteUrl).replace(/\/?$/, '/');
  return [url, `${url}#2`, `${url}#3`, `${url}#4`].map((text) => hashText(text)).join('');
}

