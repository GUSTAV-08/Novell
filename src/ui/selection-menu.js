/**
 * Меню выделенного текста в читалке: «В закладки» и «Карточка-цитата».
 * На телефоне меню встаёт под выделением (над ним — системное меню «Копировать»).
 */
import { icons } from './icons.js';

// Сенсорный экран: системное меню «Копировать» встаёт над выделением, наше — под ним
const coarse = () => matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;

/**
 * @param {HTMLElement} container — текст главы
 * @param {{ onBookmark: (s: {text: string, p: number}) => void, onQuote: (s: {text: string, p: number}) => void }} handlers
 * @returns {() => void} снять меню
 */
export function attachSelectionMenu(container, { onBookmark, onQuote }) {
  const menu = document.createElement('div');
  menu.className = 'sel-menu';
  menu.setAttribute('role', 'toolbar');
  menu.setAttribute('aria-label', 'Выделенный текст');
  menu.hidden = true;
  menu.innerHTML = `
    <button type="button" data-act="bookmark">${icons.bookmark}<span>В закладки</span></button>
    <button type="button" data-act="quote">${icons.quote}<span>Карточка-цитата</span></button>`;
  // Внутри <main>: меню — часть страницы для экранных дикторов (положение всё равно фиксированное)
  (container.closest('main') ?? document.body).append(menu);

  let current = null;
  let pressing = false;
  let timer = 0;

  function selectionInside() {
    const selection = document.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
    const range = selection.getRangeAt(0);
    if (!container.contains(range.commonAncestorContainer)) return null;
    const text = selection.toString().replace(/\s+/g, ' ').trim();
    if (text.length < 2) return null;
    const start = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    const paragraph = start?.closest('[data-i]') ?? range.commonAncestorContainer.parentElement?.closest?.('[data-i]');
    return { range, text, p: Number(paragraph?.dataset.i ?? 0) };
  }

  function hide() {
    menu.hidden = true;
    current = null;
  }

  function place() {
    if (pressing) return; // нажимают кнопку меню — выделение могло уже сняться, но цитата у нас
    const found = selectionInside();
    if (!found) {
      hide();
      return;
    }
    current = found;
    const rect = found.range.getBoundingClientRect();
    menu.hidden = false;
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    let top = coarse() ? rect.bottom + 14 : rect.top - height - 10;
    if (top < 8) top = rect.bottom + 10;
    if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 10);
    // Выделение ушло за край экрана при прокрутке — меню остаётся на виду у края
    top = Math.min(Math.max(8, top), window.innerHeight - height - 8);
    const left = Math.min(Math.max(8, rect.left + rect.width / 2 - width / 2), window.innerWidth - width - 8);
    menu.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }

  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(place, 120);
  };
  const onScroll = () => {
    if (!menu.hidden) place();
  };
  const onKey = (event) => {
    if (event.key === 'Escape' && !menu.hidden) hide();
  };

  // Нажатие на меню не должно снимать выделение (особенно на телефоне)
  menu.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    pressing = true;
  });
  menu.addEventListener('click', (event) => {
    pressing = false;
    const action = event.target.closest('[data-act]')?.dataset.act;
    const found = current ?? selectionInside();
    if (!action || !found) return;
    const payload = { text: found.text, p: found.p };
    document.getSelection()?.removeAllRanges();
    hide();
    if (action === 'bookmark') onBookmark(payload);
    else onQuote(payload);
  });
  const release = () => {
    pressing = false;
  };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  document.addEventListener('selectionchange', schedule);
  window.addEventListener('scroll', onScroll, { passive: true });
  document.addEventListener('keydown', onKey);

  return () => {
    clearTimeout(timer);
    document.removeEventListener('selectionchange', schedule);
    window.removeEventListener('scroll', onScroll);
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('pointerup', release);
    window.removeEventListener('pointercancel', release);
    menu.remove();
  };
}
