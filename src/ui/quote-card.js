/**
 * Карточка-цитата: картинка в стиле фолианта (Canvas, прямо в браузере) — для сторис и Telegram
 * (1080×1350) и для постов (1200×630). Скачать PNG или поделиться через меню телефона.
 */
import { loadStyle } from '../core/dom.js';
import { escapeHtml } from '../lib/markdown.js';
import { CARD_FORMATS, layoutQuote } from '../lib/quotecard.js';
import { store } from '../core/store.js';
import { icons } from './icons.js';
import { toast } from './toast.js';

const THEMES = {
  obsidian: {
    label: 'Обсидиан',
    bg: ['#1c2431', '#0a0d13'],
    frame: 'rgba(194, 163, 107, 0.8)',
    frameSoft: 'rgba(194, 163, 107, 0.28)',
    text: '#efe6d2',
    accent: '#c9ab72',
    muted: '#8e98a6',
    mark: 'rgba(194, 163, 107, 0.2)',
    grain: 'rgba(255, 255, 255, 0.025)',
    shadow: 'rgba(0, 0, 0, 0.55)',
  },
  parchment: {
    label: 'Пергамент',
    bg: ['#f4e9cf', '#d6bf8f'],
    frame: 'rgba(122, 90, 46, 0.85)',
    frameSoft: 'rgba(122, 90, 46, 0.32)',
    text: '#2b2016',
    accent: '#7a5a2e',
    muted: '#6b5841',
    mark: 'rgba(122, 90, 46, 0.16)',
    grain: 'rgba(90, 60, 20, 0.05)',
    shadow: 'rgba(0, 0, 0, 0)',
  },
};

/** Раскладка элементов для каждого формата (в пикселях готовой картинки). */
const LAYOUT = {
  story: { emblem: [170, 96], mark: [150, 395, 230], box: [150, 300, 780, 640], sizes: [64, 30], divider: 1030, chapter: [1098, 32], footer: [1196, 26], url: [1244, 22] },
  post: { emblem: [70, 54], mark: [120, 175, 150], box: [130, 122, 940, 286], sizes: [48, 22], divider: 446, chapter: [492, 24], footer: [552, 20], url: [584, 17] },
};

const SERIF = 'Georgia, "Times New Roman", serif';
const quoteFont = (size) => `italic 400 ${size}px "EB Garamond", ${SERIF}`;
const displayFont = (size) => `400 ${size}px Forum, ${SERIF}`;

/** Шрифты сайта нужны и в «Лайте» (там они не грузятся заранее) — догружаем только для карточки. */
async function ensureFonts() {
  if (!document.fonts?.load) return;
  const loads = [quoteFont(48), displayFont(48), `400 48px "EB Garamond"`].map((font) => document.fonts.load(font, 'Хроники Фрейдра'));
  await Promise.race([Promise.allSettled(loads), new Promise((resolve) => setTimeout(resolve, 3000))]);
}

function seeded(seed) {
  let value = seed >>> 0 || 1;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function drawEmblem(ctx, cx, cy, size, color) {
  const s = size / 64;
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(s, s);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 1;
  ctx.setLineDash([1.2, 3.2]);
  ctx.beginPath();
  ctx.arc(32, 32, 29.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(32, 32, 24, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1.6;
  ctx.stroke(new Path2D('M32 11v42M11 32h42M17.2 17.2l29.6 29.6M46.8 17.2 17.2 46.8'));
  ctx.stroke(new Path2D('M27.5 15.5 32 11l4.5 4.5M27.5 48.5 32 53l4.5-4.5M15.5 27.5 11 32l4.5 4.5M48.5 27.5 53 32l-4.5 4.5'));
  ctx.lineWidth = 1.3;
  ctx.stroke(new Path2D('m19 23 4-4M45 41l-4 4M41 19l4 4M23 45l-4-4'));
  ctx.beginPath();
  ctx.arc(32, 32, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawFrame(ctx, w, h, theme) {
  const outer = Math.round(Math.min(w, h) * 0.036);
  ctx.strokeStyle = theme.frame;
  ctx.lineWidth = 2;
  ctx.strokeRect(outer, outer, w - outer * 2, h - outer * 2);
  const inner = outer + 12;
  ctx.strokeStyle = theme.frameSoft;
  ctx.lineWidth = 1;
  ctx.strokeRect(inner, inner, w - inner * 2, h - inner * 2);
  ctx.fillStyle = theme.accent;
  for (const [x, y] of [[outer, outer], [w - outer, outer], [outer, h - outer], [w - outer, h - outer]]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-6, -6, 12, 12);
    ctx.restore();
  }
}

function drawDivider(ctx, cx, y, theme) {
  ctx.save();
  ctx.strokeStyle = theme.frame;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - 170, y);
  ctx.lineTo(cx - 26, y);
  ctx.moveTo(cx + 26, y);
  ctx.lineTo(cx + 170, y);
  ctx.stroke();
  // Руна одал — как в разделителях на сайте
  ctx.translate(cx - 14, y - 14);
  ctx.scale(28 / 24, 28 / 24);
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = theme.accent;
  ctx.stroke(new Path2D('M12 3l5 6.2L7.2 21M12 3 7 9.2 16.8 21'));
  ctx.restore();
}

function spaced(ctx, text, x, y, spacing) {
  if ('letterSpacing' in ctx) {
    ctx.letterSpacing = `${spacing}px`;
    ctx.fillText(text, x, y);
    ctx.letterSpacing = '0px';
  } else {
    ctx.fillText(text, x, y);
  }
}

/**
 * Рисует карточку на canvas.
 * @returns {{ truncated: boolean }}
 */
export function drawQuoteCard(canvas, { quote, heading, author, siteTitle, siteUrl, format = 'story', theme = 'obsidian' }) {
  const { width: w, height: h } = CARD_FORMATS[format];
  const L = LAYOUT[format];
  const t = THEMES[theme] ?? THEMES.obsidian;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const background = ctx.createRadialGradient(w / 2, h * 0.4, 0, w / 2, h / 2, Math.hypot(w, h) / 1.5);
  background.addColorStop(0, t.bg[0]);
  background.addColorStop(1, t.bg[1]);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, w, h);
  // Лёгкое «зерно» бумаги; посев от текста — предпросмотр и скачанный файл совпадают
  const random = seeded([...quote].reduce((sum, ch) => Math.imul(sum, 31) + ch.charCodeAt(0), 7));
  ctx.fillStyle = t.grain;
  for (let i = 0; i < 900; i += 1) ctx.fillRect(random() * w, random() * h, 1.6, 1.6);

  drawFrame(ctx, w, h, t);
  drawEmblem(ctx, w / 2, L.emblem[0], L.emblem[1], t.accent);

  ctx.fillStyle = t.mark;
  ctx.font = displayFont(L.mark[2]);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('«', L.mark[0] - L.mark[2] * 0.12, L.mark[1]);

  const [bx, by, bw, bh] = L.box;
  const lineHeight = 1.38;
  const measure = (text, size) => {
    ctx.font = quoteFont(size);
    return ctx.measureText(text).width;
  };
  const layout = layoutQuote(quote, { measure, maxWidth: bw, maxHeight: bh, maxSize: L.sizes[0], minSize: L.sizes[1], lineHeight });
  ctx.font = quoteFont(layout.size);
  ctx.fillStyle = t.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = t.shadow;
  ctx.shadowBlur = 8;
  const step = layout.size * lineHeight;
  const top = by + (bh - layout.lines.length * step) / 2 + step / 2;
  layout.lines.forEach((line, i) => ctx.fillText(line, bx + bw / 2, top + i * step));
  ctx.shadowBlur = 0;

  drawDivider(ctx, w / 2, L.divider, t);
  ctx.fillStyle = t.accent;
  ctx.font = displayFont(L.chapter[1]);
  ctx.textBaseline = 'alphabetic';
  spaced(ctx, heading.toUpperCase(), w / 2, L.chapter[0], 3);
  ctx.font = displayFont(L.footer[1]);
  ctx.fillStyle = t.accent;
  spaced(ctx, `${siteTitle} · ${author}`.toUpperCase(), w / 2, L.footer[0], 4);
  ctx.font = `400 ${L.url[1]}px "EB Garamond", ${SERIF}`;
  ctx.fillStyle = t.muted;
  ctx.fillText(siteUrl.replace(/^https?:\/\//, '').replace(/\/$/, ''), w / 2, L.url[0]);
  return { truncated: layout.truncated };
}

/* ---------------- Окно карточки ---------------- */

let dialog = null;
let current = null; // { quote, heading, shareUrl, fileBase }
const options = { format: 'story', theme: null };

function siteInfo() {
  return { author: 'Gustav', siteTitle: 'Хроники Фрейдра', siteUrl: 'https://gustav-08.github.io/Novell/', ...(current?.site ?? {}) };
}

function render() {
  const canvas = dialog.querySelector('canvas');
  const { truncated } = drawQuoteCard(canvas, { ...siteInfo(), quote: current.quote, heading: current.heading, format: options.format, theme: options.theme });
  canvas.setAttribute('aria-label', `Карточка-цитата: «${current.quote}» — ${current.heading}`);
  dialog.querySelector('[data-truncated]').hidden = !truncated;
  for (const button of dialog.querySelectorAll('[data-format]')) button.setAttribute('aria-pressed', String(button.dataset.format === options.format));
  for (const button of dialog.querySelectorAll('[data-theme]')) button.setAttribute('aria-pressed', String(button.dataset.theme === options.theme));
  dialog.querySelector('.quote-preview').dataset.format = options.format;
}

const toBlob = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

function fileName() {
  return `freydr-${current.fileBase}-${options.format === 'story' ? '1080x1350' : '1200x630'}.png`;
}

async function download() {
  const blob = await toBlob(dialog.querySelector('canvas'));
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName();
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

async function share() {
  const blob = await toBlob(dialog.querySelector('canvas'));
  const file = new File([blob], fileName(), { type: 'image/png' });
  const text = `«${current.quote}» — ${current.heading}, «${siteInfo().siteTitle}»`;
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text, ...(current.shareUrl ? { url: current.shareUrl } : {}) });
      return;
    } catch (error) {
      if (error?.name === 'AbortError') return;
    }
  }
  await download();
  toast('Этот браузер не умеет делиться картинкой напрямую — карточка скачана, прикрепите её к сообщению.');
}

function ensureDialog() {
  if (dialog) return dialog;
  dialog = document.createElement('dialog');
  dialog.className = 'quote-dialog';
  dialog.setAttribute('aria-labelledby', 'quote-dialog-title');
  dialog.innerHTML = `
    <div class="quote-dialog-inner">
      <header class="quote-dialog-head">
        <h2 id="quote-dialog-title">Карточка-цитата</h2>
        <button class="icon-button" type="button" data-close aria-label="Закрыть">${icons.close}</button>
      </header>
      <div class="quote-preview"><canvas></canvas></div>
      <p class="quote-note" data-truncated hidden>Цитата длинная — на карточке она сокращена. Выделите фрагмент поменьше, чтобы уместить его целиком.</p>
      <div class="quote-options">
        <div class="quote-option-group" role="group" aria-label="Формат">
          ${Object.entries(CARD_FORMATS).map(([id, f]) => `<button type="button" class="chip" data-format="${id}" aria-pressed="false">${escapeHtml(f.label)}</button>`).join('')}
        </div>
        <div class="quote-option-group" role="group" aria-label="Оформление">
          ${Object.entries(THEMES).map(([id, th]) => `<button type="button" class="chip" data-theme="${id}" aria-pressed="false">${escapeHtml(th.label)}</button>`).join('')}
        </div>
      </div>
      <div class="quote-actions">
        <button class="btn btn-primary" type="button" data-download>${icons.download}Скачать PNG</button>
        <button class="btn" type="button" data-share-card>${icons.share}Поделиться</button>
      </div>
    </div>`;
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog || event.target.closest('[data-close]')) dialog.close();
    const format = event.target.closest('[data-format]')?.dataset.format;
    const theme = event.target.closest('[data-theme]')?.dataset.theme;
    if (format) options.format = format;
    if (theme) options.theme = theme;
    if (format || theme) render();
    if (event.target.closest('[data-download]')) download();
    if (event.target.closest('[data-share-card]')) share();
  });
  document.body.append(dialog);
  return dialog;
}

/**
 * @param {{ quote: string, heading: string, shareUrl?: string, fileBase?: string, site?: object }} data
 */
export async function openQuoteCard(data) {
  await Promise.all([loadStyle('src/styles/quote-card.css'), ensureFonts()]);
  ensureDialog();
  current = { fileBase: 'quote', ...data };
  // Пергамент — если читатель читает на светлой странице
  const readerTheme = store().get('reader')?.theme;
  options.theme ??= readerTheme === 'parchment' || readerTheme === 'sepia' ? 'parchment' : 'obsidian';
  render();
  if (!dialog.open) dialog.showModal();
}
