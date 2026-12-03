/**
 * Админка, главная: блок «Telegram» — канал книги (коммит в content/site.json → telegram): у читателей
 * появляется «Подписаться», а с ботом (секрет TELEGRAM_BOT_TOKEN в GitHub) новые главы анонсируются сами.
 */
import { html } from '../core/dom.js';
import { parseTelegramChannel, telegramUrl } from '../lib/social.js';
import { toJsonFile } from './authoring.js';
import { runPublish } from './ui.js';

const SITE_PATH = 'content/site.json';

function rawChannel(ctx) {
  try {
    const value = JSON.parse(ctx.ws.files.get(SITE_PATH))?.telegram;
    return typeof value === 'string' ? value : '';
  } catch {
    return '';
  }
}

function stateLine(name) {
  return name
    ? html`✓ Канал: <a href="${telegramUrl(name)}" target="_blank" rel="noopener">t.me/${name} ↗</a> — у читателей есть «Подписаться» на главной, в оглавлении и в конце последней вышедшей главы.`
    : html`Канал не задан — читатели могут подписаться только на RSS.`;
}

export function telegramCard(ctx) {
  const raw = rawChannel(ctx);
  const webUrl = ctx.client.webUrl;
  return html`
    <section class="adm-card adm-telegram" aria-labelledby="adm-telegram-title">
      <h2 id="adm-telegram-title">Telegram</h2>
      <p data-telegram-state>${stateLine(parseTelegramChannel(raw))}</p>
      <form class="adm-form" data-telegram-form novalidate>
        <div class="adm-field">
          <label class="adm-label" for="adm-telegram-channel">Канал</label>
          <input class="field" id="adm-telegram-channel" name="channel" spellcheck="false" autocomplete="off" placeholder="например, @freydr_chronicles" aria-describedby="adm-telegram-hint" value="${raw}">
          <p class="adm-hint" id="adm-telegram-hint">Можно вставить @имя, t.me/имя или полную ссылку. Канал должен быть открытым — с публичной ссылкой. Пустое поле — убрать канал с сайта.</p>
        </div>
        <p class="adm-actions"><button class="btn btn-primary" type="submit">Сохранить</button></p>
        <div class="adm-status" role="status" aria-live="polite" hidden></div>
      </form>
      <h3>Анонсы новых глав</h3>
      <ol class="adm-steps">
        <li>В Telegram откройте <a href="https://t.me/BotFather" target="_blank" rel="noopener">@BotFather ↗</a>, отправьте <code>/newbot</code> и придумайте боту имя — в ответ придёт токен вида <code>123456789:AA…</code>.</li>
        <li>Добавьте бота в администраторы канала с правом публиковать сообщения.</li>
        <li>Сохраните токен в GitHub: <a href="${webUrl}/settings/secrets/actions/new" target="_blank" rel="noopener">новый секрет Actions ↗</a> с именем <code>TELEGRAM_BOT_TOKEN</code>. Больше токен никуда не вставляйте — он даёт полный доступ к боту.</li>
        <li>Проверьте: <a href="${webUrl}/actions/workflows/site.yml" target="_blank" rel="noopener">Actions → «Сайт» ↗</a> → Run workflow → отметьте «Проверочное сообщение в Telegram» — бот напишет в канал (его увидят подписчики; сообщение можно удалить). Итог — в отчёте запуска.</li>
      </ol>
      <p class="adm-hint">После выкладки каждой новой главы бот опубликует анонс: название, отрывок без спойлеров и ссылку. Черновики и запланированные главы не анонсируются, пока не выйдут, — пробную главу можно сохранить черновиком. Уже вышедшие главы бот не повторяет. Анонсы уходят, только когда сайт выкладывается через GitHub Actions (блок «Выкладка сайта»). Закрытый канал без публичной ссылки: оставьте поле «Канал» пустым и задайте <a href="${webUrl}/settings/variables/actions/new" target="_blank" rel="noopener">переменную Actions ↗</a> <code>TELEGRAM_CHAT_ID</code> — id канала вида <code>-100…</code>.</p>
    </section>`;
}

export function mountTelegramCard(ctx) {
  const form = ctx.body.querySelector('[data-telegram-form]');
  if (!form) return;
  const panel = form.querySelector('.adm-status');
  const input = form.querySelector('[name="channel"]');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = parseTelegramChannel(input.value);
    if (name === null) {
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      panel.hidden = false;
      panel.dataset.kind = 'error';
      panel.textContent = 'Не похоже на открытый канал: нужна ссылка вида https://t.me/имя или @имя (5–32 знака: латиница, цифры и «_», в начале — буква). Ссылки-приглашения t.me/+… ведут в закрытый канал — у него нет публичной ссылки для читателей.';
      return;
    }
    input.removeAttribute('aria-invalid');
    const value = name ? telegramUrl(name) : '';
    const result = await runPublish(ctx, {
      message: name ? `Telegram: канал t.me/${name}` : 'Telegram: канал убран',
      apply: ({ files }) => {
        const site = JSON.parse(files.get(SITE_PATH));
        site.telegram = value;
        files.set(SITE_PATH, toJsonFile(site));
      },
    }, panel);
    if (result) {
      input.value = value;
      ctx.body.querySelector('[data-telegram-state]').innerHTML = String(stateLine(name));
    }
  });
}
