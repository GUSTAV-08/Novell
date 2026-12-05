import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, createZip } from '../src/lib/zip.js';
import { buildFb2, buildEpub, inlineXml } from '../src/lib/ebook.js';
import { parseBlocks } from '../src/lib/markdown.js';

const text = (bytes) => new TextDecoder().decode(bytes);

test('CRC-32 совпадает с эталонным', () => {
  assert.equal(crc32(new TextEncoder().encode('hello')), 0x3610a686);
  assert.equal(crc32(new Uint8Array()), 0);
});

/** Мини-читатель ZIP: проверяем структуру так же, как её читают программы. */
function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50, 'конец центрального каталога');
  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  const files = [];
  for (let i = 0; i < count; i += 1) {
    assert.equal(view.getUint32(offset, true), 0x02014b50);
    const method = view.getUint16(offset + 10, true);
    const crc = view.getUint32(offset + 16, true);
    const size = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extra = view.getUint16(offset + 30, true);
    const comment = view.getUint16(offset + 32, true);
    const local = view.getUint32(offset + 42, true);
    const name = text(bytes.subarray(offset + 46, offset + 46 + nameLength));
    assert.equal(view.getUint32(local, true), 0x04034b50, `локальный заголовок ${name}`);
    const localName = view.getUint16(local + 26, true);
    const localExtra = view.getUint16(local + 28, true);
    const data = bytes.subarray(local + 30 + localName + localExtra, local + 30 + localName + localExtra + size);
    assert.equal(crc32(data), crc, `CRC ${name}`);
    files.push({ name, method, data, local });
    offset += 46 + nameLength + extra + comment;
  }
  return files;
}

test('ZIP: файлы без сжатия, русские имена, CRC и смещения верны', () => {
  const zip = createZip([{ name: 'mimetype', data: 'application/epub+zip' }, { name: 'папка/глава.txt', data: 'Снег' }], { date: new Date(Date.UTC(2026, 11, 3)) });
  const files = readZip(zip);
  assert.deepEqual(files.map((f) => f.name), ['mimetype', 'папка/глава.txt']);
  assert.equal(files[0].local, 0, 'mimetype — первым');
  assert.ok(files.every((f) => f.method === 0));
  assert.equal(text(files[1].data), 'Снег');
});

const META = { title: 'Хроники Фрейдра', volumeTitle: 'Том I', volumeNumber: 1, author: 'Gustav', annotation: 'Древние льды & тайны.', url: 'https://example.github.io/Novell/', date: new Date(Date.UTC(2026, 11, 3)) };
const CHAPTERS = [
  { id: '0', label: 'Пролог', title: 'Начало', blocks: parseBlocks('# Пролог. Начало\n\nПервый **абзац** с ||sp:5|тайной|| и [[Лютоволк|волком]].\n***\n> Надпись на камне\n![[art]]') },
  { id: '1', label: 'Глава 1', title: 'Кадр', blocks: parseBlocks('# Глава 1. Кадр\n\n- Реплика, - сказал он.\n## Подзаголовок\nТекст <без тегов>.') },
];
const FIGURES = { art: { file: 'img-art.jpg', caption: 'Рождение легенды' } };
const IMAGES = [{ file: 'img-art.jpg', bytes: new Uint8Array([255, 216, 255, 217]), mediaType: 'image/jpeg' }];
const COVER = { file: 'cover.jpg', bytes: new Uint8Array([255, 216, 255, 217]), mediaType: 'image/jpeg' };

test('встроенная разметка → XML: жирный, спойлеры и ссылки — простым текстом', () => {
  assert.equal(inlineXml('Первый **абзац** с ||sp:5|тайной|| и [[Лютоволк|волком]] & <тег>', 'fb2'), 'Первый <strong>абзац</strong> с тайной и волком &amp; &lt;тег&gt;');
  assert.equal(inlineXml('*мысль*', 'fb2'), '<emphasis>мысль</emphasis>');
  assert.equal(inlineXml('*мысль*', 'xhtml'), '<em>мысль</em>');
});

test('FB2: описание, главы-секции, обложка и картинки', () => {
  const xml = buildFb2({ meta: META, chapters: CHAPTERS, figures: FIGURES, images: IMAGES, cover: COVER });
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<FictionBook xmlns="http:\/\/www\.gribuser\.ru\/xml\/fictionbook\/2\.0" xmlns:l="http:\/\/www\.w3\.org\/1999\/xlink">/);
  assert.match(xml, /<book-title>Хроники Фрейдра\. Том I<\/book-title>/);
  assert.match(xml, /<annotation><p>Древние льды &amp; тайны\.<\/p><\/annotation>/);
  assert.match(xml, /<coverpage><image l:href="#cover\.jpg"\/><\/coverpage>/);
  assert.equal((xml.match(/<section>/g) ?? []).length, 2);
  assert.match(xml, /<title><p>Пролог<\/p><p>Начало<\/p><\/title>/);
  assert.match(xml, /<subtitle>\* \* \*<\/subtitle>/);
  assert.match(xml, /<cite><p>Надпись на камне<\/p><\/cite>/);
  assert.match(xml, /<image l:href="#img-art\.jpg"\/>/);
  assert.match(xml, /<subtitle>Подзаголовок<\/subtitle>/);
  assert.match(xml, /<p>—\sРеплика,\s—\sсказал он\.<\/p>/);
  assert.match(xml, /<binary id="img-art\.jpg" content-type="image\/jpeg">\/9j\/2Q==<\/binary>/);
  assert.doesNotMatch(xml, /\|\||\[\[/);
});

test('EPUB: mimetype первым, OPF, оглавление, главы XHTML', () => {
  const files = readZip(createZip(buildEpub({ meta: META, chapters: CHAPTERS, figures: FIGURES, images: IMAGES, cover: COVER })));
  const byName = Object.fromEntries(files.map((f) => [f.name, f]));
  assert.equal(files[0].name, 'mimetype');
  assert.equal(text(files[0].data), 'application/epub+zip');
  assert.match(text(byName['META-INF/container.xml'].data), /full-path="OEBPS\/content\.opf"/);
  const opf = text(byName['OEBPS/content.opf'].data);
  assert.match(opf, /<dc:title>Хроники Фрейдра\. Том I<\/dc:title>/);
  assert.match(opf, /<meta property="dcterms:modified">2026-12-03T00:00:00Z<\/meta>/);
  assert.match(opf, /properties="cover-image"/);
  assert.match(opf, /<itemref idref="ch-0"\/>\s*<itemref idref="ch-1"\/>/);
  const nav = text(byName['OEBPS/nav.xhtml'].data);
  assert.match(nav, /<a href="chapters\/ch-0\.xhtml">Пролог\. Начало<\/a>/);
  assert.ok(byName['OEBPS/toc.ncx']);
  const chapter = text(byName['OEBPS/chapters/ch-0.xhtml'].data);
  assert.match(chapter, /<h1>Пролог\. Начало<\/h1>/);
  assert.match(chapter, /<img src="\.\.\/images\/img-art\.jpg" alt="Рождение легенды"\/>/);
  assert.match(chapter, /<hr class="break"\/>/);
  assert.ok(byName['OEBPS/images/img-art.jpg']);
});

test('том собирается в Node из data/ и content/: EPUB с mimetype первым, FB2 с главами', async () => {
  const { buildVolumeFiles } = await import('../tools/ebook.mjs');
  const ROOT = new URL('..', import.meta.url).pathname;
  const { epub, fb2, name } = await buildVolumeFiles({ root: ROOT, volume: 1 });
  const files = readZip(epub);
  assert.equal(files[0].name, 'mimetype');
  assert.equal(text(files[0].data), 'application/epub+zip');
  assert.ok(files.some((f) => f.name.endsWith('cover.jpg')), 'обложка тома');
  assert.ok(files.some((f) => /img-.*\.jpg$/.test(f.name)), 'иллюстрации из глав');
  assert.ok(fb2.startsWith('<?xml'));
  assert.ok(fb2.includes('<FictionBook'));
  // обязательные элементы FictionBook 2.0: без них часть читалок не открывает файл
  const description = fb2.slice(fb2.indexOf('<description>'), fb2.indexOf('</description>'));
  for (const tag of ['<title-info>', '<genre>', '<author>', '<book-title>', '<lang>', '<document-info>', '<date', '<id>', '<version>']) {
    assert.ok(description.includes(tag), `FB2: ${tag}`);
  }
  const book = JSON.parse(await (await import('node:fs')).promises.readFile(`${ROOT}data/book.json`, 'utf8'));
  const chapters = book.volumes.find((v) => v.number === 1).chapters.length;
  assert.ok((fb2.match(/<section>/g) ?? []).length >= chapters, 'все главы тома');
  assert.equal(name, 'khroniki-freydra-tom-1', 'имя как при скачивании с сайта');
});

test('проверка XML на корректность сама ловит типичные поломки', async () => {
  const { xmlProblems } = await import('./helpers/xml.mjs');
  assert.deepEqual(xmlProblems('<?xml version="1.0"?>\n<a x="1"><b/>Текст &amp; &#171;<!-- c --></a>'), []);
  assert.ok(xmlProblems('<a><b></a></b>').length, 'перепутанный порядок');
  assert.ok(xmlProblems('<a>Том & глава</a>').length, 'голый &');
  assert.ok(xmlProblems('<a>1 < 2</a>').length, 'голый <');
  assert.ok(xmlProblems('<a title="Огонь & лёд"/>').length, '& в атрибуте');
  assert.ok(xmlProblems('<a>').length, 'не закрыт');
  assert.ok(xmlProblems('<a/><b/>').length, 'два корня');
});

test('книги тома — корректный XML: каждый документ EPUB и весь FB2', async () => {
  const { xmlProblems } = await import('./helpers/xml.mjs');
  const { buildVolumeFiles } = await import('../tools/ebook.mjs');
  const { epub, fb2 } = await buildVolumeFiles({ root: new URL('..', import.meta.url).pathname, volume: 1 });
  const documents = readZip(epub).filter((f) => /\.(xhtml|opf|ncx|xml)$/.test(f.name));
  assert.ok(documents.length > 10);
  for (const doc of documents) assert.deepEqual(xmlProblems(text(doc.data)), [], doc.name);
  assert.deepEqual(xmlProblems(fb2), [], 'FB2');
});

test('глава с шапкой (дата выхода из админки) попадает в EPUB и FB2 без шапки', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { buildVolumeFiles } = await import('../tools/ebook.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'freydr-ebook-'));
  const write = (rel, data) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), typeof data === 'string' ? data : JSON.stringify(data));
  };
  write('data/site.json', { title: 'Хроники Фрейдра', author: 'Автор', url: 'https://example.org/' });
  write('data/gallery.json', { items: [] });
  write('data/images.json', { images: {} });
  write('data/book.json', { volumes: [{ number: 2, title: 'Том II', chapters: [
    { id: 1, label: 'Глава 1', title: 'Новый лёд', file: 'content/book/vol-2/001-novyj-lyod.md' },
  ] }] });
  write('content/book/vol-2/001-novyj-lyod.md', '---\npublishedAt: "2026-12-02T18:00+05:00"\n---\n# Глава 1. Новый лёд\n\nЛёд треснул.\n');
  try {
    const { epub, fb2 } = await buildVolumeFiles({ root, volume: 2 });
    const chapter = readZip(epub).find((f) => /chapter.*\.xhtml$/.test(f.name));
    assert.ok(chapter, 'глава в EPUB');
    assert.match(text(chapter.data), /Лёд треснул/);
    assert.doesNotMatch(text(chapter.data), /publishedAt|2026-12-02/);
    assert.match(fb2, /Лёд треснул/);
    assert.doesNotMatch(fb2, /publishedAt|2026-12-02T18/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
