/**
 * Точка входа: маршруты, каркас, режим сайта.
 * Каждая страница — отдельный модуль, который загружается только при первом переходе.
 */
import { createRouter } from './core/router.js';
import { initShell, setActiveRoute, renderError } from './ui/shell.js';
import { startMode, setScene, sceneFor } from './ui/mode.js';
import { closeLightbox } from './ui/lightbox.js';
import { registerServiceWorker } from './core/offline.js';
import { trackPage } from './core/analytics.js';

const page = (name) => () => import(`./views/${name}.js`);
// Авторская админка: скрытый адрес, в меню сайта его нет; код загружается только автору
const admin = () => import('./admin/admin.js');

const routes = [
  { name: 'home', pattern: '/', load: page('home') },
  { name: 'toc', pattern: '/read', load: page('toc') },
  { name: 'chapter', pattern: '/read/:volume/:chapter', load: page('chapter') },
  { name: 'characters', pattern: '/characters', load: page('characters') },
  { name: 'character', pattern: '/characters/:id', load: page('character') },
  { name: 'codex', pattern: '/codex', load: page('codex') },
  { name: 'codex-category', pattern: '/codex/:category', load: page('codex') },
  { name: 'article', pattern: '/codex/:category/:id', load: page('article') },
  { name: 'map', pattern: '/map', load: page('map') },
  { name: 'map-layer', pattern: '/map/:layer', load: page('map') },
  { name: 'gallery', pattern: '/gallery', load: page('gallery') },
  { name: 'gallery-item', pattern: '/gallery/:id', load: page('gallery') },
  { name: 'settings', pattern: '/settings', load: page('settings') },
  { name: 'bookmarks', pattern: '/bookmarks', load: page('bookmarks') },
  { name: 'admin', pattern: '/admin', load: admin },
  { name: 'admin-section', pattern: '/admin/:section', load: admin },
  { name: 'admin-item', pattern: '/admin/:section/:a', load: admin },
  { name: 'admin-subitem', pattern: '/admin/:section/:a/:b', load: admin },
];

const outlet = document.getElementById('view');

initShell();

const router = createRouter({
  routes,
  notFound: { name: 'not-found', load: page('not-found') },
  outlet,
  onNavigate(info) {
    // «Назад» или переход по ссылке закрывают окна поверх страницы (галерея управляет своим сама)
    if (!info.name.startsWith('gallery')) closeLightbox();
    const search = document.getElementById('search-dialog');
    if (search?.open) search.close();
    setActiveRoute(info.name);
    setScene(sceneFor(info.name));
  },
  onRendered(info) {
    trackPage(info); // анонимная статистика посещений, если автор её включил
  },
  onError(error) {
    console.error(error);
    renderError(outlet, error);
  },
});

router.start();
startMode();
registerServiceWorker();
