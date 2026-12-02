#!/usr/bin/env node
/**
 * Фирменные картинки сайта:
 *   assets/icons/*.png — иконки приложения (экран «Домой», вкладка браузера, маскируемая иконка Android);
 *   assets/og/site.jpg — обложка 1200×630 для превью ссылок на главную в соцсетях и мессенджерах.
 *
 *   node tools/brand.mjs
 *
 * Иконки рисует sharp из эмблемы. Обложку набирает фирменными шрифтами браузер Chromium
 * через Playwright (если его нет — обложка пропускается). Результат хранится в репозитории:
 * перезапускать нужно только при смене обложки тома или названия.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const OBSIDIAN = '#0c1017';
const GOLD = '#c2a36b';

let sharp;
try {
  ({ default: sharp } = await import('sharp'));
} catch {
  console.error('Не найден пакет sharp. Выполните один раз «npm install».');
  process.exit(1);
}

const EMBLEM = `<g fill="none" stroke="${GOLD}" stroke-linecap="round" stroke-linejoin="round"><circle cx="32" cy="32" r="23" stroke-width="2.4"/><path stroke-width="2.8" d="M32 13v38M13 32h38M18.6 18.6l26.8 26.8M45.4 18.6 18.6 45.4"/><path stroke-width="2.6" d="M27.5 17.5 32 13l4.5 4.5M27.5 46.5 32 51l4.5-4.5M17.5 27.5 13 32l4.5 4.5M46.5 27.5 51 32l-4.5 4.5"/></g><circle cx="32" cy="32" r="4.5" fill="${GOLD}"/>`;

/** Эмблема на тёмном фоне. scale < 1 оставляет поля (маскируемой иконке нужна «безопасная зона»). */
function iconSvg({ rounded, scale = 1 }) {
  const emblem = scale === 1 ? EMBLEM : `<g transform="translate(32 32) scale(${scale}) translate(-32 -32)">${EMBLEM}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64"${rounded ? ' rx="12"' : ''} fill="${OBSIDIAN}"/>${emblem}</svg>`;
}

const ICONS = [
  { file: 'icon-192.png', size: 192, svg: iconSvg({ rounded: true }) },
  { file: 'icon-512.png', size: 512, svg: iconSvg({ rounded: true }) },
  { file: 'icon-maskable-512.png', size: 512, svg: iconSvg({ rounded: false, scale: 0.72 }) },
  { file: 'apple-touch-icon.png', size: 180, svg: iconSvg({ rounded: false, scale: 0.86 }) },
];

const iconDir = path.join(ROOT, 'assets/icons');
fs.mkdirSync(iconDir, { recursive: true });
for (const icon of ICONS) {
  await sharp(Buffer.from(icon.svg), { density: 72 * (icon.size / 64) * 1.5 })
    .resize(icon.size, icon.size)
    .png({ compressionLevel: 9, palette: true })
    .toFile(path.join(iconDir, icon.file));
  console.log(`  ✓ assets/icons/${icon.file}`);
}

/* ---------------- Обложка для соцсетей ---------------- */

const dataUrl = (rel, type) => `data:${type};base64,${fs.readFileSync(path.join(ROOT, rel)).toString('base64')}`;

function cardHtml(site) {
  const font = (family, file, style = 'normal', weight = 400) => `@font-face{font-family:'${family}';font-style:${style};font-weight:${weight};src:url(${dataUrl(`assets/fonts/${file}.woff2`, 'font/woff2')}) format('woff2')}`;
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><style>
${font('Forum', 'forum-cyrillic-400-normal')}
${font('Forum', 'forum-latin-400-normal')}
${font('Cinzel', 'cinzel-latin-600-normal', 'normal', 600)}
${font('EB Garamond', 'eb-garamond-cyrillic-400-italic', 'italic')}
${font('EB Garamond', 'eb-garamond-latin-400-italic', 'italic')}
*{box-sizing:border-box;margin:0}
html,body{width:1200px;height:630px;overflow:hidden;background:${OBSIDIAN}}
.art{position:absolute;inset:0;background:url(${dataUrl('assets/img/covers/yggdrasil-sunset-1536.webp', 'image/webp')}) 72% 38%/auto 118% no-repeat}
.shade{position:absolute;inset:0;background:
  linear-gradient(90deg,rgb(8 11 16/.97) 0%,rgb(8 11 16/.9) 34%,rgb(8 11 16/.45) 58%,rgb(8 11 16/0) 78%),
  linear-gradient(0deg,rgb(8 11 16/.7) 0%,rgb(8 11 16/0) 38%)}
.frame{position:absolute;inset:20px;border:1px solid rgb(194 163 107/.38)}
.frame::after{content:'';position:absolute;inset:6px;border:1px solid rgb(194 163 107/.14)}
.text{position:absolute;left:84px;top:0;bottom:56px;width:700px;display:flex;flex-direction:column;justify-content:center}
.emblem{width:76px;height:76px;margin-bottom:30px}
h1{font:400 92px/1 'Forum',serif;color:#ecdcb8;letter-spacing:.01em;text-shadow:0 2px 18px rgb(0 0 0/.6)}
.latin{margin-top:18px;font:600 19px/1 'Cinzel',serif;letter-spacing:.34em;color:${GOLD}}
.rule{margin:34px 0 28px;width:132px;height:1px;background:linear-gradient(90deg,${GOLD},rgb(194 163 107/0))}
.tag{font:italic 400 30px/1.35 'EB Garamond',serif;color:#d9dde4;white-space:nowrap}
.foot{position:absolute;left:84px;bottom:52px;font:600 15px/1 'Cinzel',serif;letter-spacing:.3em;color:rgb(194 163 107/.8)}
</style></head><body>
<div class="art"></div><div class="shade"></div><div class="frame"></div>
<div class="text">
  <svg class="emblem" viewBox="0 0 64 64">${EMBLEM}</svg>
  <h1>${site.title}</h1>
  <p class="latin">${(site.titleLatin ?? '').toUpperCase()}</p>
  <div class="rule"></div>
  <p class="tag">Тёмное фэнтези о последнем варваре Севера</p>
</div>
<p class="foot">GUSTAV-08.GITHUB.IO/NOVELL</p>
</body></html>`;
}

let chromium = null;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.warn('  ⚠ Playwright не найден — обложка для соцсетей (assets/og/site.jpg) не пересобрана.');
}
if (chromium) {
  const site = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/site.json'), 'utf8'));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
    await page.setContent(cardHtml(site), { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const png = await page.screenshot({ type: 'png' });
    const out = path.join(ROOT, site.socialImage ?? 'assets/og/site.jpg');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await sharp(png).jpeg({ quality: 86, mozjpeg: true }).toFile(out);
    console.log(`  ✓ ${path.relative(ROOT, out)} (1200×630)`);
  } finally {
    await browser.close();
  }
}
