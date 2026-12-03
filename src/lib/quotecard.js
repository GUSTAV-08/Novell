/**
 * Раскладка текста карточки-цитаты (tests/bookmarks.test.mjs). Шрифт измеряет вызывающий код
 * (в браузере — canvas.measureText), поэтому логика проверяется и в Node.
 */
export const CARD_FORMATS = {
  story: { width: 1080, height: 1350, label: 'Для сторис и Telegram (1080×1350)' },
  post: { width: 1200, height: 630, label: 'Для поста (1200×630)' },
};

/**
 * Перенос по словам в пределах maxWidth; слово длиннее строки режется по буквам.
 * @param {(text: string) => number} measure — ширина строки при текущем шрифте
 */
export function wrapText(text, maxWidth, measure) {
  const lines = [];
  let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (measure(candidate) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = word;
    while (measure(line) > maxWidth && line.length > 1) {
      let cut = line.length - 1;
      while (cut > 1 && measure(line.slice(0, cut)) > maxWidth) cut -= 1;
      lines.push(line.slice(0, cut));
      line = line.slice(cut);
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Самый крупный кегль, при котором цитата целиком помещается в рамку; если не помещается и на
 * минимальном — обрезаем по строкам и ставим многоточие.
 * @param {string} text
 * @param {{ measure: (text: string, size: number) => number, maxWidth: number, maxHeight: number,
 *   maxSize: number, minSize: number, lineHeight: number }} options
 * @returns {{ size: number, lines: string[], truncated: boolean }}
 */
export function layoutQuote(text, { measure, maxWidth, maxHeight, maxSize, minSize, lineHeight }) {
  for (let size = maxSize; size >= minSize; size -= 1) {
    const lines = wrapText(text, maxWidth, (t) => measure(t, size));
    if (lines.length * size * lineHeight <= maxHeight) return { size, lines, truncated: false };
  }
  const size = minSize;
  const fit = (t) => measure(t, size);
  const all = wrapText(text, maxWidth, fit);
  const lines = all.slice(0, Math.max(1, Math.floor(maxHeight / (size * lineHeight))));
  let last = lines.at(-1);
  while (last.includes(' ') && fit(`${last}…`) > maxWidth) last = last.slice(0, last.lastIndexOf(' '));
  lines[lines.length - 1] = `${last.replace(/[\s,;:—–-]+$/, '')}…`;
  return { size, lines, truncated: true };
}
