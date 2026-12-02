/**
 * Значок опасности существа: «⚔» рисуются SVG-мечами (эмодзи на телефонах бывают цветными).
 */
import { escapeHtml } from '../lib/markdown.js';
import { dangerTokens } from '../lib/codex.js';

const SWORD = '<svg class="sword" viewBox="0 0 10 20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M5 1.5v11.5"/><path d="M5 1.5 6.2 4v9H3.8V4z" fill="currentColor" stroke-width="0.6"/><path d="M2 13.2h6"/><path d="M5 13.5v4.5"/></svg>';

export function dangerHtml(danger, { label = true } = {}) {
  if (!danger?.raw) return '';
  const catastrophe = danger.level === 10;
  const parts = dangerTokens(danger.raw)
    .map((token) => (token.swords ? `<span class="swords">${SWORD.repeat(token.swords)}</span>` : escapeHtml(token.text)))
    .join('');
  const prefix = label ? '<span class="danger-label">Опасность:</span> ' : '';
  return `<span class="danger${catastrophe ? ' is-catastrophe' : ''}" role="img" aria-label="Опасность: ${escapeHtml(danger.raw.replace(/⚔+/g, (m) => `${m.length} ${m.length === 1 ? 'меч' : m.length < 5 ? 'меча' : 'мечей'}`))}">${prefix}${parts}</span>`;
}
