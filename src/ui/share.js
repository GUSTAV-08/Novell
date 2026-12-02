/**
 * Кнопка «Поделиться» ([data-share] в любом месте страницы): системное меню телефона,
 * а где его нет — копирование ссылки. Ссылка ведёт на страницу-превью (см. src/lib/share.js),
 * поэтому в соцсетях и мессенджерах появляется карточка с картинкой и описанием.
 */
import { shareUrl } from '../lib/share.js';
import { toast } from './toast.js';

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = Object.assign(document.createElement('textarea'), { value: text, readOnly: true });
    area.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

export async function shareCurrent({ title = document.title, text = '' } = {}) {
  const url = shareUrl(location.href, location.hash);
  if (navigator.share) {
    try {
      await navigator.share({ title, ...(text ? { text } : {}), url });
      return;
    } catch (error) {
      if (error?.name === 'AbortError') return; // читатель закрыл меню
    }
  }
  toast(await copy(url) ? 'Ссылка скопирована — вставьте её в сообщение или пост.' : `Скопируйте ссылку: ${url}`);
}

export function initShare() {
  document.addEventListener('click', (event) => {
    const button = event.target.closest?.('[data-share]');
    if (!button) return;
    event.preventDefault();
    shareCurrent({ title: button.dataset.shareTitle || document.title });
  });
}
