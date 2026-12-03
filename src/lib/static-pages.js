/**
 * Статические страницы s/** для поисковиков и соцсетей: полный текст глав, оглавление, анкеты,
 * статьи Кодекса, галерея и разделы — без JavaScript, со своими стилями в <head>.
 *
 * Кто что видит: новый читатель и поисковик — страницу целиком; кто уже пользовался приложением
 * (в localStorage есть хранилище freydr:v2) — сразу попадает в приложение на тот же маршрут.
 * Спойлеры ||sp:N|…|| и закрытое unlockChapter на эти страницы не попадают — только плашки.
 *
 * Чистый модуль (без Node API и DOM): его вызывает единый сборщик src/lib/indexer.js — и в Node,
 * и в админке, поэтому страницы совпадают байт в байт.
 */
import { parseBlocks, renderBlocks, escapeHtml } from './markdown.js';
import { excerpt } from './content.js';
import { createLinkResolver } from './links.js';
import { spoilerLabel } from './spoilers.js';
import { imageAttrs } from './images.js';
import { readingTimeText } from './book.js';
import { parsePublishDate, hasPublishTime } from './news.js';
import { parseTelegramChannel, telegramUrl } from './social.js';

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
  + '.sp{filter:blur(.3em);cursor:pointer;transition:filter .2s}.sp:hover,.sp:focus{filter:none}'
  + '.sp-locked{display:inline-block;padding:0 .5em;border:1px dashed var(--line);border-radius:4px;color:var(--muted);font-size:.9em}'
  + '.pager{display:flex;flex-wrap:wrap;justify-content:space-between;gap:.75rem 1.5rem;margin:2.5rem 0 0;padding-top:1.25rem;border-top:1px solid var(--line);font-size:1rem}.pager a{text-decoration:none}'
  + '.toc{padding-left:0;list-style:none}.toc li{padding:.3rem 0;border-bottom:1px solid var(--line)}.toc a{text-decoration:none}'
  + '.cta{margin-top:2.5rem;padding:1.25rem 1.5rem;border:1px solid var(--line);border-radius:6px;background:var(--surface)}.cta h2{margin-top:0}.cta p{margin:.5rem 0}'
  + 'footer{max-width:36em;margin:0 auto;padding:1.5rem 1.25rem 2.5rem;color:var(--muted);font-size:.9375rem;border-top:1px solid var(--line)}'
  + '@media (max-width:30rem){h1{font-size:1.875rem}}@media (prefers-reduced-motion:reduce){.sp{transition:none}}';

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
/* Остальные страницы (анкеты, Кодекс, галерея) — заголовок и описание   */
/* ------------------------------------------------------------------ */

function briefPage(site, { route, heading, description, image, imageAlt, kicker }) {
  const up = upFrom(route);
  return {
    route,
    html: staticPage({
      site,
      route,
      title: heading,
      description,
      image,
      imageAlt,
      body: `<p class="kicker">${attr(kicker)}</p>
<h1>${attr(heading)}</h1>
<p>${attr(description)}</p>
${appBlock(site, route, up)}`,
    }),
  };
}

function otherPages(ctx, site, { characters, codex, gallery }) {
  const pages = [];
  const characterName = new Map(characters.map((c) => [c.id, c.name]));
  for (const c of characters) {
    pages.push(briefPage(site, {
      route: `characters/${c.id}`,
      heading: c.name,
      kicker: 'Персонажи',
      description: excerpt(c.teaser ?? '', DESCRIPTION_LENGTH) || excerpt(c.summary ?? '', DESCRIPTION_LENGTH) || c.role || site.description,
      image: ogImage(ctx, site, [c.hero, c.portrait, ...(c.images ?? []), ...(c.sheets ?? []).map((s) => s.image)]),
      imageAlt: c.name,
    }));
  }
  const categoryTitle = new Map(codex.categories.map((c) => [c.id, c.title]));
  for (const a of codex.articles.filter((x) => !x.draft)) {
    pages.push(briefPage(site, {
      route: `codex/${a.category}/${a.id}`,
      heading: a.title,
      kicker: `Кодекс · ${categoryTitle.get(a.category) ?? ''}`,
      // Статья, скрытая до главы, не пересказывает себя в превью
      description: a.unlockChapter ? `Статья из Кодекса мира «${site.title}».` : a.excerpt || site.description,
      image: ogImage(ctx, site, [a.image]),
      imageAlt: a.title,
    }));
  }
  for (const item of gallery.items) {
    const parts = [item.label];
    if (item.caption) parts.push(excerpt(item.caption, DESCRIPTION_LENGTH));
    if (item.chapterTitle) parts.push(`Иллюстрация к главе «${item.chapterTitle}»`);
    const names = (item.characters ?? []).map((id) => characterName.get(id)).filter(Boolean);
    if (names.length) parts.push(names.join(', '));
    pages.push(briefPage(site, {
      route: `gallery/${item.id}`,
      heading: item.title,
      kicker: 'Галерея',
      description: parts.filter(Boolean).join(' · ') || site.description,
      image: ogImage(ctx, site, [item.image]),
      imageAlt: item.title,
    }));
  }
  return pages;
}

/* ------------------------------------------------------------------ */
/* Сборка                                                               */
/* ------------------------------------------------------------------ */

/**
 * Все страницы s/** и записи для sitemap.xml.
 * @returns {{ files: Record<string, string>, entries: { path: string, lastmod?: string, noindex?: boolean }[] }}
 */
export function buildStaticPages(ctx, site, { book, bookBodies, characters, codex, gallery }) {
  const galleryById = new Map(gallery.items.map((item) => [item.id, item]));
  const links = linkResolver(characters, codex.articles.filter((a) => !a.draft));
  const pages = [
    tocPage(site, book),
    ...chapterPages(ctx, site, { book, bookBodies, galleryById, links }),
    ...otherPages(ctx, site, { characters, codex, gallery }),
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

/** sitemap.xml: главная и страницы s/** (кроме закрытых noindex). */
export function sitemapXml(site, entries) {
  const urls = [{ loc: site.url }, ...entries.filter((e) => !e.noindex).map((e) => ({ loc: `${site.url}${e.path}`, lastmod: e.lastmod }))];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${escapeHtml(u.loc)}</loc></url>`).join('\n')}
</urlset>
`;
}
