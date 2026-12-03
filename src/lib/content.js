/**
 * Чистые функции сборщика контента (покрыты тестами в tests/content.test.mjs).
 */
import { parseBlocks, typography } from './markdown.js';

/* ---------- Опасность существ ---------- */

/** «от ⚔ до ⚔⚔⚔⚔» → { raw, level: 4, min: 1 }; «Катастрофа» → уровень 10; словесные оценки → null. */
export function parseDanger(raw) {
  if (raw === undefined || raw === null) return null;
  const text = String(raw).trim();
  if (!text) return null;
  if (/катастроф/i.test(text)) return { raw: text, level: 10, min: 10 };
  const runs = text.match(/⚔+/g);
  if (!runs) return { raw: text, level: null, min: null };
  const lengths = runs.map((run) => [...run].length);
  const startsAtZero = /(^|\s)0(\s|$)/.test(text);
  return { raw: text, level: Math.max(...lengths), min: startsAtZero ? 0 : Math.min(...lengths) };
}

/* ---------- Главы ---------- */

/** "011-entsiklopediya-mira.md" → "11"; "012a-…" → "12a"; без числового префикса → null. */
export function chapterIdFromFile(fileName) {
  const match = /^(\d+)([a-z]?)(?:-[^.]*)?\.md$/.exec(fileName);
  if (!match) return null;
  return `${Number(match[1])}${match[2]}`;
}

export function countWords(text) {
  return (String(text).match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) ?? []).length;
}

/* ---------- Выдержки ---------- */

function stripInline(text, spoilers) {
  return String(text)
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\|\|(?:sp:[0-9a-z/]{1,16}\|)?([\s\S]*?)\|\|/gi, spoilers === 'keep' ? '$1' : '…')
    .replace(/\|\|/g, '')
    .replace(/\*\*/g, '')
    .replace(/\*/g, '');
}

/**
 * Простой текст для карточек и подсказок: без заголовков, иллюстраций и разметки.
 * Спойлеры ||…|| заменяются многоточием; spoilers: 'keep' оставляет их текст (для поиска).
 */
export function excerpt(body, maxLength = 220, { spoilers = 'hide' } = {}) {
  const parts = [];
  for (const block of parseBlocks(body, { mode: 'article' })) {
    if (block.type === 'paragraph') parts.push(block.text);
    else if (block.type === 'quote') parts.push(...block.lines);
    else if (block.type === 'list') parts.push(...block.items);
  }
  const plain = parts.map((part) => typography(stripInline(part, spoilers))).join(' ').replace(/\s+/g, ' ').trim();
  if (plain.length <= maxLength) return plain;
  const cut = plain.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:—–-]+$/, '')}…`;
}

/* ---------- Персонажи ---------- */

/** Проверяет связи и добавляет каждому персонажу relatedBy — кто ссылается на него без взаимной ссылки. */
export function linkCharacters(list) {
  const errors = [];
  const byId = new Map();
  for (const character of list) {
    if (byId.has(character.id)) errors.push(`Повторяющийся id персонажа: «${character.id}»`);
    else byId.set(character.id, character);
  }

  const relatedBy = new Map([...byId.keys()].map((id) => [id, []]));
  for (const character of byId.values()) {
    for (const relation of character.relations ?? []) {
      const target = byId.get(relation.id);
      if (!target) {
        errors.push(`Персонаж «${character.name}» (${character.id}): связь с неизвестным персонажем «${relation.id}»`);
        continue;
      }
      const mutual = (target.relations ?? []).some((back) => back.id === character.id);
      if (!mutual) {
        relatedBy.get(target.id).push({
          id: character.id,
          relation: relation.relation,
          ...(relation.unlockChapter !== undefined ? { unlockChapter: relation.unlockChapter } : {}),
        });
      }
    }
  }

  const characters = [...byId.values()].map((character) => ({ ...character, relatedBy: relatedBy.get(character.id) }));
  return { characters, errors };
}

/* ---------- Ссылки на главы ---------- */

/** ["1/11"] → [{ volume: 1, chapter: "11", label, title }] по оглавлению книги. */
export function resolveSources(refs, book) {
  const sources = [];
  const errors = [];
  for (const ref of refs ?? []) {
    const match = /^(\d+)\/(\d+[a-z]?)$/.exec(String(ref).trim());
    if (!match) {
      errors.push(`неверная ссылка на главу «${ref}» (нужно «том/глава», например «1/11»)`);
      continue;
    }
    const volume = book.volumes.find((v) => v.number === Number(match[1]));
    const chapter = volume?.chapters.find((c) => c.id === match[2]);
    if (!chapter) {
      errors.push(`неизвестная глава «${ref}»`);
      continue;
    }
    sources.push({ volume: volume.number, chapter: chapter.id, label: chapter.label, title: chapter.title });
  }
  return { sources, errors };
}

/* ---------- Обратные ссылки Кодекса ---------- */

/** «cat/id» → статьи, которые ссылаются на неё через [[…]] (без самоссылок и повторов). */
export function computeBacklinks(articles, bodies, resolve) {
  const byHref = new Map(articles.map((a) => [`#/codex/${a.category}/${a.id}`, a]));
  const backlinks = new Map(articles.map((a) => [`${a.category}/${a.id}`, []]));
  for (const source of articles) {
    const body = bodies.get(`${source.category}/${source.id}`) ?? '';
    const seen = new Set();
    for (const match of body.matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)) {
      const target = byHref.get(resolve(match[1].trim()));
      if (!target || target === source) continue;
      const key = `${target.category}/${target.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      backlinks.get(key).push({ category: source.category, id: source.id, title: source.title });
    }
  }
  for (const list of backlinks.values()) list.sort((a, b) => a.title.localeCompare(b.title, 'ru'));
  return backlinks;
}
