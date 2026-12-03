/**
 * «Книжный» markdown для глав и статей — без зависимостей, общий для браузера и Node.
 *
 * Правила (их же видит автор в README):
 *   • каждая непустая строка — отдельный абзац (как в рукописи из Word);
 *   • # / ## / ### — заголовки;  ---, ***, * * * — разрыв сцены;
 *   • > строка — цитата/надпись (подряд идущие строки — одна цитата);
 *   • **жирный**, *курсив*, ||спойлер||, [[Ссылка на статью]] или [[Статья|текст]];
 *   • ![[id-из-галереи]] или ![[id|подпись]] — иллюстрация;  ![подпись](путь) — картинка;
 *   • в режиме статьи (mode: 'article') строки «- пункт» собираются в список.
 *     В главах дефис в начале строки — это реплика, поэтому списков там нет.
 */

const BREAK = /^(?:-{3,}|\*{3,}|_{3,}|(?:\*\s+){2,}\*)$/;
const HEADING = /^(#{1,3})\s+(.+)$/;
const FIGURE_REF = /^!\[\[([^\]|]+)(?:\|([^\]]*))?\]\]$/;
const FIGURE_SRC = /^!\[([^\]]*)\]\(([^)\s]+)\)$/;
const LIST_ITEM = /^[-*]\s+(.+)$/;

/**
 * @param {string} text
 * @param {{ mode?: 'novel' | 'article' }} [options]
 */
export function parseBlocks(text, { mode = 'novel' } = {}) {
  const blocks = [];
  const lines = String(text).replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const last = blocks.at(-1);

    if (line.startsWith('>')) {
      const content = line.replace(/^>\s?/, '').trim();
      if (last?.type === 'quote') {
        if (content) last.lines.push(content);
      } else {
        blocks.push({ type: 'quote', lines: content ? [content] : [] });
      }
      continue;
    }

    if (BREAK.test(line)) {
      blocks.push({ type: 'break' });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ type: 'heading', level: heading[1].length, text: heading[2].trim() });
      continue;
    }

    const figureRef = FIGURE_REF.exec(line);
    if (figureRef) {
      blocks.push({ type: 'figure', ref: figureRef[1].trim(), caption: (figureRef[2] ?? '').trim() });
      continue;
    }

    const figureSrc = FIGURE_SRC.exec(line);
    if (figureSrc) {
      blocks.push({ type: 'figure', src: figureSrc[2], alt: figureSrc[1].trim() });
      continue;
    }

    if (mode === 'article') {
      const item = LIST_ITEM.exec(line);
      if (item) {
        if (last?.type === 'list') last.items.push(item[1].trim());
        else blocks.push({ type: 'list', items: [item[1].trim()] });
        continue;
      }
    }

    blocks.push({ type: 'paragraph', text: line });
  }
  return blocks;
}

/* ------------------------------------------------------------------ */

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
}

const NBSP = ' ';
const OPENING_CONTEXT = /[\s([{«—–\-*_/]/;

/**
 * Книжная типографика: тире в репликах, «ёлочки» (внутри них — „лапки“), многоточие.
 * Исходный текст не меняется — только вывод. depth — сколько кавычек уже открыто снаружи.
 */
export function typography(text, { depth: outerDepth = 0 } = {}) {
  let out = String(text);
  out = out.replace(/\.\.\./g, '…');
  out = out.replace(/^[-–—]\s+/, `—${NBSP}`);
  out = out.replace(/\s+[-–—]\s+/g, `${NBSP}— `);
  let result = '';
  let depth = outerDepth;
  for (let i = 0; i < out.length; i += 1) {
    const ch = out[i];
    if (ch !== '"') {
      result += ch;
      continue;
    }
    const prev = i === 0 ? '' : out[i - 1];
    if (prev === '' || OPENING_CONTEXT.test(prev)) {
      result += depth === 0 ? '«' : '„';
      depth += 1;
    } else {
      depth = Math.max(0, depth - 1);
      result += depth === 0 ? '»' : '“';
    }
  }
  return result;
}

function applyEmphasis(html) {
  return html
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(?=[^\s*])([^*]*?[^\s*])\*/g, '<em>$1</em>')
    .replace(/\*(?=[^\s*])([^*])\*/g, '<em>$1</em>');
}

const SPOILER_OPEN = '<span class="spoiler" tabindex="0" role="button" aria-label="Спойлер — нажмите, чтобы показать">';

/**
 * @param {string} text
 * @param {{ typography?: boolean, quoteDepth?: number, resolveLink?: (target: string) => string | null, spoilers?: boolean }} [options]
 */
export function renderInline(text, options = {}) {
  const { resolveLink, spoilers = true, quoteDepth = 0 } = options;
  const useTypography = options.typography !== false;
  const smart = (value) => (useTypography ? typography(value, { depth: quoteDepth }) : value);
  const tokens = [];

  // 1. Ссылки [[...]] заменяем на временные метки, чтобы их не задела типографика и разметка.
  let source = String(text).replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target, label) => {
    const caption = (label ?? target).trim();
    const captionHtml = escapeHtml(smart(caption));
    const href = resolveLink ? resolveLink(target.trim()) : null;
    tokens.push(
      href
        ? `<a class="md-link" href="${escapeHtml(href)}">${captionHtml}</a>`
        : `<span class="md-link is-missing">${captionHtml}</span>`,
    );
    return `\u0000${tokens.length - 1}\u0000`;
  });

  source = smart(source);
  let html = applyEmphasis(escapeHtml(source));
  // ||sp:45|текст|| — скрыто до главы 45 (решает src/ui/spoiler-gates.js по прогрессу читателя);
  // ||текст|| — обычный спойлер, открывается нажатием.
  // spoilers: 'static' — для страниц, которые видят все (s/**) и поисковики: любой спойлер — плашка
  // без текста (закрытый — spoilerLabel(ref), обычный — «Спойлер»), чтобы он не попал в сниппет поиска.
  if (spoilers === 'static') {
    const label = options.spoilerLabel ?? (() => 'Скрыто');
    html = html.replace(/\|\|sp:([0-9a-z/]{1,16})\|(?=\S)([\s\S]*?\S)\|\|/gi, (_, ref) => `<span class="sp-locked">${escapeHtml(label(ref))}</span>`);
    html = html.replace(/\|\|(?=\S)([\s\S]*?\S)\|\|/g, '<span class="sp-locked">Спойлер</span>');
    return html.replace(/\u0000(\d+)\u0000/g, (_, index) => tokens[Number(index)]);
  }
  html = html.replace(/\|\|sp:([0-9a-z/]{1,16})\|(?=\S)([\s\S]*?\S)\|\|/gi, (_, ref, content) => (spoilers
    ? `<span class="spoiler-gate" data-unlock="${ref}"><span class="spoiler-gate-content">${content}</span></span>`
    : content));
  if (spoilers) html = html.replace(/\|\|(?=\S)([\s\S]*?\S)\|\|/g, `${SPOILER_OPEN}$1</span>`);
  return html.replace(/\u0000(\d+)\u0000/g, (_, index) => tokens[Number(index)]);
}

/**
 * @param {ReturnType<typeof parseBlocks>} blocks
 * @param {{
 *   typography?: boolean,
 *   resolveLink?: (target: string) => string | null,
 *   resolveFigure?: (ref: string, caption: string, index: number) => string | null,
 *   skipH1?: boolean,
 *   headingOffset?: number,
 * }} [options]
 */
export function renderBlocks(blocks, options = {}) {
  const { resolveFigure, skipH1 = false, headingOffset = 1 } = options;
  const inline = (text) => renderInline(text, options);
  const parts = [];
  let index = 0;

  for (const block of blocks) {
    if (skipH1 && block.type === 'heading' && block.level === 1) continue;
    const i = index;
    switch (block.type) {
      case 'heading': {
        const level = Math.min(6, Math.max(2, block.level + headingOffset));
        parts.push(`<h${level} data-i="${i}">${inline(block.text)}</h${level}>`);
        break;
      }
      case 'paragraph': {
        const strongLine = /^\*\*[^*]+\*\*$/.test(block.text);
        parts.push(strongLine
          ? `<p class="md-scene-title" data-i="${i}">${inline(block.text)}</p>`
          : `<p data-i="${i}">${inline(block.text)}</p>`);
        break;
      }
      case 'break':
        parts.push(`<hr class="md-break" data-i="${i}">`);
        break;
      case 'quote':
        parts.push(`<blockquote class="md-quote" data-i="${i}">${block.lines.map((line) => `<p>${inline(line)}</p>`).join('')}</blockquote>`);
        break;
      case 'list':
        parts.push(`<ul class="md-list" data-i="${i}">${block.items.map((item) => `<li>${inline(item)}</li>`).join('')}</ul>`);
        break;
      case 'figure': {
        if (block.ref) {
          const html = resolveFigure ? resolveFigure(block.ref, block.caption, i) : null;
          parts.push(html ?? `<!-- figure: ${escapeHtml(block.ref)} -->`);
        } else {
          const alt = escapeHtml(block.alt);
          parts.push(`<figure class="md-figure" data-i="${i}"><img src="${escapeHtml(block.src)}" alt="${alt}" loading="lazy" decoding="async">${alt ? `<figcaption>${alt}</figcaption>` : ''}</figure>`);
        }
        break;
      }
      default:
        break;
    }
    index += 1;
  }
  return parts.join('\n');
}
