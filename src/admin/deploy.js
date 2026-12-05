/**
 * Админка: как выкладывается сайт — по deploy.json живого сайта (его пишет автосборка, tools/pages.mjs)
 * и последнему коммиту main. Блок «Выкладка сайта» на главной админки и предупреждение в формах:
 * при выкладке напрямую из ветки запланированная глава и арт из Safari сами на сайт не попадут.
 */
import { html } from '../core/dom.js';
import { getJSON } from '../core/data.js';
import { deployStatus, isOnSite } from '../lib/deploy-status.js';

let last = null; // { at, promise } — одна проверка на минуту, формы берут готовый ответ

async function fetchDeploy() {
  try {
    const response = await fetch('deploy.json', { cache: 'no-store' });
    if (response.status === 404) return null;
    return response.ok ? await response.json() : undefined;
  } catch {
    return undefined;
  }
}

async function check(ctx) {
  const site = await getJSON('site').catch(() => null);
  const onSite = isOnSite(location.href, site?.url);
  if (!onSite) return deployStatus({ onSite, now: Date.now() });
  const [deploy, head] = await Promise.all([fetchDeploy(), ctx.client.head().catch(() => null)]);
  const headTime = head?.time ? Date.parse(head.time) : undefined;
  return deployStatus({ deploy, headSha: head?.commit, headTime, now: Date.now(), onSite });
}

/** @returns {Promise<{ kind: 'actions'|'branch'|'behind'|'unknown', text: string }>} */
export function loadDeployStatus(ctx, { fresh = false } = {}) {
  if (fresh || !last || Date.now() - last.at > 60000) last = { at: Date.now(), promise: check(ctx) };
  return last.promise;
}

/** Предупреждение для форм: «из ветки — само не выйдет». Пустая строка, если всё в порядке. */
export function branchWarning(ctx, what) {
  return html`Сайт пока выкладывается напрямую из ветки — ${what} сама на сайт не попадёт. Включите выкладку через GitHub Actions: <a href="${ctx.client.webUrl}/settings/pages" target="_blank" rel="noopener">настройки Pages ↗</a> → Source → «GitHub Actions».`;
}

export function deployCard() {
  return html`
    <section class="adm-card adm-deploy" aria-labelledby="adm-deploy-title">
      <h2 id="adm-deploy-title">Выкладка сайта</h2>
      <p data-deploy-state data-kind="busy">Проверяем, что сейчас на сайте…</p>
    </section>`;
}

export function mountDeployCard(ctx) {
  const state = ctx.body.querySelector('[data-deploy-state]');
  if (!state) return;
  const links = {
    branch: html` <a href="${ctx.client.webUrl}/settings/pages" target="_blank" rel="noopener">Настройки Pages ↗</a> · <a href="${ctx.client.webUrl}/actions/workflows/site.yml" target="_blank" rel="noopener">Запустить выкладку ↗</a>`,
    behind: html` <a href="${ctx.client.webUrl}/actions" target="_blank" rel="noopener">Вкладка Actions ↗</a>`,
    actions: html` <a href="${ctx.client.webUrl}/actions" target="_blank" rel="noopener">История запусков ↗</a>`,
  };
  loadDeployStatus(ctx, { fresh: true }).then((status) => {
    state.dataset.kind = status.kind;
    state.innerHTML = String(html`${status.kind === 'actions' ? '✓ ' : status.kind === 'unknown' ? '' : '⚠ '}${status.text}${links[status.kind] ?? ''}`);
  });
}
