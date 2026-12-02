/**
 * Логика галереи (tests/viewport.test.mjs).
 */

export const KIND_LABELS = {
  cover: 'Обложки',
  scene: 'Сцены',
  character: 'Персонажи',
  concept: 'Концепт-арты',
  location: 'Локации',
  map: 'Карты',
};

/** Виды артов, которые есть в галерее, в постоянном порядке — для фильтра. */
export function galleryKinds(items) {
  return Object.entries(KIND_LABELS)
    .map(([id, label]) => ({ id, label, count: items.filter((item) => item.kind === id).length }))
    .filter((kind) => kind.count > 0);
}

export function filterGallery(items, kind) {
  return kind ? items.filter((item) => item.kind === kind) : items;
}

export const wrapIndex = (index, length) => ((index % length) + length) % length;
