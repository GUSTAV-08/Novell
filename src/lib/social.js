/**
 * Поисковики и Telegram: разбор того, что автор вставляет в админке (код или целый тег, @канал или ссылка).
 */

const CODE = /^[A-Za-z0-9_-]{8,100}$/;

/**
 * Код подтверждения Google Search Console или Яндекс Вебмастера: принимает сам код или весь тег
 * <meta name="google-site-verification" content="…">. Пусто — '' (подтверждение не нужно), мусор — null.
 */
export function parseVerification(input) {
  const text = String(input ?? '').trim();
  if (!text) return '';
  const fromTag = /content\s*=\s*["']([^"']*)["']/i.exec(text);
  const code = (fromTag ? fromTag[1] : text).trim();
  return CODE.test(code) ? code : null;
}

const CHANNEL = /^[A-Za-z][A-Za-z0-9_]{4,31}$/;
// Служебные адреса t.me/… — не каналы (приглашения в закрытые чаты, стикеры, прокси…)
const RESERVED = new Set(['joinchat', 'addstickers', 'addemoji', 'addtheme', 'addlist', 'setlanguage', 'share', 'proxy', 'socks', 'login', 'boost', 'invoice', 'contact']);

/**
 * Публичный канал Telegram: «@freydr_chronicles», «t.me/freydr_chronicles», «https://t.me/freydr_chronicles»
 * или просто имя → «freydr_chronicles». Пусто — '', закрытые ссылки-приглашения и мусор — null.
 */
export function parseTelegramChannel(input) {
  const text = String(input ?? '').trim();
  if (!text) return '';
  const name = text
    .replace(/^@/, '')
    .replace(/^(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.me\/(?:s\/)?/i, '')
    .replace(/[/?#].*$/, '');
  return CHANNEL.test(name) && !RESERVED.has(name.toLowerCase()) ? name : null;
}

/** Ссылка на канал для читателя. */
export const telegramUrl = (name) => `https://t.me/${name}`;
