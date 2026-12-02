/**
 * Загрузка данных сайта. Каждый запрос помечается версией сборки (data/build.json),
 * поэтому после обновления контента читатели сразу получают свежие файлы.
 */

export class DataError extends Error {
  constructor(message, { cause } = {}) {
    super(message, { cause });
    this.name = 'DataError';
  }
}

let versionPromise = null;
const cache = new Map();

/** Версия сборки контента (data/build.json); без сети — 'dev'. */
export function buildVersion() {
  versionPromise ??= fetch('data/build.json', { cache: 'no-cache' })
    .then((response) => (response.ok ? response.json() : null))
    .then((info) => info?.version ?? 'dev')
    .catch(() => 'dev');
  return versionPromise;
}

async function request(url, parse) {
  let response;
  try {
    response = await fetch(url);
  } catch (error) {
    const message = navigator.onLine === false
      ? 'Вы не в сети, а эта страница ещё не сохранена на устройстве. Откройте её, когда появится интернет, — дальше она будет доступна и без сети. Всю книгу можно сохранить заранее: Настройки → «Чтение без интернета».'
      : 'Нет связи с сервером. Проверьте подключение к интернету и обновите страницу.';
    throw new DataError(message, { cause: error });
  }
  if (!response.ok) throw new DataError(`Файл ${url.split('?')[0]} не загрузился (ошибка ${response.status}).`);
  return parse(response);
}

function cached(key, load) {
  if (!cache.has(key)) {
    cache.set(key, load().catch((error) => {
      cache.delete(key); // при повторной попытке — новый запрос
      throw error;
    }));
  }
  return cache.get(key);
}

/** data/<name>.json с учётом версии сборки. */
export function getJSON(name) {
  return cached(`json:${name}`, async () => request(`data/${name}.json?v=${await buildVersion()}`, (r) => r.json()));
}

/** Текстовый файл контента (глава, статья) с учётом его хэша. */
export function getText(path, hash = '') {
  return cached(`text:${path}`, () => request(`${path}${hash ? `?v=${hash}` : ''}`, (r) => r.text()));
}

/** JSON-файл контента (например, анкета персонажа) с учётом его хэша. */
export function getContentJSON(path, hash = '') {
  return cached(`content:${path}`, () => request(`${path}${hash ? `?v=${hash}` : ''}`, (r) => r.json()));
}
