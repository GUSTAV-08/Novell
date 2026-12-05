/**
 * Авторская админка: скрытый адрес #/admin (в меню сайта его нет).
 *
 * Вход — по личному токену GitHub, который хранится только в этом браузере. Правки глав,
 * персонажей, Кодекса и галереи публикуются коммитом в репозиторий сайта; индексы (оглавление,
 * поиск, превью для соцсетей) пересобираются здесь же тем же сборщиком, что и npm run build.
 */
import { html, raw, loadStyle, setTitle } from '../core/dom.js';
import { getJSON } from '../core/data.js';
import { emblem } from '../ui/icons.js';
import { createClient } from './github.js';
import { loadWorkspace, buildWorkspace } from './workspace.js';
import { toJsonFile } from './authoring.js';
import { runPublish } from './ui.js';
import { statsCard, mountStatsCard } from './stats.js';
import { seoCard, mountSeoCard } from './seo.js';
import { telegramCard, mountTelegramCard } from './telegram.js';
import { deployCard, mountDeployCard } from './deploy.js';
import * as chapters from './chapters.js';
import * as characters from './characters.js';
import * as codex from './codex.js';
import * as gallery from './gallery.js';

const LOGIN_KEY = 'freydr:admin';
const SECTIONS = [
  { id: 'chapters', title: 'Главы', module: chapters },
  { id: 'characters', title: 'Персонажи', module: characters },
  { id: 'codex', title: 'Кодекс', module: codex },
  { id: 'gallery', title: 'Галерея', module: gallery },
];

/** Подключение живёт, пока открыта вкладка: переходы по сайту не заставляют входить заново. */
let session = null; // { login, client, ws, user, localPreviews }
let view = null; // { root, body, info }
let leave = null; // снятие обработчиков текущего редактора
let flash = null; // итог публикации, который надо показать после перехода на новый адрес

/* ---------------- Вход ---------------- */

function savedLogin() {
  for (const storage of [localStorage, sessionStorage]) {
    try {
      const value = JSON.parse(storage.getItem(LOGIN_KEY) ?? 'null');
      if (value?.token) return value;
    } catch {
      // повреждённая запись — как будто её нет
    }
  }
  return null;
}

function storeLogin(login, remember) {
  forgetLogin();
  try {
    (remember ? localStorage : sessionStorage).setItem(LOGIN_KEY, JSON.stringify(login));
  } catch {
    // приватный режим: вход действует до перезагрузки
  }
}

function forgetLogin() {
  for (const storage of [localStorage, sessionStorage]) {
    try {
      storage.removeItem(LOGIN_KEY);
    } catch {
      // ignore
    }
  }
}

async function defaultRepository() {
  try {
    const site = await getJSON('site');
    const [owner, repo] = String(site.repository ?? '').split('/');
    return { owner: owner || '', repo: repo || '', branch: site.branch || 'main' };
  } catch {
    return { owner: '', repo: '', branch: 'main' };
  }
}

async function renderLogin(root, { error = '' } = {}) {
  const repo = await defaultRepository();
  setTitle('Вход', 'Админка');
  root.innerHTML = String(html`
    <div class="page adm adm-narrow">
      <header class="page-head adm-intro">
        ${raw(emblem)}
        <p class="adm-kicker">Авторская панель</p>
        <h1 tabindex="-1">Вход в админку</h1>
        <p>Здесь можно добавлять и править главы, персонажей, статьи Кодекса и арты. Правки сразу отправляются в репозиторий сайта на GitHub, а сайт обновляется сам через 1–2 минуты.</p>
      </header>
      <form class="adm-login adm-card" novalidate>
        <div class="adm-field">
          <label class="adm-label" for="adm-token">Токен доступа GitHub</label>
          <input class="field" id="adm-token" name="token" type="password" autocomplete="off" spellcheck="false" required placeholder="github_pat_…">
          <p class="adm-hint">Хранится только в этом браузере и отправляется только на api.github.com.</p>
        </div>
        <div class="adm-row">
          <div class="adm-field">
            <label class="adm-label" for="adm-repo">Репозиторий</label>
            <input class="field" id="adm-repo" name="repository" value="${repo.owner && repo.repo ? `${repo.owner}/${repo.repo}` : ''}" placeholder="владелец/репозиторий" required spellcheck="false">
          </div>
          <div class="adm-field">
            <label class="adm-label" for="adm-branch">Ветка</label>
            <input class="field" id="adm-branch" name="branch" value="${repo.branch}" required spellcheck="false">
          </div>
        </div>
        <div class="adm-field adm-field-check">
          <label class="adm-check"><input type="checkbox" name="remember"> <span>Запомнить на этом устройстве</span></label>
          <p class="adm-hint">Не отмечайте на чужом или общем компьютере: без отметки вход забудется, когда закроете вкладку.</p>
        </div>
        <p class="adm-error" role="alert">${error}</p>
        <button class="btn btn-primary" type="submit">Войти</button>
      </form>
      <details class="adm-card adm-guide">
        <summary>Как получить токен (2 минуты)</summary>
        <ol>
          <li>Откройте <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">github.com → Settings → Developer settings → Fine-grained tokens → Generate new token</a>.</li>
          <li><b>Token name</b> — например, «Админка Хроник Фрейдра». <b>Expiration</b> — 90 дней (потом создадите новый).</li>
          <li><b>Repository access</b> → <i>Only select repositories</i> → выберите репозиторий сайта.</li>
          <li><b>Permissions → Repository permissions → Contents</b> → <i>Read and write</i>. Остальное не нужно (Metadata выставится сама).</li>
          <li>Нажмите <b>Generate token</b>, скопируйте его (GitHub покажет токен один раз) и вставьте сюда.</li>
        </ol>
        <p>Если токен потерялся или мог попасть к чужим — удалите его там же на GitHub и создайте новый.</p>
      </details>
    </div>`);
  const form = root.querySelector('.adm-login');
  const errorEl = form.querySelector('.adm-error');
  root.querySelector('#adm-token').focus();
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const token = String(data.get('token') ?? '').trim();
    const [owner, name] = String(data.get('repository') ?? '').trim().split('/');
    const branch = String(data.get('branch') ?? '').trim() || 'main';
    if (!token || !owner || !name) {
      errorEl.textContent = 'Заполните токен и репозиторий в виде «владелец/репозиторий».';
      return;
    }
    const button = form.querySelector('button[type="submit"]');
    button.setAttribute('aria-disabled', 'true');
    errorEl.textContent = '';
    const login = { token, owner, repo: name, branch };
    try {
      await connect(root, login);
      storeLogin(login, data.get('remember') === 'on');
      route(view.info);
    } catch (error) {
      session = null;
      button.removeAttribute('aria-disabled');
      errorEl.textContent = error.message;
      root.querySelector('.adm-progress')?.remove();
    }
  });
}

/* ---------------- Подключение и рабочая копия ---------------- */

async function connect(root, login) {
  const client = createClient(login);
  const progress = showProgress(root, 'Проверяем доступ…');
  const [user] = await Promise.all([client.user(), client.repository()]);
  const ws = await loadWorkspace(client, {
    onProgress: (done, total) => progress(`Загружаем тексты сайта: ${done} из ${total}…`),
  });
  session = { login, client, ws, user, localPreviews: new Map() };
  session.build = buildWorkspace(ws, { drafts: true });
}

function showProgress(root, text) {
  let el = root.querySelector('.adm-progress');
  if (!el) {
    el = document.createElement('p');
    el.className = 'adm-progress';
    el.setAttribute('role', 'status');
    (root.querySelector('.adm-login') ?? root).append(el);
  }
  el.textContent = text;
  return (next) => {
    el.textContent = next;
  };
}

/* ---------------- Каркас и разделы ---------------- */

function context() {
  return {
    ws: session.ws,
    client: session.client,
    build: session.build,
    localPreviews: session.localPreviews,
    body: view.body,
    /** flash — панель с итогом публикации: её текст переносится на открывшуюся страницу. */
    navigate(hash, { replace = false, flash: panel = null } = {}) {
      flash = panel && !panel.hidden ? { kind: panel.dataset.kind, html: panel.innerHTML } : null;
      if (replace) {
        history.replaceState(null, '', hash);
        route({ ...view.info, params: paramsOf(hash) });
      } else {
        location.hash = hash;
      }
    },
    refresh() {
      session.build = buildWorkspace(session.ws, { drafts: true });
      this.build = session.build;
      renderAccount();
    },
    busy(on) {
      view.root.querySelector('.adm')?.classList.toggle('is-busy', on);
    },
    onLeave(fn) {
      leave = fn;
    },
  };
}

function paramsOf(hash) {
  const [section, a, b] = hash.replace(/^#\/admin\/?/, '').split('/').map(decodeURIComponent);
  return { section, a, b };
}

function renderShell() {
  const { root } = view;
  root.innerHTML = String(html`
    <div class="page adm">
      <header class="adm-head">
        <div>
          <p class="adm-kicker">Авторская панель</p>
          <h1 tabindex="-1"><a href="#/admin">Админка</a></h1>
        </div>
        <div class="adm-account" aria-live="polite"></div>
      </header>
      <nav class="adm-tabs" aria-label="Разделы админки">
        ${SECTIONS.map((s) => html`<a href="#/admin/${s.id}" data-tab="${s.id}">${s.title}</a>`)}
      </nav>
      <div class="adm-body"></div>
    </div>`);
  view.body = root.querySelector('.adm-body');
  renderAccount();
}

function renderAccount() {
  const el = view?.root.querySelector('.adm-account');
  if (!el || !session) return;
  const { login, user, ws } = session;
  el.innerHTML = String(html`
    <p><b>${user?.login ?? ''}</b> · <a href="https://github.com/${login.owner}/${login.repo}/commits/${login.branch}" target="_blank" rel="noopener">${login.owner}/${login.repo}</a> · ветка ${login.branch} · коммит <code>${ws.head.commit.slice(0, 7)}</code></p>
    <p class="adm-account-actions">
      <button class="btn" type="button" data-reload>Обновить данные</button>
      <button class="btn" type="button" data-logout>Выйти</button>
    </p>`);
  el.querySelector('[data-reload]').addEventListener('click', async () => {
    const button = el.querySelector('[data-reload]');
    button.setAttribute('aria-disabled', 'true');
    try {
      session.ws = await loadWorkspace(session.client);
      session.build = buildWorkspace(session.ws, { drafts: true });
      route(view.info);
    } catch (error) {
      button.removeAttribute('aria-disabled');
      el.insertAdjacentHTML('beforeend', String(html`<p class="adm-error" role="alert">${error.message}</p>`));
    }
  });
  el.querySelector('[data-logout]').addEventListener('click', () => {
    // eslint-disable-next-line no-alert
    if (!window.confirm('Выйти и забыть токен на этом устройстве?')) return;
    forgetLogin();
    session = null;
    renderLogin(view.root);
  });
}

function renderDashboard(ctx) {
  const counts = ctx.build.outputs['build.json'].counts;
  ctx.body.innerHTML = String(html`
    <div class="adm-dashboard">
      ${SECTIONS.map((s) => html`
        <a class="adm-card adm-tile" href="#/admin/${s.id}">
          <span class="adm-tile-title">${s.title}</span>
          <span class="adm-tile-count">${{ chapters: counts.chapters, characters: counts.characters, codex: counts.articles, gallery: counts.gallery }[s.id]}</span>
        </a>`)}
    </div>
    ${deployCard()}
    <section class="adm-card adm-comments" aria-labelledby="adm-comments-title">
      <h2 id="adm-comments-title">Комментарии под главами (Giscus)</h2>
      <p data-discussions>Проверяем, включены ли обсуждения в репозитории…</p>
      <form class="adm-form" data-comments-form novalidate>
        <div class="adm-field">
          <label class="adm-label" for="adm-category-id">ID категории обсуждений</label>
          <input class="field" id="adm-category-id" name="categoryId" spellcheck="false" placeholder="DIC_kw…" value="${commentsConfig(ctx).categoryId ?? ''}">
          <p class="adm-hint">Можно оставить пустым — сайт попробует узнать его у giscus.app сам. Если комментарии не появились, нажмите «Найти автоматически» или скопируйте <code>data-category-id</code> со страницы <a href="https://giscus.app/ru" target="_blank" rel="noopener">giscus.app</a>.</p>
        </div>
        <p class="adm-actions">
          <button class="btn" type="button" data-find-category>Найти автоматически</button>
          <button class="btn btn-primary" type="submit">Сохранить</button>
        </p>
        <div class="adm-status" role="status" aria-live="polite" hidden></div>
      </form>
    </section>
    ${statsCard(ctx)}
    ${seoCard(ctx)}
    ${telegramCard(ctx)}
    <section class="adm-card adm-notes">
      <h2>Как это работает</h2>
      <ul>
        <li>Каждая кнопка «Опубликовать» — один коммит в репозиторий: файл правки, оглавление, поиск и страницы-превью для соцсетей обновляются вместе.</li>
        <li>Через 1–3 минуты сайт обновляется — читатели увидят новую версию при следующем открытии. Как идёт выкладка — в блоке «Выкладка сайта».</li>
        <li>Текст, который вы печатаете, сохраняется в браузере на случай, если вкладка закроется, — его можно восстановить.</li>
        <li>Всё можно откатить: история правок хранится на GitHub.</li>
      </ul>
    </section>`);
}

function showFlash(body) {
  if (!flash) return;
  let panel = body.querySelector('.adm-status');
  if (!panel) {
    panel = document.createElement('div');
    panel.className = 'adm-status';
    panel.setAttribute('role', 'status');
    body.prepend(panel);
  }
  panel.hidden = false;
  panel.dataset.kind = flash.kind;
  panel.innerHTML = flash.html;
  flash = null;
}

const SITE_PATH = 'content/site.json';
const commentsConfig = (ctx) => {
  try {
    return JSON.parse(ctx.ws.files.get(SITE_PATH)).comments ?? {};
  } catch {
    return {};
  }
};

/** Блок «Комментарии» на главной админки: включены ли Discussions и какая категория. */
function mountCommentsCard(ctx) {
  const form = ctx.body.querySelector('[data-comments-form]');
  if (!form) return;
  const status = ctx.body.querySelector('[data-discussions]');
  const panel = form.querySelector('.adm-status');
  const input = form.querySelector('[name="categoryId"]');
  ctx.client.repository().then((repo) => {
    status.innerHTML = repo.has_discussions
      ? '✓ Обсуждения (Discussions) в репозитории включены.'
      : '✗ Обсуждения выключены: на GitHub откройте репозиторий → Settings → General → Features и отметьте <b>Discussions</b>. Затем установите приложение <a href="https://github.com/apps/giscus" target="_blank" rel="noopener">giscus</a> для этого репозитория.';
  }).catch(() => {
    status.textContent = 'Не удалось проверить настройки репозитория.';
  });
  form.querySelector('[data-find-category]').addEventListener('click', async () => {
    const config = commentsConfig(ctx);
    panel.hidden = false;
    panel.dataset.kind = 'busy';
    panel.textContent = 'Ищем категории обсуждений…';
    try {
      const [owner, name] = String(config.repo ?? `${ctx.client.owner}/${ctx.client.repo}`).split('/');
      const data = await ctx.client.graphql(
        'query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { hasDiscussionsEnabled discussionCategories(first: 25) { nodes { id name } } } }',
        { owner, name },
      );
      const list = data?.repository?.discussionCategories?.nodes ?? [];
      const pick = list.find((c) => c.name === (config.category ?? 'Announcements')) ?? list.find((c) => /announce|объявл/i.test(c.name)) ?? list[0];
      if (!data?.repository?.hasDiscussionsEnabled || !pick) throw new Error('Обсуждения в репозитории не включены.');
      input.value = pick.id;
      panel.dataset.kind = 'ok';
      panel.textContent = `Найдено: категория «${pick.name}». Нажмите «Сохранить».`;
    } catch (error) {
      panel.dataset.kind = 'error';
      panel.textContent = `Не получилось (${error.message}). Токену нужно право «Discussions: Read-only» — или скопируйте ID на giscus.app.`;
    }
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const value = input.value.trim();
    await runPublish(ctx, {
      message: 'Комментарии: категория обсуждений Giscus',
      apply: ({ files }) => {
        const site = JSON.parse(files.get(SITE_PATH));
        site.comments = { ...(site.comments ?? {}), categoryId: value };
        files.set(SITE_PATH, toJsonFile(site));
      },
    }, panel);
  });
}

function route(info) {
  if (!session || !view) return;
  view.info = info;
  leave?.();
  leave = null;
  if (!view.root.querySelector('.adm-body')) renderShell();
  const section = SECTIONS.find((s) => s.id === info.params?.section);
  for (const tab of view.root.querySelectorAll('[data-tab]')) {
    if (tab.dataset.tab === section?.id) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  setTitle(section?.title, 'Админка');
  const ctx = context();
  if (!section) {
    renderDashboard(ctx);
    mountDeployCard(ctx);
    mountCommentsCard(ctx);
    mountStatsCard(ctx);
    mountSeoCard(ctx);
    mountTelegramCard(ctx);
    return;
  }
  try {
    section.module.render(ctx, { a: info.params.a, b: info.params.b });
    showFlash(ctx.body);
  } catch (error) {
    console.error(error);
    ctx.body.innerHTML = String(html`<p class="adm-error" role="alert">Раздел не открылся: ${error.message}</p>`);
  }
}

/* ---------------- Жизненный цикл страницы ---------------- */

export async function mount(root, info) {
  await loadStyle('src/styles/views/admin.css');
  await loadStyle('src/styles/views/reader.css'); // предпросмотр глав выглядит как на сайте
  view = { root, info, body: null };
  if (!session) {
    const login = savedLogin();
    if (!login) {
      await renderLogin(root);
      return cleanup;
    }
    root.innerHTML = String(html`<div class="page adm adm-narrow"><div class="state" role="status">${raw(emblem)}<p class="adm-progress">Подключаемся к GitHub…</p></div></div>`);
    try {
      await connect(root, login);
    } catch (error) {
      session = null;
      await renderLogin(root, { error: `${error.message} Войдите снова.` });
      return cleanup;
    }
  }
  renderShell();
  route(info);
  return cleanup;
}

export function update(info) {
  if (session && view) route(info);
  else if (view) view.info = info;
}

function cleanup() {
  leave?.();
  leave = null;
  view = null;
}
