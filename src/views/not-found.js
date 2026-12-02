import { html, raw, setTitle } from '../core/dom.js';
import { emblem } from '../ui/icons.js';

export async function mount(root, { path }) {
  setTitle('Страница не найдена');
  root.innerHTML = String(html`
    <div class="page">
      <div class="state">
        ${raw(emblem)}
        <h1 tabindex="-1">Такой страницы нет</h1>
        <p>Адрес ${path} никуда не ведёт. Возможно, ссылка устарела или в ней опечатка.</p>
        <a class="btn" href="#/">На главную</a>
      </div>
    </div>`);
}
