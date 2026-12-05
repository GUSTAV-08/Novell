/**
 * Иконки и орнаменты — inline SVG (руны рисуем сами: в системных шрифтах телефонов их часто нет).
 */

const icon = (body) =>
  `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const icons = {
  read: icon('<path d="M3 5.5c2.6-.9 5.6-.8 9 1 3.4-1.8 6.4-1.9 9-1V19c-2.6-.9-5.6-.8-9 1-3.4-1.8-6.4-1.9-9-1z"/><path d="M12 6.5V20"/>'),
  characters: icon('<path d="M5 19.5V12a7 7 0 0 1 14 0v7.5"/><path d="M5 12h14"/><path d="M12 12v6.5"/><path d="M8 15.5h2.2"/><path d="M13.8 15.5H16"/>'),
  codex: icon('<path d="M6.5 20.5V10a5.5 5.5 0 0 1 11 0v10.5z"/><path d="M4.5 20.5h15"/><path d="M12 8.5v8"/><path d="m12 11 2.4-2"/><path d="m12 14-2.4-2"/>'),
  map: icon('<path d="m3.5 6.5 5.5-2 6 2 5.5-2v13l-5.5 2-6-2-5.5 2z"/><path d="M9 4.5v13"/><path d="M15 6.5v13"/>'),
  gallery: icon('<rect x="3.5" y="4.5" width="17" height="15" rx="1"/><path d="m3.5 16 5-5 4 4 2.5-2.5 5.5 5.5"/><circle cx="16" cy="9" r="1.5"/>'),
  search: icon('<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>'),
  settings: icon('<path d="M4 7h9"/><path d="M17 7h3"/><circle cx="15" cy="7" r="2"/><path d="M4 17h3"/><path d="M11 17h9"/><circle cx="9" cy="17" r="2"/>'),
  close: icon('<path d="M6 6l12 12M18 6 6 18"/>'),
  back: icon('<path d="m15 5-7 7 7 7"/>'),
  forward: icon('<path d="m9 5 7 7-7 7"/>'),
  list: icon('<path d="M8 6h12M8 12h12M8 18h12"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>'),
  check: icon('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  share: icon('<path d="M12 14.5V3.5"/><path d="m8 7.5 4-4 4 4"/><path d="M8.5 10.5H6v10h12v-10h-2.5"/>'),
  bookmark: icon('<path d="M7 4.5h10v15l-5-3.6-5 3.6z"/>'),
  quote: icon('<path d="M10 8.5c-2.8.5-4.5 2.6-4.5 5.6V17H10v-4.3H7.7c.1-1.4 1-2.4 2.3-2.8z"/><path d="M18.5 8.5c-2.8.5-4.5 2.6-4.5 5.6V17h4.5v-4.3h-2.3c.1-1.4 1-2.4 2.3-2.8z"/>'),
  sound: icon('<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="M15.5 9a4.5 4.5 0 0 1 0 6"/><path d="M18 6.5a8 8 0 0 1 0 11"/>'),
  soundOff: icon('<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>'),
  download: icon('<path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M5 19.5h14"/>'),
  comment: icon('<path d="M4.5 5.5h15v10h-8l-4 3.5v-3.5h-3z"/>'),
  telegram: icon('<path d="M21.5 4 2.5 11.3l6.8 2.5 2.4 6.7 3.6-4.4 4.7 3.4z"/><path d="m9.3 13.8 12.2-9.8"/>'),
  rss: icon('<path d="M5 5a14 14 0 0 1 14 14"/><path d="M5 11a8 8 0 0 1 8 8"/><circle cx="6" cy="18" r="1.2" fill="currentColor"/>'),
  lock: icon('<rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  offline: icon('<path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M5 19.5h14"/>'),
  clock: icon('<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>'),
};

/** Знак проекта: компас из рун (вегвизир). */
export const emblem = `<svg class="emblem" viewBox="0 0 64 64" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
  <circle cx="32" cy="32" r="29.5" stroke-width="1" stroke-dasharray="1.2 3.2"/>
  <circle cx="32" cy="32" r="24" stroke-width="1.4"/>
  <path stroke-width="1.6" d="M32 11v42M11 32h42M17.2 17.2l29.6 29.6M46.8 17.2 17.2 46.8"/>
  <path stroke-width="1.6" d="M27.5 15.5 32 11l4.5 4.5M27.5 48.5 32 53l4.5-4.5M15.5 27.5 11 32l4.5 4.5M48.5 27.5 53 32l-4.5 4.5"/>
  <path stroke-width="1.3" d="m19 23 4-4M45 41l-4 4M41 19l4 4M23 45l-4-4"/>
  <circle cx="32" cy="32" r="3.6" fill="currentColor" stroke="none"/>
</svg>`;

/** Руна ᛟ (одал — «наследие, родная земля») для разделителей. */
export const othala = '<svg class="rune" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l5 6.2L7.2 21M12 3 7 9.2 16.8 21"/></svg>';

/** Разделитель: две золотые линии и руна посередине. */
export const divider = (extraClass = '') => `<div class="divider ${extraClass}" role="presentation"><span></span>${othala}<span></span></div>`;
