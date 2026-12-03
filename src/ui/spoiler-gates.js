/**
 * Спойлеры по прогрессу чтения: ||sp:45|…|| в текстах и unlockChapter у блоков анкет и статей.
 *
 * Пока читатель не дочитал нужную главу, вместо текста — плашка «Скрыто до Главы 45»
 * (нажать — открыть сейчас). Дочитал — текст открыт сам. Защиту можно выключить в настройках.
 *
 * Разметка (её выдают renderInline и страницы):
 *   <span|div class="spoiler-gate" data-unlock="45" [data-gate-group="…"] [data-static]>
 *     <span|div class="spoiler-gate-content">…</span|div>
 *   </span|div>
 * data-static — внутри ссылки или карточки: плашка без кнопки (вложенная кнопка недопустима).
 * data-gate-group — несколько частей одного блока (название и описание способности) открываются вместе.
 */
import { getJSON } from '../core/data.js';
import { store } from '../core/store.js';
import { escapeHtml } from '../lib/markdown.js';
import { gateState } from '../lib/spoilers.js';
import { icons } from './icons.js';

const SELECTOR = '.spoiler-gate';
let book = null;

export const spoilerGuardEnabled = () => store().get('spoilerGuard') !== false;

export function setSpoilerGuard(enabled) {
  store().set('spoilerGuard', Boolean(enabled));
  store().flush();
  refreshAll({ reset: true });
}

function state(gate) {
  const result = gateState(gate.dataset.unlock, book, store().get('progress'), { enabled: spoilerGuardEnabled() });
  // Оглавление ещё не загрузилось (нет сети) — прячем с общей подписью, чтобы не раскрыть лишнего
  if (!book && spoilerGuardEnabled()) return { locked: true, label: `Скрыто до главы ${gate.dataset.unlock}` };
  return result;
}

function apply(gate) {
  if (gate.dataset.gated === 'forced') return;
  const { locked, label } = state(gate);
  const content = gate.querySelector(':scope > .spoiler-gate-content');
  let lock = gate.querySelector(':scope > .spoiler-lock');
  if (!locked) {
    lock?.remove();
    if (content) content.hidden = false;
    gate.dataset.gated = 'open';
    return;
  }
  if (!lock) {
    const isStatic = gate.hasAttribute('data-static');
    lock = document.createElement(isStatic ? 'span' : 'button');
    lock.className = `spoiler-lock${isStatic ? ' is-static' : ''}`;
    if (!isStatic) lock.type = 'button';
    gate.prepend(lock);
  }
  // Пробел внутри подсказки: между flex-элементами он не виден, но без него текст кнопки — «Главы 69открыть»
  const hint = lock.tagName === 'BUTTON' ? '<span class="spoiler-lock-hint"> открыть</span>' : '';
  lock.innerHTML = `${icons.lock}<span class="spoiler-lock-label">${escapeHtml(label)}</span>${hint}`;
  // Имя кнопки начинается с видимого текста (WCAG 2.5.3): голосом её зовут тем, что видно на экране
  if (lock.tagName === 'BUTTON') lock.setAttribute('aria-label', `${label} — открыть сейчас`);
  if (content) content.hidden = true;
  gate.dataset.gated = 'locked';
}

function applyWithin(node) {
  if (node.nodeType !== 1) return;
  if (node.matches(SELECTOR)) apply(node);
  node.querySelectorAll(SELECTOR).forEach(apply);
}

/** Перепроверить все плашки на странице (сменилась настройка или загрузилось оглавление). */
function refreshAll({ reset = false } = {}) {
  for (const gate of document.querySelectorAll(SELECTOR)) {
    if (reset && gate.dataset.gated === 'forced') delete gate.dataset.gated;
    apply(gate);
  }
}

function force(gate) {
  const group = gate.dataset.gateGroup;
  const gates = group ? document.querySelectorAll(`${SELECTOR}[data-gate-group="${CSS.escape(group)}"]`) : [gate];
  for (const item of gates) {
    item.dataset.gated = 'forced';
    item.querySelector(':scope > .spoiler-lock')?.remove();
    const content = item.querySelector(':scope > .spoiler-gate-content');
    if (content) content.hidden = false;
  }
  const content = gate.querySelector(':scope > .spoiler-gate-content');
  if (content) {
    content.tabIndex = -1;
    content.focus({ preventScroll: true });
  }
}

export function initSpoilerGates() {
  new MutationObserver((records) => {
    for (const record of records) record.addedNodes.forEach(applyWithin);
  }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('click', (event) => {
    const lock = event.target.closest?.('button.spoiler-lock');
    if (!lock) return;
    event.preventDefault();
    event.stopPropagation();
    force(lock.closest(SELECTOR));
  });
  // Оглавление нужно, чтобы понять, докуда дочитано; пока его нет — всё скрыто с общей подписью
  getJSON('book').then((data) => {
    book = data;
    refreshAll();
  }).catch(() => {});
  window.addEventListener('storage', (event) => {
    if (event.key === 'freydr:v2') refreshAll(); // прогресс изменился в другой вкладке
  });
}

/** Обёртка блока анкеты или статьи: скрыт до главы unlock (или как есть, если unlock не задан). */
export function gateBlock(unlock, content, { tag = 'div', group = '', isStatic = false } = {}) {
  if (unlock === undefined || unlock === null || unlock === '') return content;
  const attrs = `data-unlock="${escapeHtml(String(unlock))}"${group ? ` data-gate-group="${escapeHtml(group)}"` : ''}${isStatic ? ' data-static' : ''}`;
  const kind = tag === 'div' ? 'spoiler-gate spoiler-gate-block' : 'spoiler-gate';
  return `<${tag} class="${kind}" ${attrs}><${tag} class="spoiler-gate-content">${content}</${tag}></${tag}>`;
}
