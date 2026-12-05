/**
 * Чистая логика автосборки на GitHub Actions (tools/autobuild.mjs, tools/pages.mjs).
 * Покрыта тестами в tests/ci.test.mjs.
 */
import { hasPublishTime } from '../../src/lib/news.js';

/** Что сборка генерирует и что бот имеет право коммитить. content/ — только автор. */
export const GENERATED_PATHS = ['data', 's', 'sitemap.xml', 'feed.xml', 'robots.txt', 'index.html', 'sw.js', 'assets/img', 'assets/og'];

/** Что не выкладывается на сайт (по первой папке пути). */
export const SITE_EXCLUDE = ['.git', '.github', 'node_modules', 'art', 'tests', 'tools', 'docs', '_site'];

export function isSiteFile(file) {
  return !SITE_EXCLUDE.includes(String(file).split('/')[0]);
}

const chapterKeys = (book) => new Set((book?.volumes ?? []).flatMap((v) => (v.chapters ?? []).map((c) => `${v.number}/${c.id}`)));

/** Арты, которые обработаны заново: новые и с другим отпечатком (удалённые — нет). */
export function processedImages(before, after) {
  return Object.keys(after ?? {}).filter((id) => before?.[id]?.fp !== after[id].fp);
}

const chapterName = (c) => (c.title ? `${c.label}. ${c.title}` : c.label);

/**
 * Сообщение коммита бота: «Публикация по расписанию: Глава 74. Тайна», «Анонс: Глава 75. Лёд»,
 * «Картинки: обработан арт scenes/x», иначе «Автосборка: обновлены индексы». По расписанию — только
 * главы со временем выхода; announced — ключи «том/глава» объявленных (вышедшие по расписанию
 * второй раз не называются); initialAnnounced — сколько глав запомнено при первом запуске анонсов.
 */
export function commitMessage({ beforeBook, afterBook, images = [], announced = [], initialAnnounced = 0 }) {
  const parts = [];
  const scheduled = new Set();
  if (beforeBook) {
    const known = chapterKeys(beforeBook);
    const published = (afterBook?.volumes ?? []).flatMap((v) => (v.chapters ?? [])
      .filter((c) => !known.has(`${v.number}/${c.id}`) && hasPublishTime(c.publishedAt))
      .map((c) => {
        scheduled.add(`${v.number}/${c.id}`);
        return chapterName(c);
      }));
    if (published.length) parts.push(`Публикация по расписанию: ${published.join('; ')}`);
  }
  const names = new Map((afterBook?.volumes ?? []).flatMap((v) => (v.chapters ?? []).map((c) => [`${v.number}/${c.id}`, chapterName(c)])));
  const fresh = announced.filter((key) => !scheduled.has(key) && names.has(key)).map((key) => names.get(key));
  if (fresh.length) parts.push(`Анонс: ${fresh.join('; ')}`);
  if (initialAnnounced) parts.push(`Анонсы: запомнены вышедшие главы (${initialAnnounced})`);
  if (images.length === 1) parts.push(`Картинки: обработан арт ${images[0]}`);
  else if (images.length > 1) parts.push(`Картинки: обработано артов: ${images.length}`);
  return parts.length ? parts.join(' · ') : 'Автосборка: обновлены индексы';
}

const SWITCH_SOURCE = 'Сайт пока выкладывается из ветки, поэтому автоматические коммиты (расписание, арты) '
  + 'на него не попадают. Один раз переключите: Settings → Pages → Build and deployment → Source → GitHub Actions.';

/**
 * Выкладывать ли сайт. buildType — источник Pages ('workflow' | 'legacy' | null, если не узнали);
 * headDeployed — была ли уже попытка выложить текущий main (true | false | null).
 */
export function deployDecision({ event, committed, buildType, headDeployed }) {
  if (buildType !== null && buildType !== undefined && buildType !== 'workflow') return { deploy: false, note: SWITCH_SOURCE };
  if (event !== 'schedule') return { deploy: true, note: '' };
  if (committed) return { deploy: true, note: '' };
  if (headDeployed === false) return { deploy: true, note: 'Текущий main ещё не выкладывался — выкладываю.' };
  if (headDeployed === null || headDeployed === undefined) {
    return { deploy: false, note: 'Не удалось узнать, выкладывался ли текущий main, — пропускаю: выложится при следующем изменении или вручную (Run workflow).' };
  }
  return { deploy: false, note: 'Изменений нет, сайт уже выложен.' };
}

/** Падает запуск по push и вручную; по расписанию — нет, иначе письмо каждые 15 минут. */
export function shouldFail({ event }) {
  return event !== 'schedule';
}

/**
 * Попытки автосборки: если push не прошёл (пока собирали, в main пришла правка), beforeRetry берёт
 * свежий main — и всё заново, не больше attempts раз. Неожиданный сбой (исключение в сборке или в git)
 * не роняет скрипт, а становится ошибкой в отчёте: иначе запуск по расписанию падал бы каждые 15 минут
 * с письмом автору (shouldFail решает, падать ли, только для понятных ошибок).
 * @param {() => Promise<{ committed?: boolean, error?: string, pushFailed?: boolean, detail?: string }>} attempt
 * @param {{ attempts?: number, onPushFailed?: (n: number, outcome: object) => void, beforeRetry?: () => void }} [options]
 */
export async function runAttempts(attempt, { attempts = 3, onPushFailed = () => {}, beforeRetry = () => {} } = {}) {
  let outcome;
  try {
    for (let n = 1; n <= attempts; n += 1) {
      outcome = await attempt();
      if (!outcome.pushFailed) break;
      onPushFailed(n, outcome);
      if (n < attempts) await beforeRetry();
    }
  } catch (error) {
    return { error: `Сборка прервалась с ошибкой: ${error.message}. Скорее всего, какой-то файл в content/ в неожиданном виде — проверьте последние правки.` };
  }
  return outcome;
}
