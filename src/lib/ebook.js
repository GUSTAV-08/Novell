/**
 * Книга для электронных читалок (tests/ebook.test.mjs): FB2 (PocketBook, FBReader, Литрес)
 * и EPUB 3 с оглавлением NCX (Kindle через «Send to Kindle», Apple Books, Google Play Книги).
 * Собирается в браузере читателя из тех же Markdown-глав, что показывает читалка.
 */
import { renderInline, escapeHtml } from './markdown.js';

const x = (value) => escapeHtml(String(value ?? ''));

/** Встроенная разметка → XML: жирный и курсив сохраняются, спойлеры и ссылки — простым текстом. */
export function inlineXml(text, flavor = 'xhtml') {
  let out = renderInline(text, { resolveLink: () => null })
    .replace(/<span class="md-link is-missing">([\s\S]*?)<\/span>/g, '$1')
    .replace(/<span class="spoiler"[^>]*>([\s\S]*?)<\/span>/g, '$1')
    .replace(/<span class="spoiler-gate" data-unlock="[^"]*"><span class="spoiler-gate-content">([\s\S]*?)<\/span><\/span>/g, '$1');
  if (flavor === 'fb2') out = out.replace(/<em>/g, '<emphasis>').replace(/<\/em>/g, '</emphasis>');
  return out;
}

const heading = (chapter) => [chapter.label, chapter.title].filter(Boolean).join('. ');
const fullTitle = (meta) => `${meta.title}. ${meta.volumeTitle}`;

function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const isoDay = (date) => date.toISOString().slice(0, 10);

/* ---------------- FB2 ---------------- */

function fb2Blocks(blocks, figures) {
  const out = [];
  for (const block of blocks) {
    if (block.type === 'heading') {
      if (block.level > 1) out.push(`<subtitle>${inlineXml(block.text, 'fb2')}</subtitle>`);
    } else if (block.type === 'paragraph') {
      out.push(`<p>${inlineXml(block.text, 'fb2')}</p>`);
    } else if (block.type === 'quote') {
      out.push(`<cite>${block.lines.map((line) => `<p>${inlineXml(line, 'fb2')}</p>`).join('')}</cite>`);
    } else if (block.type === 'break') {
      out.push('<subtitle>* * *</subtitle>');
    } else if (block.type === 'list') {
      out.push(...block.items.map((item) => `<p>• ${inlineXml(item, 'fb2')}</p>`));
    } else if (block.type === 'figure' && block.ref && figures[block.ref]) {
      const figure = figures[block.ref];
      out.push(`<image l:href="#${x(figure.file)}"/>`);
      const caption = block.caption || figure.caption;
      if (caption) out.push(`<p><emphasis>${inlineXml(caption, 'fb2')}</emphasis></p>`);
    }
  }
  return out.length ? out : ['<empty-line/>'];
}

/**
 * @param {{ meta: object, chapters: {id, label, title, blocks}[], figures: Record<string, {file, caption}>,
 *   images: {file, bytes, mediaType}[], cover?: {file, bytes, mediaType} }} book
 * @returns {string} FB2 (XML)
 */
export function buildFb2({ meta, chapters, figures = {}, images = [], cover = null }) {
  const day = isoDay(meta.date);
  const human = meta.date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const sections = chapters.map((chapter) => [
    '<section>',
    `<title>${[chapter.label, chapter.title].filter(Boolean).map((part) => `<p>${x(part)}</p>`).join('')}</title>`,
    ...fb2Blocks(chapter.blocks, figures),
    '</section>',
  ].join('\n'));
  const binaries = [...(cover ? [cover] : []), ...images]
    .map((image) => `<binary id="${x(image.file)}" content-type="${x(image.mediaType)}">${toBase64(image.bytes)}</binary>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
<description>
<title-info>
<genre>sf_fantasy</genre>
<author><nickname>${x(meta.author)}</nickname></author>
<book-title>${x(fullTitle(meta))}</book-title>
${meta.annotation ? `<annotation><p>${x(meta.annotation)}</p></annotation>\n` : ''}${cover ? `<coverpage><image l:href="#${x(cover.file)}"/></coverpage>\n` : ''}<lang>ru</lang>
<sequence name="${x(meta.title)}" number="${Number(meta.volumeNumber) || 1}"/>
</title-info>
<document-info>
<author><nickname>${x(meta.author)}</nickname></author>
<program-used>${x(meta.title)} — сайт книги</program-used>
<date value="${day}">${x(human)}</date>
${meta.url ? `<src-url>${x(meta.url)}</src-url>\n` : ''}<id>freydr-volume-${Number(meta.volumeNumber) || 1}</id>
<version>1.0</version>
</document-info>
</description>
<body>
<title><p>${x(meta.title)}</p><p>${x(meta.volumeTitle)}</p></title>
${sections.join('\n')}
</body>
${binaries.join('\n')}
</FictionBook>
`;
}

/* ---------------- EPUB ---------------- */

const XHTML_HEAD = (title, css) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ru" lang="ru">
<head>
<meta charset="UTF-8"/>
<title>${x(title)}</title>
<link rel="stylesheet" type="text/css" href="${css}"/>
</head>`;

function xhtmlBlocks(blocks, figures) {
  const out = [];
  for (const block of blocks) {
    if (block.type === 'heading') {
      if (block.level > 1) out.push(`<h2>${inlineXml(block.text)}</h2>`);
    } else if (block.type === 'paragraph') {
      out.push(`<p>${inlineXml(block.text)}</p>`);
    } else if (block.type === 'quote') {
      out.push(`<blockquote>${block.lines.map((line) => `<p>${inlineXml(line)}</p>`).join('')}</blockquote>`);
    } else if (block.type === 'break') {
      out.push('<hr class="break"/>');
    } else if (block.type === 'list') {
      out.push(`<ul>${block.items.map((item) => `<li>${inlineXml(item)}</li>`).join('')}</ul>`);
    } else if (block.type === 'figure' && block.ref && figures[block.ref]) {
      const figure = figures[block.ref];
      const caption = block.caption || figure.caption || '';
      out.push(`<figure><img src="../images/${x(figure.file)}" alt="${x(caption)}"/>${caption ? `<figcaption>${inlineXml(caption)}</figcaption>` : ''}</figure>`);
    }
  }
  return out;
}

const STYLES = `body { margin: 0 5%; font-family: Georgia, "Times New Roman", serif; line-height: 1.5; }
h1 { margin: 2em 0 1.5em; font-weight: normal; text-align: center; page-break-before: always; }
h2 { margin: 1.5em 0 0.8em; font-size: 1.1em; text-align: center; }
p { margin: 0; text-indent: 1.5em; text-align: justify; }
blockquote { margin: 1em 2em; font-style: italic; }
blockquote p { text-indent: 0; }
hr.break { margin: 1.2em auto; width: 20%; border: 0; border-top: 1px solid #999; }
figure { margin: 1.5em 0; text-align: center; page-break-inside: avoid; }
figure img { max-width: 100%; }
figcaption { font-size: 0.85em; font-style: italic; }
.cover { margin: 0; padding: 0; text-align: center; }
.cover img { max-width: 100%; max-height: 100%; }
.title-page { margin-top: 20%; text-align: center; }
.title-page p { text-indent: 0; text-align: center; }
.title-page .book { font-size: 2em; margin-bottom: 0.3em; }
.title-page .volume { font-size: 1.3em; margin-bottom: 2em; }
.title-page .annotation { margin-top: 3em; font-style: italic; }
nav ol { list-style: none; padding: 0; }
nav li { margin: 0.4em 0; }
`;

/**
 * @returns {{ name: string, data: string | Uint8Array }[]} файлы EPUB по порядку — для createZip
 */
export function buildEpub({ meta, chapters, figures = {}, images = [], cover = null }) {
  const title = fullTitle(meta);
  const identifier = `${meta.url ?? 'https://freydr.invalid/'}read/${Number(meta.volumeNumber) || 1}`;
  const modified = `${meta.date.toISOString().slice(0, 19)}Z`;
  const media = (file) => (/\.png$/i.test(file) ? 'image/png' : 'image/jpeg');
  const items = chapters.map((chapter) => ({ chapter, id: `ch-${chapter.id}`, href: `chapters/ch-${chapter.id}.xhtml` }));
  const files = [
    { name: 'mimetype', data: 'application/epub+zip' },
    {
      name: 'META-INF/container.xml',
      data: `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`,
    },
  ];
  const manifest = [
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '<item id="css" href="styles.css" media-type="text/css"/>',
    ...(cover ? [
      `<item id="cover-image" href="images/${x(cover.file)}" media-type="${media(cover.file)}" properties="cover-image"/>`,
      '<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>',
    ] : []),
    '<item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>',
    ...items.map((item) => `<item id="${x(item.id)}" href="${x(item.href)}" media-type="application/xhtml+xml"/>`),
    ...images.map((image, i) => `<item id="img-${i + 1}" href="images/${x(image.file)}" media-type="${x(image.mediaType)}"/>`),
  ];
  const spine = [...(cover ? ['<itemref idref="cover" linear="yes"/>'] : []), '<itemref idref="title"/>', ...items.map((item) => `<itemref idref="${x(item.id)}"/>`)];
  files.push({
    name: 'OEBPS/content.opf',
    data: `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="ru">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${x(identifier)}</dc:identifier>
    <dc:title>${x(title)}</dc:title>
    <dc:creator>${x(meta.author)}</dc:creator>
    <dc:language>ru</dc:language>
${meta.annotation ? `    <dc:description>${x(meta.annotation)}</dc:description>\n` : ''}    <meta property="dcterms:modified">${modified}</meta>
${cover ? '    <meta name="cover" content="cover-image"/>\n' : ''}  </metadata>
  <manifest>
    ${manifest.join('\n    ')}
  </manifest>
  <spine toc="ncx">
    ${spine.join('\n    ')}
  </spine>
</package>
`,
  });
  files.push({
    name: 'OEBPS/nav.xhtml',
    data: `${XHTML_HEAD('Оглавление', 'styles.css')}
<body>
<nav epub:type="toc" id="toc">
<h1>Оглавление</h1>
<ol>
${items.map((item) => `<li><a href="${x(item.href)}">${x(heading(item.chapter))}</a></li>`).join('\n')}
</ol>
</nav>
</body>
</html>
`,
  });
  files.push({
    name: 'OEBPS/toc.ncx',
    data: `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="ru">
  <head><meta name="dtb:uid" content="${x(identifier)}"/></head>
  <docTitle><text>${x(title)}</text></docTitle>
  <navMap>
${items.map((item, i) => `    <navPoint id="nav-${i + 1}" playOrder="${i + 1}"><navLabel><text>${x(heading(item.chapter))}</text></navLabel><content src="${x(item.href)}"/></navPoint>`).join('\n')}
  </navMap>
</ncx>
`,
  });
  files.push({ name: 'OEBPS/styles.css', data: STYLES });
  if (cover) {
    files.push({
      name: 'OEBPS/cover.xhtml',
      data: `${XHTML_HEAD('Обложка', 'styles.css')}
<body class="cover"><section epub:type="cover"><img src="images/${x(cover.file)}" alt="${x(title)}"/></section></body>
</html>
`,
    });
  }
  files.push({
    name: 'OEBPS/title.xhtml',
    data: `${XHTML_HEAD(title, 'styles.css')}
<body>
<section class="title-page" epub:type="titlepage">
<p class="book">${x(meta.title)}</p>
<p class="volume">${x(meta.volumeTitle)}</p>
<p class="author">${x(meta.author)}</p>
${meta.annotation ? `<p class="annotation">${x(meta.annotation)}</p>\n` : ''}${meta.url ? `<p class="source">${x(meta.url)}</p>\n` : ''}</section>
</body>
</html>
`,
  });
  for (const item of items) {
    files.push({
      name: `OEBPS/${item.href}`,
      data: `${XHTML_HEAD(heading(item.chapter), '../styles.css')}
<body>
<section epub:type="chapter">
<h1>${x(heading(item.chapter))}</h1>
${xhtmlBlocks(item.chapter.blocks, figures).join('\n')}
</section>
</body>
</html>
`,
    });
  }
  for (const image of [...(cover ? [cover] : []), ...images]) files.push({ name: `OEBPS/images/${image.file}`, data: image.bytes });
  return files;
}
