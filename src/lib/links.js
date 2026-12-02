/**
 * Разрешение ссылок [[…]] из текстов: по названию статьи, имени персонажа, псевдонимам
 * или точному пути «раздел/id» (когда названия совпадают). Общий для браузера и сборщика.
 */
import { normalizeText } from './search.js';

/**
 * @param {{
 *   characters?: { id: string, name: string, fullName?: string, aliases?: string[] }[],
 *   articles?: { id: string, category: string, title: string, aliases?: string[] }[],
 * }} sources
 * @returns {(target: string) => string | null}
 */
export function createLinkResolver({ characters = [], articles = [] }) {
  const byName = new Map();
  const byPath = new Map();
  const add = (name, href) => {
    const key = normalizeText(name);
    if (key && !byName.has(key)) byName.set(key, href);
  };

  for (const character of characters) {
    const href = `#/characters/${character.id}`;
    [character.name, character.fullName, ...(character.aliases ?? [])].forEach((name) => name && add(name, href));
  }
  for (const article of articles) {
    const href = `#/codex/${article.category}/${article.id}`;
    byPath.set(`${article.category}/${article.id}`, href);
    [article.title, ...(article.aliases ?? [])].forEach((name) => name && add(name, href));
  }

  return (target) => {
    const raw = String(target).trim();
    if (/^[a-z0-9-]+\/[a-z0-9-]+$/.test(raw)) return byPath.get(raw) ?? null;
    return byName.get(normalizeText(raw)) ?? null;
  };
}
