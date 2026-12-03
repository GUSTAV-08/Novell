/**
 * Админка, главная: блок «Статистика» — код сайта в GoatCounter (коммит в content/site.json),
 * ссылка на панель и «Не учитывать мои визиты на этом устройстве» (хранится только в этом браузере).
 */
import { html } from '../core/dom.js';
import { store } from '../core/store.js';
import { parseGoatCounterCode, dashboardUrl } from '../lib/analytics.js';
import { toJsonFile } from './authoring.js';
import { runPublish } from './ui.js';

const SITE_PATH = 'content/site.json';

function currentCode(ctx) {
  try {
    return JSON.parse(ctx.ws.files.get(SITE_PATH)).analytics?.goatcounter ?? '';
  } catch {
    return '';
  }
}

function stateLine(code) {
  const dashboard = dashboardUrl(code);
  return dashboard
    ? html`✓ Статистика включена: <a href="${dashboard}" target="_blank" rel="noopener">панель GoatCounter ↗</a> — сколько читателей, какие страницы открывают, откуда приходят, сколько раз скачали книгу.`
    : html`Статистика выключена. Чтобы включить: зарегистрируйтесь на <a href="https://www.goatcounter.com/signup" target="_blank" rel="noopener">goatcounter.com</a> (бесплатно для некоммерческих сайтов), придумайте код сайта и впишите его сюда.`;
}

export function statsCard(ctx) {
  const code = currentCode(ctx);
  return html`
    <section class="adm-card adm-stats" aria-labelledby="adm-stats-title">
      <h2 id="adm-stats-title">Статистика</h2>
      <p data-stats-state>${stateLine(code)}</p>
      <form class="adm-form" data-stats-form novalidate>
        <div class="adm-field">
          <label class="adm-label" for="adm-goatcounter">Код сайта в GoatCounter</label>
          <input class="field" id="adm-goatcounter" name="goatcounter" spellcheck="false" autocomplete="off" placeholder="например, freydr" value="${code}">
          <p class="adm-hint">Код — начало адреса панели: для <code>freydr.goatcounter.com</code> впишите <code>freydr</code> (можно вставить весь адрес). Пустое поле — статистика выключена. Считаются только посещения опубликованного сайта, без cookie; админка не учитывается.</p>
        </div>
        <p class="adm-actions"><button class="btn btn-primary" type="submit">Сохранить</button></p>
        <div class="adm-status" role="status" aria-live="polite" hidden></div>
      </form>
      <label class="adm-check adm-stats-skip">
        <input type="checkbox" data-skip-me ${store().get('analytics') === false ? 'checked' : ''}>
        <span>Не учитывать мои визиты на этом устройстве <span class="adm-hint">(действует сразу, только в этом браузере; то же, что выключить статистику в настройках сайта)</span></span>
      </label>
    </section>`;
}

export function mountStatsCard(ctx) {
  const form = ctx.body.querySelector('[data-stats-form]');
  if (!form) return;
  const panel = form.querySelector('.adm-status');
  const input = form.querySelector('[name="goatcounter"]');
  ctx.body.querySelector('[data-skip-me]').addEventListener('change', (event) => {
    store().set('analytics', !event.target.checked);
    store().flush();
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const code = parseGoatCounterCode(input.value);
    if (code === null) {
      panel.hidden = false;
      panel.dataset.kind = 'error';
      panel.textContent = 'Не похоже на код GoatCounter: латиница, цифры и дефис, например freydr (или адрес панели freydr.goatcounter.com).';
      return;
    }
    const result = await runPublish(ctx, {
      message: code ? `Статистика: код GoatCounter «${code}»` : 'Статистика выключена',
      apply: ({ files }) => {
        const site = JSON.parse(files.get(SITE_PATH));
        site.analytics = { ...(site.analytics ?? {}), goatcounter: code };
        files.set(SITE_PATH, toJsonFile(site));
      },
    }, panel);
    if (result) {
      input.value = code;
      ctx.body.querySelector('[data-stats-state]').innerHTML = String(stateLine(code));
    }
  });
}
