/**
 * Мгновенный поиск без зависимостей: нормализация русского текста и ранжирование.
 * Общий для браузера и сборщика.
 */

/** Нижний регистр, ё→е, без апострофов и знаков: «Тал'Элендрис — эльфы» → "талэлендрис эльфы". */
export function normalizeText(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/['’ʼ`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function prepared(doc) {
  if (!doc._norm) {
    doc._norm = { title: normalizeText(doc.title), text: ` ${normalizeText(doc.text)} ` };
  }
  return doc._norm;
}

/**
 * Каждое слово запроса должно найтись: в названии — как подстрока («волк» → «Лютоволк»),
 * в тексте — как начало слова («сущ» → «существо»). Совпадения в названии весят больше.
 *
 * @template {{ title: string, text?: string }} T
 * @param {T[]} docs
 * @param {string} query
 * @param {{ limit?: number }} [options]
 * @returns {T[]}
 */
export function searchDocs(docs, query, { limit = 50 } = {}) {
  const normalizedQuery = normalizeText(query);
  if (!normalizedQuery) return [];
  const tokens = normalizedQuery.split(' ');
  const scored = [];

  for (const doc of docs) {
    const { title, text } = prepared(doc);
    let score = 0;
    let matchedAll = true;
    for (const token of tokens) {
      const inTitle = title.includes(token);
      const inText = text.includes(` ${token}`);
      if (!inTitle && !inText) {
        matchedAll = false;
        break;
      }
      score += (inTitle ? 10 : 0) + (inText ? 1 : 0);
    }
    if (!matchedAll) continue;
    if (title === normalizedQuery) score += 50;
    else if (title.startsWith(normalizedQuery)) score += 20;
    scored.push({ doc, score });
  }

  scored.sort((a, b) => b.score - a.score || a.doc.title.localeCompare(b.doc.title, 'ru'));
  return scored.slice(0, limit).map(({ doc }) => doc);
}
