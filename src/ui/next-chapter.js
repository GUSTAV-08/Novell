/**
 * «Следующая глава — пятница, 11 декабря, 18:00 (через 2 дня)» — на главной, в оглавлении и в конце
 * последней главы. Время — по часам читателя. book.next приходит из сборки без названия главы (не спойлерить).
 */
import { html, raw } from '../core/dom.js';
import { describeNext } from '../lib/news.js';
import { icons } from './icons.js';

/**
 * @param {object|null} book — data/book.json
 * @param {{ now?: number, compact?: boolean, volume?: number, timeZone?: string }} [options]
 *   volume — показывать только для этого тома (шапка тома в оглавлении); compact — строка помельче
 */
export function nextChapterNote(book, { now = Date.now(), compact = false, volume, timeZone } = {}) {
  const next = book?.next;
  if (!next || (volume !== undefined && next.volume !== volume)) return '';
  const info = describeNext(next, now, { timeZone });
  if (!info) return '';
  const className = `next-chapter${compact ? ' is-compact' : ''}${info.due ? ' is-due' : ''}`;
  if (info.due) return html`<p class="${className}">${raw(icons.clock)}<span>${next.label} выходит прямо сейчас — обновите страницу через несколько минут.</span></p>`;
  return html`<p class="${className}">${raw(icons.clock)}<span>Следующая глава — <time datetime="${next.at}">${info.when}</time> (${info.relative})</span></p>`;
}
