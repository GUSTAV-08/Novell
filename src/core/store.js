/**
 * Настройки и прогресс чтения в localStorage этого браузера.
 * Если хранилище недоступно (приватный режим, запрет cookies) — всё работает в памяти.
 */

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

/** Берёт из сохранённого только известные ключи подходящего типа. */
function sanitize(defaults, saved) {
  if (!isPlainObject(saved)) return clone(defaults);
  const result = {};
  for (const [key, fallback] of Object.entries(defaults)) {
    const value = saved[key];
    if (value === undefined) result[key] = clone(fallback);
    else if (fallback === null) result[key] = clone(value);
    else if (isPlainObject(fallback)) {
      // Пустой объект по умолчанию — это словарь с произвольными ключами (например, прогресс по главам).
      result[key] = Object.keys(fallback).length === 0 && isPlainObject(value) ? clone(value) : sanitize(fallback, value);
    } else if (Array.isArray(fallback)) result[key] = Array.isArray(value) ? clone(value) : clone(fallback);
    else result[key] = typeof value === typeof fallback ? value : fallback;
  }
  return result;
}

function getPath(object, path) {
  if (!path) return object;
  return path.split('.').reduce((node, key) => (node == null ? undefined : node[key]), object);
}

function setPath(object, path, value) {
  const keys = path.split('.');
  const root = { ...object };
  let node = root;
  keys.slice(0, -1).forEach((key) => {
    node[key] = isPlainObject(node[key]) ? { ...node[key] } : {};
    node = node[key];
  });
  node[keys.at(-1)] = value;
  return root;
}

/**
 * @param {{ storage?: Storage | null, key: string, defaults: object, debounce?: number }} options
 */
export function createStore({ storage, key, defaults, debounce = 250 }) {
  let saved = null;
  try {
    const raw = storage?.getItem(key);
    saved = raw ? JSON.parse(raw) : null;
  } catch {
    saved = null;
  }
  let state = sanitize(defaults, saved);
  const listeners = new Set();
  let timer = null;

  function flush() {
    clearTimeout(timer);
    timer = null;
    try {
      storage?.setItem(key, JSON.stringify(state));
    } catch {
      // Хранилище недоступно или переполнено — продолжаем без сохранения.
    }
  }

  function schedule() {
    if (debounce <= 0) {
      flush();
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(flush, debounce);
  }

  return {
    get: (path) => getPath(state, path),
    set(path, value) {
      state = setPath(state, path, value);
      schedule();
      listeners.forEach((listener) => listener(path, value));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    reset(path) {
      if (path) this.set(path, clone(getPath(defaults, path)));
      else {
        state = clone(defaults);
        flush();
        listeners.forEach((listener) => listener('', state));
      }
    },
    flush,
  };
}

/* ------------------------------------------------------------------ */
/* Хранилище приложения                                                  */
/* ------------------------------------------------------------------ */

export const DEFAULTS = {
  mode: null, // 'standard' | 'lite'; null — ещё не выбран, определяется по устройству
  motion: 'auto', // 'auto' — как в системе («Уменьшить движение»), 'on' — всегда, 'off' — без анимаций
  spoilerGuard: true, // прятать спойлеры ||sp:45|…|| и блоки unlockChapter, пока глава не дочитана
  analytics: true, // анонимная статистика посещений (GoatCounter); false — визиты с этого браузера не учитываются
  news: null, // { known: ["1/1", …], firstSeen: { "1/74": время } } — какие главы читатель видел (отметка «Новая»)
  bookmarks: [], // закладки и цитаты: { id, volume, chapter, p, text, title, at }
  ambient: { sound: 'wind', volume: 0.5 }, // фоновый звук: что играть по кнопке (сам не включается)
  reader: {
    theme: 'obsidian', // obsidian | sepia | parchment
    font: 'garamond', // garamond | literata | sans
    fontSize: 19,
    lineHeight: 'normal', // compact | normal | relaxed
    width: 'normal', // narrow | normal | wide
    align: 'left', // left | justify
    swipe: true,
  },
  progress: {
    last: null, // { volume, chapter, p, ratio, at }
    chapters: {}, // "1/12" → { p, ratio, done, at }
  },
};

function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

let appStore = null;
export function store() {
  appStore ??= createStore({ storage: browserStorage(), key: 'freydr:v2', defaults: DEFAULTS });
  return appStore;
}
