/**
 * Мини-карточки Кодекса в тексте глав (tests/glossary.test.mjs): по адресу ссылки [[…]]
 * собирает то, что показать во всплывающей карточке, не уводя читателя из главы.
 */
export function glossaryCard(href, { characters = [], codex = { categories: [], articles: [] } }) {
  const character = /^#\/characters\/([a-z0-9-]+)$/.exec(href ?? '');
  if (character) {
    const c = characters.find((x) => x.id === character[1]);
    if (!c) return null;
    return {
      type: 'character',
      href,
      title: c.name,
      kicker: c.role || 'Персонаж',
      text: c.teaser ?? '',
      ...(c.portrait ? { image: c.portrait } : {}),
    };
  }
  const article = /^#\/codex\/([a-z0-9-]+)\/([a-z0-9-]+)$/.exec(href ?? '');
  if (article) {
    const a = codex.articles.find((x) => x.category === article[1] && x.id === article[2]);
    if (!a) return null;
    const category = codex.categories.find((x) => x.id === a.category)?.title ?? 'Кодекс';
    return {
      type: 'codex',
      href,
      title: a.title,
      kicker: a.region ? `${category} · ${a.region}` : category,
      text: a.excerpt ?? '',
      ...(a.danger ? { danger: a.danger } : {}),
      ...(a.image ? { image: a.image } : {}),
      ...(a.unlockChapter ? { unlockChapter: a.unlockChapter } : {}),
    };
  }
  return null;
}
