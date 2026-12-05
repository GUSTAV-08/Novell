/**
 * Проверка XML на корректность (well-formedness) без зависимостей — для тестов книг EPUB/FB2:
 * парность и порядок тегов, один корень, атрибуты в кавычках, без голых «<» и «&».
 * Возвращает список проблем (пустой — всё в порядке).
 */
const NAME = '[A-Za-z_][\\w.:-]*';
const ENTITY = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/;
const TOKEN = new RegExp([
  '<!--[\\s\\S]*?-->',
  '<\\?[\\s\\S]*?\\?>',
  '<!DOCTYPE[^>]*>',
  '<!\\[CDATA\\[[\\s\\S]*?\\]\\]>',
  `<(/?)(${NAME})((?:\\s+${NAME}\\s*=\\s*(?:"[^"<]*"|'[^'<]*'))*)\\s*(/?)>`,
  '<',
  ENTITY.source,
].join('|'), 'g');

export function xmlProblems(xml) {
  const problems = [];
  const stack = [];
  let roots = 0;
  const where = (index) => `строка ${xml.slice(0, index).split('\n').length}`;
  for (const match of xml.matchAll(TOKEN)) {
    const [token, closing, name, attrs, selfClosing] = match;
    if (token === '<') problems.push(`${where(match.index)}: «<» вне тега`);
    else if (token.startsWith('&')) problems.push(`${where(match.index)}: «&» без сущности`);
    else if (name) {
      if (ENTITY.test(attrs ?? '')) problems.push(`${where(match.index)}: «&» в атрибуте <${name}>`);
      if (closing) {
        const open = stack.pop();
        if (open !== name) problems.push(`${where(match.index)}: </${name}> закрывает <${open ?? '—'}>`);
      } else {
        if (stack.length === 0) roots += 1;
        if (!selfClosing) stack.push(name);
      }
    }
  }
  if (stack.length) problems.push(`не закрыты: ${stack.map((n) => `<${n}>`).join(', ')}`);
  if (roots !== 1) problems.push(`корневых элементов: ${roots}`);
  return problems;
}
