/**
 * Точка входа: маршруты, каркас, режим сайта.
 * Каждая страница — отдельный модуль, который загружается только при первом переходе.
 */
import { createRouter } from './core/router.js';
import { initShell, setActiveRoute, renderError } from './ui/shell.js';
import { startMode, setScene, sceneFor } from './ui/mode.js';

const page = (name) => () => import(`./views/${name}.js`);

const routes = [
  { name: 'home', pattern: '/', load: page('home') },
  { name: 'toc', pattern: '/read', load: page('placeholder') },
  { name: 'chapter', pattern: '/read/:volume/:chapter', load: page('placeholder') },
  { name: 'characters', pattern: '/characters', load: page('placeholder') },
  { name: 'character', pattern: '/characters/:id', load: page('placeholder') },
  { name: 'codex', pattern: '/codex', load: page('placeholder') },
  { name: 'codex-category', pattern: '/codex/:category', load: page('placeholder') },
  { name: 'article', pattern: '/codex/:category/:id', load: page('placeholder') },
  { name: 'map', pattern: '/map', load: page('placeholder') },
  { name: 'map-layer', pattern: '/map/:layer', load: page('placeholder') },
  { name: 'gallery', pattern: '/gallery', load: page('placeholder') },
  { name: 'gallery-item', pattern: '/gallery/:id', load: page('placeholder') },
  { name: 'settings', pattern: '/settings', load: page('settings') },
];

const outlet = document.getElementById('view');

initShell();

const router = createRouter({
  routes,
  notFound: { name: 'not-found', load: page('not-found') },
  outlet,
  onNavigate(info) {
    setActiveRoute(info.name);
    setScene(sceneFor(info.name));
  },
  onError(error) {
    console.error(error);
    renderError(outlet, error);
  },
});

router.start();
startMode();
