/**
 * Настройки: режим сайта, чтение без интернета, сброс прогресса, сведения о версии.
 */
import { getJSON } from '../core/data.js';
import { html, loadStyle, setTitle, plural, formatNumber } from '../core/dom.js';
import { store } from '../core/store.js';
import { offlineSupported, offlineStatus, saveForOffline, clearOffline } from '../core/offline.js';
import { getMode, setMode, getMotion, setMotion, systemReducesMotion } from '../ui/mode.js';
import { spoilerGuardEnabled, setSpoilerGuard } from '../ui/spoiler-gates.js';
import { isGoatCounterCode } from '../lib/analytics.js';

const MOTION = [
  { value: 'auto', title: 'Как в системе', text: 'Анимации выключаются, если в настройках устройства включено «Уменьшить движение».' },
  { value: 'on', title: 'Всегда', text: 'Анимации на сайте работают независимо от настроек устройства.' },
  { value: 'off', title: 'Выключены', text: 'Без движения: ни дракона, ни снега, ни плавных переходов.' },
];

const megabytes = (bytes) => `${(bytes / 1048576).toLocaleString('ru', { maximumFractionDigits: 1 })} МБ`;

/** Раздел «Чтение без интернета»: сколько глав на устройстве, скачать всё, удалить. */
async function mountOffline(section) {
  const summary = section.querySelector('[data-offline-summary]');
  const saveButton = section.querySelector('[data-offline-save]');
  const clearButton = section.querySelector('[data-offline-clear]');
  const progress = section.querySelector('progress');
  const status = section.querySelector('[data-offline-status]');
  if (!offlineSupported()) {
    summary.textContent = 'Этот браузер не умеет сохранять сайт для чтения без интернета. Попробуйте свежую версию Chrome, Safari, Firefox или Edge.';
    saveButton.hidden = true;
    clearButton.hidden = true;
    return;
  }
  async function refresh() {
    try {
      const info = await offlineStatus();
      const all = info.saved === info.chapters;
      summary.textContent = `На устройстве ${info.saved} из ${info.chapters} ${plural(info.chapters, ['главы', 'глав', 'глав'])}${info.usage ? ` · занято ${megabytes(info.usage)}` : ''}.`;
      saveButton.textContent = all ? 'Обновить сохранённую книгу' : 'Скачать всю книгу';
      clearButton.hidden = info.saved === 0;
    } catch {
      summary.textContent = 'Не удалось проверить сохранённые главы — нужен интернет для первой загрузки.';
    }
  }
  let busy = false;
  saveButton.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    // aria-disabled вместо disabled: фокус клавиатуры остаётся на кнопке
    saveButton.setAttribute('aria-disabled', 'true');
    clearButton.hidden = true;
    progress.hidden = false;
    progress.value = 0;
    status.textContent = 'Сохраняем книгу, анкеты героев и Кодекс…';
    try {
      const { total, failed } = await saveForOffline({
        onProgress: (done, all) => {
          progress.max = all;
          progress.value = done;
        },
      });
      status.textContent = failed
        ? `Сохранено ${total - failed} из ${total} файлов. Остальные не скачались — проверьте связь и нажмите ещё раз.`
        : 'Готово: книга, анкеты и Кодекс доступны без интернета. Иллюстрации сохраняются по мере просмотра.';
    } catch {
      status.textContent = 'Не получилось: для скачивания нужен интернет. Попробуйте ещё раз, когда появится связь.';
    }
    progress.hidden = true;
    saveButton.removeAttribute('aria-disabled');
    busy = false;
    refresh();
  });
  clearButton.addEventListener('click', async () => {
    if (busy) return;
    // eslint-disable-next-line no-alert
    if (!window.confirm('Удалить сохранённые главы, статьи и иллюстрации с этого устройства? Прогресс чтения останется.')) return;
    await clearOffline();
    status.textContent = 'Сохранённые главы удалены. Сайт по-прежнему откроется без сети, а главы снова сохранятся при чтении.';
    refresh();
  });
  await refresh();
}

const MODES = [
  {
    value: 'standard',
    title: 'Стандарт',
    text: 'Горы, туман, снег и пролетающий дракон, иллюстрации в полном качестве.',
  },
  {
    value: 'lite',
    title: 'Лайт',
    text: 'Без фоновых эффектов, анимаций и веб-шрифтов, картинки меньшего размера. Быстрее на слабых телефонах и экономит трафик.',
  },
];

export async function mount(root) {
  const [build, site] = await Promise.all([getJSON('build'), getJSON('site'), loadStyle('src/styles/views/settings.css')]);
  setTitle('Настройки');
  const mode = getMode();
  const counts = build.counts ?? {};
  root.innerHTML = String(html`
    <div class="page page-narrow">
      <header class="page-head">
        <h1 tabindex="-1">Настройки</h1>
        <p>Сохраняются в этом браузере.</p>
      </header>

      <section class="settings-group" aria-labelledby="mode-title">
        <h2 id="mode-title">Режим сайта</h2>
        <div class="choice-group" role="radiogroup" aria-labelledby="mode-title">
          ${MODES.map((m) => html`
            <label class="choice">
              <input type="radio" name="mode" value="${m.value}" ${m.value === mode ? 'checked' : ''}>
              <span class="choice-title">${m.title}</span>
              <span class="choice-text">${m.text}</span>
            </label>`)}
        </div>
      </section>

      <section class="settings-group" aria-labelledby="motion-title">
        <h2 id="motion-title">Анимации</h2>
        <p>Пролёт дракона, снег и туман, поворот эмблемы и плавные переходы (в режиме «Стандарт»).</p>
        <div class="choice-group" role="radiogroup" aria-labelledby="motion-title">
          ${MOTION.map((m) => html`
            <label class="choice">
              <input type="radio" name="motion" value="${m.value}" ${m.value === getMotion() ? 'checked' : ''}>
              <span class="choice-title">${m.title}</span>
              <span class="choice-text">${m.text}</span>
            </label>`)}
        </div>
        ${systemReducesMotion() ? html`<p class="settings-note settings-accent">На этом устройстве в системе включено «Уменьшить движение» (в Windows — выключены «Эффекты анимации»), поэтому в варианте «Как в системе» дракон не летает. Выберите «Всегда», чтобы включить анимации на сайте.</p>` : ''}
      </section>

      <section class="settings-group settings-offline" aria-labelledby="offline-title">
        <h2 id="offline-title">Чтение без интернета</h2>
        <p>Открытые главы и страницы сохраняются на устройстве сами — в дороге и в метро их можно перечитать без сети. Чтобы взять с собой всю книгу, скачайте её заранее: это только текст, несколько мегабайт.</p>
        <p class="settings-note" data-offline-summary>Проверяем, что уже сохранено…</p>
        <p class="settings-actions">
          <button class="btn btn-primary" type="button" data-offline-save>Скачать всю книгу</button>
          <button class="btn" type="button" data-offline-clear hidden>Удалить сохранённое</button>
        </p>
        <progress class="settings-progress" max="1" value="0" hidden aria-label="Сохранение книги"></progress>
        <p class="settings-status" data-offline-status role="status" aria-live="polite"></p>
      </section>

      <section class="settings-group" aria-labelledby="spoilers-title">
        <h2 id="spoilers-title">Спойлеры</h2>
        <label class="switch-row">
          <input type="checkbox" class="switch" data-spoiler-guard ${spoilerGuardEnabled() ? 'checked' : ''}>
          <span><span class="choice-title">Защита от спойлеров по прогрессу</span>
          <span class="choice-text">Факты из ещё не прочитанных глав в анкетах героев и Кодексе скрыты под плашкой «Скрыто до Главы N» и открываются сами, когда вы дочитаете эту главу. Выключите, если перечитываете книгу и хотите видеть всё сразу.</span></span>
        </label>
      </section>

      <section class="settings-group" aria-labelledby="reading-title">
        <h2 id="reading-title">Чтение</h2>
        <p>Шрифт, размер текста и тема страницы настраиваются прямо в читалке. Место, где вы остановились, запоминается в каждой главе.</p>
        <p>Сохранённые места и цитаты — в разделе <a href="#/bookmarks">«Мои закладки»</a>.</p>
        <p><button class="btn" type="button" data-reset-progress>Сбросить прогресс чтения</button></p>
        <p class="settings-status" data-progress-status role="status" aria-live="polite"></p>
      </section>

      ${isGoatCounterCode(site?.analytics?.goatcounter) ? html`
      <section class="settings-group" aria-labelledby="stats-title">
        <h2 id="stats-title">Статистика</h2>
        <label class="switch-row">
          <input type="checkbox" class="switch" data-analytics ${store().get('analytics') !== false ? 'checked' : ''}>
          <span><span class="choice-title">Анонимная статистика посещений</span>
          <span class="choice-text">Автор видит, сколько раз открывали страницы и скачивали книгу, — без cookie и без сведений о вас (сервис GoatCounter). Выключите, и визиты с этого устройства не будут учитываться.</span></span>
        </label>
      </section>` : ''}

      <section class="settings-group" aria-labelledby="about-title">
        <h2 id="about-title">О сайте</h2>
        <p>${counts.chapters ?? 0} ${plural(counts.chapters ?? 0, ['глава', 'главы', 'глав'])} (${formatNumber(counts.words ?? 0)} слов), ${counts.characters ?? 0} ${plural(counts.characters ?? 0, ['персонаж', 'персонажа', 'персонажей'])}, ${counts.articles ?? 0} ${plural(counts.articles ?? 0, ['статья', 'статьи', 'статей'])} в Кодексе.</p>
        <p class="settings-note">Версия контента: ${build.version}</p>
      </section>
    </div>`);

  for (const input of root.querySelectorAll('input[name="mode"]')) {
    input.addEventListener('change', () => setMode(input.value));
  }
  for (const input of root.querySelectorAll('input[name="motion"]')) {
    input.addEventListener('change', () => setMotion(input.value));
  }
  root.querySelector('[data-spoiler-guard]').addEventListener('change', (event) => setSpoilerGuard(event.target.checked));
  root.querySelector('[data-analytics]')?.addEventListener('change', (event) => {
    store().set('analytics', event.target.checked);
    store().flush();
  });
  mountOffline(root.querySelector('.settings-offline'));
  const status = root.querySelector('[data-progress-status]');
  root.querySelector('[data-reset-progress]').addEventListener('click', () => {
    // eslint-disable-next-line no-alert
    if (!window.confirm('Сбросить прогресс чтения во всех главах? Это нельзя отменить.')) return;
    store().reset('progress');
    store().flush();
    status.textContent = 'Прогресс чтения сброшен.';
  });
}
