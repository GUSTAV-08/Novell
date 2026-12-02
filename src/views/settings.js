/**
 * Настройки: режим сайта, сброс прогресса, сведения о версии.
 */
import { getJSON } from '../core/data.js';
import { html, loadStyle, setTitle, plural, formatNumber } from '../core/dom.js';
import { store } from '../core/store.js';
import { getMode, setMode } from '../ui/mode.js';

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
  const [build] = await Promise.all([getJSON('build'), loadStyle('src/styles/views/settings.css')]);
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
        <p class="settings-note">Если в системе включено «Уменьшить движение», анимации отключаются в любом режиме.</p>
      </section>

      <section class="settings-group" aria-labelledby="reading-title">
        <h2 id="reading-title">Чтение</h2>
        <p>Шрифт, размер текста и тема страницы настраиваются прямо в читалке. Место, где вы остановились, запоминается в каждой главе.</p>
        <p><button class="btn" type="button" data-reset-progress>Сбросить прогресс чтения</button></p>
        <p class="settings-status" role="status" aria-live="polite"></p>
      </section>

      <section class="settings-group" aria-labelledby="about-title">
        <h2 id="about-title">О сайте</h2>
        <p>${counts.chapters ?? 0} ${plural(counts.chapters ?? 0, ['глава', 'главы', 'глав'])} (${formatNumber(counts.words ?? 0)} слов), ${counts.characters ?? 0} ${plural(counts.characters ?? 0, ['персонаж', 'персонажа', 'персонажей'])}, ${counts.articles ?? 0} ${plural(counts.articles ?? 0, ['статья', 'статьи', 'статей'])} в Кодексе.</p>
        <p class="settings-note">Версия контента: ${build.version}</p>
      </section>
    </div>`);

  for (const input of root.querySelectorAll('input[name="mode"]')) {
    input.addEventListener('change', () => setMode(input.value));
  }
  const status = root.querySelector('.settings-status');
  root.querySelector('[data-reset-progress]').addEventListener('click', () => {
    // eslint-disable-next-line no-alert
    if (!window.confirm('Сбросить прогресс чтения во всех главах? Это нельзя отменить.')) return;
    store().reset('progress');
    store().flush();
    status.textContent = 'Прогресс чтения сброшен.';
  });
}
