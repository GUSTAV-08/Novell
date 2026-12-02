/**
 * Hash-маршрутизатор: #/characters/draynord → страница персонажа.
 * Хэш работает на любом статическом хостинге без настройки сервера,
 * а ссылки на главы и персонажей можно копировать и отправлять.
 */

/** "#/read/1/12?p=40" → { path: "/read/1/12", query: { p: "40" } } */
export function parseHash(hash) {
  const rawHash = String(hash ?? '').replace(/^#/, '');
  const questionMark = rawHash.indexOf('?');
  const pathPart = questionMark === -1 ? rawHash : rawHash.slice(0, questionMark);
  const queryPart = questionMark === -1 ? '' : rawHash.slice(questionMark + 1);
  let path = pathPart || '/';
  if (!path.startsWith('/')) path = `/${path}`;
  if (path.length > 1) path = path.replace(/\/+$/, '') || '/';
  return { path, query: Object.fromEntries(new URLSearchParams(queryPart)) };
}

/** "/characters/:id" → регулярное выражение и имена параметров. */
export function compileRoute(pattern) {
  const keys = [];
  const source = pattern === '/'
    ? '^/$'
    : `^${pattern.replace(/\/:([A-Za-z]+)/g, (_, key) => {
      keys.push(key);
      return '/([^/]+)';
    })}$`;
  return { pattern, regex: new RegExp(source), keys };
}

export function matchRoute(routes, path) {
  for (const route of routes) {
    const match = route.regex.exec(path);
    if (match) {
      const params = Object.fromEntries(route.keys.map((key, i) => [key, decodeURIComponent(match[i + 1])]));
      return { route, params };
    }
  }
  return null;
}

/**
 * @param {{
 *   routes: { name: string, pattern: string, load: () => Promise<{ mount: Function }> }[],
 *   notFound: { name: string, load: () => Promise<{ mount: Function }> },
 *   outlet: HTMLElement,
 *   onNavigate?: (info: object) => void,
 *   onRendered?: (info: object) => void,
 *   onError?: (error: Error, info: object) => void,
 * }} options
 */
export function createRouter({ routes, notFound, outlet, onNavigate, onRendered, onError }) {
  const compiled = routes.map((route) => ({ ...route, ...compileRoute(route.pattern) }));
  const scrollMemory = new Map();
  let token = 0;
  let cleanup = null;
  let lastHash = null;
  let linkNavigation = false;
  let mounted = null; // модуль страницы, которая сейчас на экране

  // Переход по ссылке — наверх страницы; «Назад» — туда, где читатель остановился.
  document.addEventListener('click', (event) => {
    const link = event.target.closest?.('a[href^="#/"], a[href="#"]');
    if (link && !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
      linkNavigation = true;
    }
  });

  async function handle() {
    // Якоря вида #view (не маршруты) — просто прокрутка, страница не перерисовывается.
    if (location.hash && !location.hash.startsWith('#/')) {
      document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
      return;
    }
    const current = ++token;
    if (lastHash !== null) scrollMemory.set(lastHash, window.scrollY);
    const hash = location.hash || '#/';
    const fromLink = linkNavigation;
    linkNavigation = false;
    lastHash = hash;

    const { path, query } = parseHash(hash);
    const match = matchRoute(compiled, path) ?? { route: notFound, params: {} };
    const info = { name: match.route.name, path, query, params: match.params };
    onNavigate?.(info);

    try {
      const module = await match.route.load();
      if (current !== token) return;
      // Та же страница с другими параметрами (галерея: открыт другой арт, карта: другой слой) —
      // страница может обновиться сама, без перерисовки и сброса прокрутки.
      if (module === mounted && typeof module.update === 'function') {
        module.update(info);
        onRendered?.({ ...info, fromLink, updated: true });
        return;
      }
      cleanup?.();
      cleanup = null;
      outlet.classList.remove('is-entering');
      const result = await module.mount(outlet, info);
      if (current !== token) {
        if (typeof result === 'function') result();
        return;
      }
      cleanup = typeof result === 'function' ? result : null;
      mounted = module;
      void outlet.offsetWidth; // перезапуск анимации появления
      outlet.classList.add('is-entering');

      // Страница может сама управлять прокруткой (читалка возвращает к нужному абзацу).
      if (!module.manageScroll) {
        const remembered = scrollMemory.get(hash);
        window.scrollTo(0, !fromLink && remembered !== undefined ? remembered : 0);
        if (fromLink) outlet.querySelector('h1')?.focus({ preventScroll: true });
      }
      onRendered?.({ ...info, fromLink });
    } catch (error) {
      if (current !== token) return;
      mounted = null;
      onError?.(error, info);
    }
  }

  window.addEventListener('hashchange', handle);

  return {
    start: handle,
    navigate(path) {
      linkNavigation = true;
      location.hash = path;
    },
    current: () => parseHash(location.hash),
  };
}
