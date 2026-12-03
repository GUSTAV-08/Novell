/**
 * Закладки и цитаты читателя (хранятся в браузере; tests/bookmarks.test.mjs).
 * Закладка — место в главе (абзац p) и, если читатель выделил текст, сама цитата.
 */
export const MAX_QUOTE = 1200;
export const MAX_BOOKMARKS = 500;

/** Выделенный текст → аккуратная цитата: одна строка, без лишних пробелов, не длиннее MAX_QUOTE. */
export function cleanQuote(text) {
  const plain = String(text ?? '').replace(/\s+/g, ' ').trim();
  return plain.length > MAX_QUOTE ? `${plain.slice(0, MAX_QUOTE).trimEnd()}…` : plain;
}

const sameSpot = (a, b) => a.volume === b.volume && a.chapter === b.chapter && a.p === b.p && a.text === b.text;

/**
 * @param {object[]} list — текущие закладки (новые сверху)
 * @param {{ volume: number, chapter: string, p: number, text?: string }} entry
 * @returns {object[]} новый список: закладка наверху, тот же фрагмент не дублируется
 */
export function addBookmark(list, entry, now = Date.now()) {
  const item = {
    id: `bm-${now.toString(36)}-${entry.p ?? 0}`,
    volume: Number(entry.volume),
    chapter: String(entry.chapter),
    p: Number(entry.p) || 0,
    text: cleanQuote(entry.text),
    at: now,
  };
  return [item, ...(list ?? []).filter((b) => !sameSpot(b, item))].slice(0, MAX_BOOKMARKS);
}

export const removeBookmark = (list, id) => (list ?? []).filter((b) => b.id !== id);

/** Закладки по главам в порядке книги, внутри главы — по абзацам. */
export function groupBookmarks(list, book) {
  const flat = (book?.volumes ?? []).flatMap((volume) => volume.chapters.map((chapter) => ({ volume, chapter })));
  const groups = new Map();
  for (const bookmark of list ?? []) {
    const key = `${bookmark.volume}/${bookmark.chapter}`;
    if (!groups.has(key)) {
      const index = flat.findIndex(({ volume, chapter }) => volume.number === bookmark.volume && chapter.id === bookmark.chapter);
      const found = flat[index];
      groups.set(key, {
        key,
        volume: bookmark.volume,
        chapter: bookmark.chapter,
        heading: found ? [found.chapter.label, found.chapter.title].filter(Boolean).join('. ') : `Глава ${bookmark.chapter}`,
        order: index === -1 ? Number.MAX_SAFE_INTEGER : index,
        items: [],
      });
    }
    groups.get(key).items.push(bookmark);
  }
  const result = [...groups.values()].sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
  for (const group of result) group.items.sort((a, b) => a.p - b.p || a.at - b.at);
  return result;
}

/** Все закладки простым текстом — для файла «Скачать списком». */
export function bookmarksText(groups, title = 'Хроники Фрейдра') {
  const parts = [`${title} — мои закладки`];
  for (const group of groups) {
    parts.push(`${group.heading}\n\n${group.items.map((b) => (b.text ? `«${b.text}»` : `— закладка у абзаца ${b.p + 1}`)).join('\n')}`);
  }
  return `${parts.join('\n\n\n')}\n`;
}
