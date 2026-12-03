/**
 * Чистая логика каталога и анкет персонажей (покрыта тестами в tests/characters.test.mjs).
 */
import { normalizeText } from './search.js';

export const STAT_LABELS = {
  gender: 'Пол',
  race: 'Раса',
  age: 'Возраст',
  height: 'Рост',
  origin: 'Происхождение',
  house: 'Род',
  clan: 'Клан',
  state: 'Государство',
  faction: 'Фракция',
  rank: 'Положение',
  occupation: 'Род занятий',
  element: 'Стихия',
  status: 'Статус',
};

export const APPEARANCE_LABELS = {
  hair: 'Волосы',
  eyes: 'Глаза',
  skin: 'Кожа',
  body: 'Телосложение',
  clothes: 'Одежда',
  features: 'Приметы',
};

export const COMBAT_LABELS = {
  style: 'Стиль боя',
  magic: 'Магия',
  abilities: 'Навыки и способности',
};

export const POWER_LABELS = {
  strength: 'Сила',
  speed: 'Скорость',
  intelligence: 'Интеллект',
  magic: 'Магия',
  leadership: 'Лидерство',
  charisma: 'Харизма',
};

export const TIER_LABELS = {
  main: 'Главные герои',
  major: 'Ключевые',
  secondary: 'Второстепенные',
  minor: 'Эпизодические',
};

/** Поля объекта в порядке словаря подписей; пустые и неизвестные пропускаются. */
export function labeledRows(object, labels) {
  if (!object) return [];
  return Object.entries(labels)
    .filter(([key]) => typeof object[key] === 'string' && object[key].trim() !== '')
    .map(([key, label]) => ({ key, label, value: object[key] }));
}

export function powerRows(power) {
  if (!power) return [];
  return Object.entries(POWER_LABELS)
    .filter(([key]) => Number.isFinite(power[key]))
    .map(([key, label]) => ({ key, label, value: Math.min(10, Math.max(0, Math.round(power[key]))) }));
}

/** «Человек (Душа попаданца)» → «Человек» — для фильтра по расе. */
export function raceGroup(race) {
  return String(race ?? '').replace(/\s*\(.*$/, '').trim();
}

export function filterCharacters(list, { tier = '', race = '', query = '' } = {}) {
  const q = normalizeText(query);
  return list.filter((c) => {
    if (tier && c.tier !== tier) return false;
    if (race && raceGroup(c.race) !== race) return false;
    if (q) {
      const haystack = normalizeText([c.name, c.fullName, ...(c.aliases ?? []), c.role].filter(Boolean).join(' '));
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

/** Карточки связей: сначала собственные, затем обратные (кто ссылается на персонажа). */
export function relationCards(character, index) {
  const byId = new Map(index.map((c) => [c.id, c]));
  const card = (link, reverse) => {
    const other = byId.get(link.id);
    if (!other) return null;
    return {
      id: other.id,
      name: other.name,
      portrait: other.portrait,
      role: other.role,
      relation: link.relation ?? '',
      reverse,
      ...(link.unlockChapter !== undefined ? { unlockChapter: link.unlockChapter } : {}),
    };
  };
  return [
    ...(character.relations ?? []).map((link) => card(link, false)),
    ...(character.relatedBy ?? []).map((link) => card(link, true)),
  ].filter(Boolean);
}
