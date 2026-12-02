/**
 * Ссылки «Поделиться». Для глав, персонажей, статей Кодекса и артов есть статические
 * страницы-превью s/…html (их собирает npm run build): соцсети и мессенджеры читают с них
 * заголовок, описание и картинку, а читателя страница сразу переводит в приложение.
 */
const SHARE_ROUTES = [
  /^read\/\d+\/[0-9a-z]+$/,
  /^characters\/[a-z0-9-]+$/,
  /^codex\/[a-z0-9-]+\/[a-z0-9-]+$/,
  /^gallery\/[a-z0-9-]+$/,
];

/**
 * @param {string} appUrl — адрес приложения (location.href без #…)
 * @param {string} hash — маршрут, например «#/read/1/12»
 */
export function shareUrl(appUrl, hash) {
  const base = new URL(appUrl);
  base.hash = '';
  base.search = '';
  base.pathname = base.pathname.replace(/[^/]*$/, ''); // …/index.html → …/
  const route = String(hash ?? '').replace(/^#\/?/, '').split('?')[0];
  if (SHARE_ROUTES.some((re) => re.test(route))) return new URL(`s/${route}.html`, base).href;
  return route ? `${base.href}#/${route}` : base.href;
}
