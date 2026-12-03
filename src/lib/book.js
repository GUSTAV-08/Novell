/**
 * Разбор заголовков глав: «Глава 12. След взрослого» → { number: 12, label, title }.
 * Терпим к «грязным» заголовкам из исходника: "# #  69 Эльвира", "ГЛава 48", "66. …".
 */
import { parseBlocks } from './markdown.js';
import { parseFrontMatter } from './frontmatter.js';

/**
 * Файл главы → блоки текста для читалки и книг EPUB/FB2. Шапка «---» с датой выхода и прочим
 * (её пишет админка) — служебная, читателю не показывается.
 */
export function chapterBlocks(source) {
  return parseBlocks(parseFrontMatter(source).body);
}

// \b в JS понимает только латиницу, поэтому границу слова задаём явно.
const END_OF_WORD = '(?=$|[\\s.:—–-])';
const SPECIAL = [
  { kind: 'prologue', re: new RegExp(`^пролог${END_OF_WORD}`, 'i'), label: 'Пролог', number: 0 },
  { kind: 'epilogue', re: new RegExp(`^эпилог${END_OF_WORD}`, 'i'), label: 'Эпилог', number: null },
  { kind: 'interlude', re: new RegExp(`^интерлюдия${END_OF_WORD}`, 'i'), label: 'Интерлюдия', number: null },
];

function cleanTitle(raw) {
  return raw
    .replace(/^[\s.:—–-]+/, '')
    .replace(/[\s*_]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** @param {string} raw */
export function parseChapterHeading(raw) {
  const text = String(raw).replace(/^﻿/, '').replace(/^(\s*#\s*)+/, '').trim();

  for (const special of SPECIAL) {
    const m = special.re.exec(text);
    if (m) {
      return { kind: special.kind, number: special.number, label: special.label, title: cleanTitle(text.slice(m[0].length)) };
    }
  }

  const chapter = /^(?:глава\s*)?(\d+)\s*\.?\s*(.*)$/i.exec(text);
  if (chapter) {
    const number = Number(chapter[1]);
    return { kind: 'chapter', number, label: `Глава ${number}`, title: cleanTitle(chapter[2]) };
  }

  return { kind: 'other', number: null, label: '', title: cleanTitle(text) };
}

/** @param {{ label?: string, title?: string }} heading */
export function formatChapterHeading({ label = '', title = '' }) {
  if (label && title) return `${label}. ${title}`;
  return label || title;
}
