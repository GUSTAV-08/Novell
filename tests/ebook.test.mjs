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
