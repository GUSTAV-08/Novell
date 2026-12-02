/**
 * Чистая логика Кодекса (покрыта тестами в tests/codex.test.mjs).
 */

/** «от ⚔ до ⚔⚔⚔» → [{text:'от '}, {swords:1}, {text:' до '}, {swords:3}] — мечи рисуются значками. */
export function dangerTokens(raw) {
  const tokens = [];
  for (const part of String(raw ?? '').split(/(⚔+)/)) {
    if (!part) continue;
    if (part.startsWith('⚔')) tokens.push({ swords: [...part].length });
    else tokens.push({ text: part });
  }
  return tokens;
}

/** Группы статей раздела (например, регионы бестиария) в порядке, заданном в categories.json. */
export function groupArticles(articles, category) {
  if (!category?.groupBy) return [{ group: null, articles }];
  const order = category.groups ?? [];
  const groups = new Map(order.map((name) => [name, []]));
  const rest = [];
  for (const article of articles) {
    const key = article[category.groupBy];
    if (key && groups.has(key)) groups.get(key).push(article);
    else if (key) {
      groups.set(key, [article]);
    } else rest.push(article);
  }
  const result = [...groups].filter(([, list]) => list.length).map(([group, list]) => ({ group, articles: list }));
  if (rest.length) result.push({ group: 'Прочее', articles: rest });
  return result;
}

/** Предыдущая и следующая статьи того же раздела (список уже отсортирован сборщиком). */
export function neighbours(articles, article) {
  const same = articles.filter((a) => a.category === article.category);
  const index = same.findIndex((a) => a.id === article.id);
  return { prev: same[index - 1] ?? null, next: same[index + 1] ?? null };
}
