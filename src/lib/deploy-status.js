/**
 * Состояние выкладки сайта — для админки. Автосборка кладёт на сайт deploy.json ({ sha, at }):
 * какой коммит выложен и когда. Его нет — сайт выкладывается напрямую из ветки (старый режим Pages),
 * и тогда расписание глав и арты из Safari сами не выйдут.
 */

const STALE_AFTER = 10 * 60 * 1000; // правки в main без выкладки дольше 10 минут — что-то не так

function formatWhen(time, timeZone) {
  const date = new Date(time);
  if (Number.isNaN(date.getTime())) return 'время неизвестно';
  const day = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', timeZone }).format(date);
  const clock = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit', timeZone }).format(date);
  return `${day}, ${clock}`;
}

/**
 * @param {{
 *   deploy: { sha: string, at: string } | null | undefined, — deploy.json сайта; null — его нет (404),
 *     undefined — запрос не удался,
 *   headSha?: string, headTime?: number, — последний коммит main и его время (мс)
 *   now: number, onSite: boolean, — админка открыта на адресе сайта (не локальный предпросмотр)
 *   timeZone?: string,
 * }} input
 * @returns {{ kind: 'actions' | 'branch' | 'behind' | 'unknown', text: string }}
 */
export function deployStatus({ deploy, headSha, headTime, now, onSite, timeZone }) {
  if (!onSite) {
    return { kind: 'unknown', text: 'Нет данных о выкладке: админка открыта не на адресе сайта (например, в локальном предпросмотре).' };
  }
  if (deploy === null) {
    return {
      kind: 'branch',
      text: 'Сайт пока выкладывается напрямую из ветки — расписание глав и арты из Safari сами не выйдут. '
        + 'Включите выкладку через GitHub Actions: на GitHub откройте Settings → Pages → Build and deployment → Source и выберите «GitHub Actions». '
        // Выкладка из ветки уже числится за текущим коммитом — запуск по расписанию решит, что сайт выложен
        + 'Уже переключили? Запустите первую выкладку: Actions → «Сайт» → Run workflow (или опубликуйте любую правку).',
    };
  }
  if (!deploy || typeof deploy.sha !== 'string') {
    return { kind: 'unknown', text: 'Не удалось узнать, когда сайт выкладывался: нет связи или сайт ответил ошибкой. Обновите страницу позже.' };
  }
  const deployed = formatWhen(deploy.at, timeZone);
  const fresh = !headSha || deploy.sha === headSha;
  if (fresh || now - headTime <= STALE_AFTER) {
    return {
      kind: 'actions',
      text: `Сайт выкладывается через GitHub Actions. Последняя выкладка — ${deployed}.${fresh ? '' : ' Свежие правки выкладываются — обычно 1–3 минуты.'}`,
    };
  }
  return {
    kind: 'behind',
    text: `Последние правки ещё не на сайте: последняя выкладка — ${deployed}, а изменения в main — ${formatWhen(headTime, timeZone)}. Что случилось — на вкладке Actions.`,
  };
}

/** Админка открыта на адресе опубликованного сайта (а не в локальном предпросмотре)? */
export function isOnSite(href, siteUrl) {
  if (!siteUrl) return false;
  const folder = (path) => path.replace(/index\.html$/, '').replace(/\/?$/, '/');
  try {
    const page = new URL(href);
    const site = new URL(siteUrl);
    return page.origin === site.origin && folder(page.pathname) === folder(site.pathname);
  } catch {
    return false;
  }
}
