/**
 * Маленький «сайт» в памяти для тестов сборщика и статических страниц (как в indexer.test.mjs).
 */
export const SITE = { title: 'Хроники Фрейдра', titleLatin: 'The Freydr Chronicles', author: 'Gustav', copyrightYear: 2026, annotation: 'Аннотация.', url: 'https://example.github.io/Novell/', socialImage: 'assets/og/cover.jpg' };

export function fixture(overrides = {}) {
  return new Map(Object.entries({
    'content/site.json': JSON.stringify(SITE),
    'content/book/vol-1/volume.json': JSON.stringify({ number: 1, title: 'Том I', status: 'ongoing' }),
    'content/book/vol-1/000-prolog.md': '# Пролог. Начало\n\nПервый абзац пролога.\n',
    'content/book/vol-1/001-glava.md': '# Глава 1. Кадр\n\nТекст главы с "кавычками" и <тегом>.\n![[art]]\n',
    'content/characters/hero.json': JSON.stringify({ id: 'hero', name: 'Герой', teaser: 'Главный герой.', portrait: 'characters/hero', relations: [{ id: 'friend', relation: 'Друг' }] }),
    'content/characters/friend.json': JSON.stringify({ id: 'friend', name: 'Друг' }),
    'content/codex/categories.json': JSON.stringify({ categories: [{ id: 'myths', title: 'Мифы' }] }),
    'content/codex/myths/dragon.md': '---\ntitle: Дракон\nsources: ["1/1"]\n---\nОписание [[Герой]].\n',
    'content/gallery/gallery.json': JSON.stringify({ items: [{ id: 'art', title: 'Арт', label: 'Сцена', kind: 'scene', image: 'scenes/art', volume: 1, chapter: 1 }] }),
    'content/map/map.json': JSON.stringify({ title: 'Карта', layers: [{ id: 'base', name: 'Основная', image: 'map/base' }] }),
    ...overrides,
  }));
}

export const IMAGES = { images: { 'characters/hero': { w: 600, h: 800, widths: [400, 600], og: true }, 'scenes/art': { w: 1600, h: 900, widths: [400, 800, 1400] }, 'map/base': { w: 1000, h: 500, widths: [640, 1000] } } };
