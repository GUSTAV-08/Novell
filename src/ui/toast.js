/**
 * Короткие уведомления внизу экрана («Ссылка скопирована», «Нет подключения…»).
 * Область создаётся заранее (initToasts), чтобы экранные дикторы точно их озвучивали.
 */
let region = null;

export function initToasts() {
  if (region) return;
  region = document.createElement('div');
  region.className = 'toast-region';
  region.setAttribute('role', 'status');
  region.setAttribute('aria-live', 'polite');
  document.body.append(region);
}

export function toast(message, { timeout = 4200 } = {}) {
  initToasts();
  const item = document.createElement('p');
  item.className = 'toast';
  item.textContent = message;
  region.append(item);
  while (region.children.length > 2) region.firstElementChild.remove();
  setTimeout(() => {
    item.classList.add('is-leaving');
    setTimeout(() => item.remove(), 400);
  }, timeout);
}
