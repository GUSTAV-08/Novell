/*
 * Общий хэш для сборщика (src/lib/indexer.js), статических страниц и админки.
 */

/**
 * Короткий детерминированный хэш текста (8 шестнадцатеричных знаков) для сброса кэша.
 * Без crypto, чтобы Node и браузер давали одинаковый результат.
 */
export function hashText(text) {
  const s = String(text);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return ((h1 ^ h2) >>> 0).toString(16).padStart(8, '0');
}
