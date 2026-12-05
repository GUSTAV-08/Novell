/**
 * Админка, главная: блок «Поисковики» — коды подтверждения Google Search Console и Яндекс Вебмастера
 * (коммит в content/site.json → seo; мета-теги на главной сборка обновляет в том же коммите),
 * адрес sitemap.xml и как поисковики узнают о новых главах (IndexNow — без настройки).
 */
import { html } from '../core/dom.js';
import { parseVerification } from '../lib/social.js';
import { toJsonFile } from './authoring.js';
import { runPublish } from './ui.js';

const SITE_PATH = 'content/site.json';
const ENGINES = [
  { key: 'google', name: 'Google', genitive: 'Google', label: 'Google Search Console', meta: 'google-site-verification' },
  { key: 'yandex', name: 'Яндекс', genitive: 'Яндекса', label: 'Яндекс Вебмастер', meta: 'yandex-verification' },
];

function readSite(ctx) {
  try {
    const site = JSON.parse(ctx.ws.files.get(SITE_PATH));
    return site && typeof site === 'object' ? site : {};
  } catch {
    return {};
  }
}

const seoOf = (site) => (site.seo && typeof site.seo === 'object' && !Array.isArray(site.seo) ? site.seo : {});

/** Что лежит в site.json как есть (неверный код автор увидит в поле и исправит). */
const rawCode = (site, key) => (typeof seoOf(site)[key] === 'string' ? seoOf(site)[key] : '');

function stateLine(site) {
  return ENGINES.map(({ key, name }) => (parseVerification(rawCode(site, key)) ? `✓ ${name}: код на главной` : `${name}: сайт не подтверждён`)).join(' · ');
}

function commitMessage(codes) {
  const set = ENGINES.filter(({ key }) => codes[key]).map(({ genitive }) => genitive);
  if (!set.length) return 'Поисковики: коды подтверждения убраны';
  return set.length === 1 ? `Поисковики: код подтверждения ${set[0]}` : `Поисковики: коды подтверждения ${set.join(' и ')}`;
}

export function seoCard(ctx) {
  const site = readSite(ctx);
  const url = typeof site.url === 'string' && site.url ? site.url.replace(/\/?$/, '/') : '';
  return html`
    <section class="adm-card adm-seo" aria-labelledby="adm-seo-title">
      <h2 id="adm-seo-title">Поисковики</h2>
      <p data-seo-state>${stateLine(site)}</p>
      <p>Каждая вышедшая глава, анкета и статья Кодекса — отдельная страница с полным текстом, которую видят поисковики.${url ? html` Список всех страниц — <a class="adm-break" href="${url}sitemap.xml" target="_blank" rel="noopener">${url}sitemap.xml</a>.` : ''}</p>
      <p>Яндекс и Bing узнают о новых главах сами, сразу после выкладки (IndexNow), — настраивать ничего не нужно.</p>
      <form class="adm-form" data-seo-form novalidate>
        <div class="adm-field">
          <label class="adm-label" for="adm-seo-google">Google Search Console</label>
          <input class="field" id="adm-seo-google" name="google" spellcheck="false" autocomplete="off" placeholder="код или тег &lt;meta name=&quot;google-site-verification&quot; …&gt;" aria-describedby="adm-seo-google-hint" value="${rawCode(site, 'google')}">
          <p class="adm-hint" id="adm-seo-google-hint">В <a href="https://search.google.com/search-console" target="_blank" rel="noopener">Search Console ↗</a>: «Добавить ресурс» → «Префикс URL»${url ? html` <code class="adm-break">${url}</code>` : ''} → способ «Тег HTML». Вставьте тег сюда целиком, сохраните и через 1–3 минуты нажмите в Search Console «Подтвердить». Потом в разделе «Файлы Sitemap» отправьте <code>sitemap.xml</code>.</p>
        </div>
        <div class="adm-field">
          <label class="adm-label" for="adm-seo-yandex">Яндекс Вебмастер</label>
          <input class="field" id="adm-seo-yandex" name="yandex" spellcheck="false" autocomplete="off" placeholder="код или тег &lt;meta name=&quot;yandex-verification&quot; …&gt;" aria-describedby="adm-seo-yandex-hint" value="${rawCode(site, 'yandex')}">
          <p class="adm-hint" id="adm-seo-yandex-hint">Вебмастер принимает только сайты со своим доменом: адрес вида …github.io/Novell/ туда добавить нельзя, поэтому пока Яндекс получает новые главы через IndexNow. Когда появится свой домен: <a href="https://webmaster.yandex.ru/" target="_blank" rel="noopener">Вебмастер ↗</a> → «Добавить сайт» → способ «Мета-тег» — вставьте тег сюда.</p>
        </div>
        <p class="adm-actions"><button class="btn btn-primary" type="submit">Сохранить</button></p>
        <div class="adm-status" role="status" aria-live="polite" hidden></div>
      </form>
    </section>`;
}

export function mountSeoCard(ctx) {
  const form = ctx.body.querySelector('[data-seo-form]');
  if (!form) return;
  const panel = form.querySelector('.adm-status');
  const inputs = Object.fromEntries(ENGINES.map(({ key }) => [key, form.querySelector(`[name="${key}"]`)]));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const codes = {};
    for (const input of Object.values(inputs)) input.removeAttribute('aria-invalid');
    for (const { key, label, meta } of ENGINES) {
      const code = parseVerification(inputs[key].value);
      if (code === null) {
        inputs[key].setAttribute('aria-invalid', 'true');
        inputs[key].focus();
        panel.hidden = false;
        panel.dataset.kind = 'error';
        panel.textContent = `${label}: не похоже на код подтверждения. Вставьте код (латиница, цифры, «_» и «-») или весь тег <meta name="${meta}" content="…">.`;
        return;
      }
      codes[key] = code;
    }
    const result = await runPublish(ctx, {
      message: commitMessage(codes),
      apply: ({ files }) => {
        const site = JSON.parse(files.get(SITE_PATH));
        site.seo = { ...seoOf(site), ...codes };
        files.set(SITE_PATH, toJsonFile(site));
      },
    }, panel);
    if (result) {
      for (const { key } of ENGINES) inputs[key].value = codes[key];
      ctx.body.querySelector('[data-seo-state]').textContent = stateLine(readSite(ctx));
    }
  });
}
