/**
 * Глоссарий на лету: ссылка [[…]] в тексте главы открывает мини-карточку персонажа или статьи
 * Кодекса прямо поверх текста — читатель не теряет место. Полная статья — кнопкой в карточке.
 * (На страницах Кодекса и анкет ссылки — обычные переходы.)
 */
import { escapeHtml, renderInline } from '../lib/markdown.js';
import { glossaryCard } from '../lib/glossary.js';
import { imageTag } from '../core/images.js';
import { dangerHtml } from './danger.js';
import { gateBlock } from './spoiler-gates.js';
import { icons } from './icons.js';

const narrow = () => window.matchMedia('(max-width: 40rem)').matches;

/**
 * @param {HTMLElement} container — текст главы
 * @param {{ characters: object[], codex: object }} data — индексы (data/characters.json, data/codex.json)
 * @returns {() => void} снять обработчики
 */
export function attachGlossary(container, data) {
  let pop = null;
  let opener = null;

  function close({ restoreFocus = true } = {}) {
    if (!pop) return;
    pop.remove();
    pop = null;
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    if (restoreFocus) opener?.focus({ preventScroll: true });
    opener?.setAttribute('aria-expanded', 'false');
    opener = null;
  }

  function onOutside(event) {
    if (pop && !pop.contains(event.target) && event.target !== opener) close({ restoreFocus: false });
  }

  function onKey(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  }

  const onResize = () => close({ restoreFocus: false });

  function position(link) {
    if (narrow()) {
      pop.classList.add('is-sheet');
      return;
    }
    const rect = link.getBoundingClientRect();
    const width = pop.offsetWidth;
    const height = pop.offsetHeight;
    const below = rect.bottom + 10;
    const top = below + height < window.innerHeight - 12 ? below : Math.max(12, rect.top - height - 10);
    const left = Math.min(Math.max(12, rect.left + rect.width / 2 - width / 2), window.innerWidth - width - 12);
    pop.style.top = `${Math.round(top + window.scrollY)}px`;
    pop.style.left = `${Math.round(left + window.scrollX)}px`;
  }

  function open(link) {
    const card = glossaryCard(link.getAttribute('href'), data);
    if (!card) return false;
    close({ restoreFocus: false });
    opener = link;
    const id = `glossary-${Date.now().toString(36)}`;
    const text = card.text ? renderInline(card.text) : '';
    pop = document.createElement('div');
    pop.className = `glossary-pop is-${card.type}`;
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-labelledby', id);
    pop.innerHTML = `
      ${card.image ? `<span class="glossary-art">${imageTag(card.image, { alt: '', sizes: '6rem', className: '' })}</span>` : ''}
      <div class="glossary-body">
        <p class="glossary-kicker">${escapeHtml(card.kicker)}</p>
        <p class="glossary-title" id="${id}" tabindex="-1">${escapeHtml(card.title)}</p>
        ${card.danger ? `<p class="glossary-danger">${dangerHtml(card.danger)}</p>` : ''}
        ${text ? `<div class="glossary-text">${gateBlock(card.unlockChapter, `<p>${text}</p>`)}</div>` : ''}
        <p class="glossary-actions"><a class="btn btn-small" href="${escapeHtml(card.href)}">${card.type === 'character' ? 'Открыть анкету' : 'Открыть полную статью'}</a></p>
      </div>
      <button class="icon-button glossary-close" type="button" aria-label="Закрыть">${icons.close}</button>`;
    document.body.append(pop);
    position(link);
    link.setAttribute('aria-expanded', 'true');
    pop.querySelector('.glossary-close').addEventListener('click', () => close());
    pop.querySelector('.glossary-actions a').addEventListener('click', () => close({ restoreFocus: false }));
    pop.querySelector('.glossary-title').focus({ preventScroll: true });
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return true;
  }

  function onClick(event) {
    const link = event.target.closest('a.md-link');
    if (!link || !container.contains(link)) return;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (open(link)) event.preventDefault();
  }

  // Ссылки подсказывают экранному диктору, что откроется карточка
  for (const link of container.querySelectorAll('a.md-link')) {
    link.setAttribute('aria-haspopup', 'dialog');
    link.setAttribute('aria-expanded', 'false');
  }
  container.addEventListener('click', onClick);
  return () => {
    close({ restoreFocus: false });
    container.removeEventListener('click', onClick);
  };
}
