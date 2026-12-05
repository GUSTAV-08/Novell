/**
 * «Подписаться на новые главы»: Telegram-канал книги (если задан в content/site.json → telegram) и RSS.
 * На главной и в оглавлении — компактные ссылки, в конце последней вышедшей главы — с призывом.
 */
import { html, raw } from '../core/dom.js';
import { parseTelegramChannel, telegramUrl } from '../lib/social.js';
import { icons } from './icons.js';

/**
 * @param {{ telegram?: string } | null} site — data/site.json
 * @param {{ compact?: boolean }} [options] — compact: только ссылки (для строки ссылок раздела)
 */
export function subscribeLinks(site, { compact = false } = {}) {
  const channel = typeof site?.telegram === 'string' ? parseTelegramChannel(site.telegram) : null;
  // Для экранного диктора компактная ссылка «Telegram» — «Telegram — новые главы»
  const suffix = compact ? html`<span class="visually-hidden"> — новые главы</span>` : '';
  const links = html`${channel ? html`<a class="text-link" href="${telegramUrl(channel)}" target="_blank" rel="noopener">${raw(icons.telegram)}Telegram${suffix}</a> ` : ''}<a class="text-link" href="feed.xml" type="application/rss+xml">${raw(icons.rss)}RSS${suffix}</a>`;
  return compact ? links : html`<p class="subscribe">Узнать о новой главе первым: ${links}</p>`;
}
