/**
 * Небольшие помощники для DOM: шаблоны с автоматическим экранированием,
 * ленивые стили страниц, заголовок вкладки.
 */
import { escapeHtml } from '../lib/markdown.js';

class SafeHtml {
  constructor(value) {
    this.value = value;
  }

  toString() {
    return this.value;
  }
}

/** Вставка готовой HTML-строки без экранирования (только для своего, доверенного HTML). */
export const raw = (value) => new SafeHtml(String(value ?? ''));

function stringify(value) {
  if (value === null || value === undefined || value === false) return '';
  if (value instanceof SafeHtml) return value.value;
  if (Array.isArray(value)) return value.map(stringify).join('');
  return escapeHtml(value);
}

/** html`<p>${text}</p>` — все подставленные значения экранируются. */
export function html(strings, ...values) {
  let out = strings[0];
  values.forEach((value, i) => {
    out += stringify(value) + strings[i + 1];
  });
  return new SafeHtml(out);
}

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const styles = new Map();

/** Подключает CSS страницы один раз и ждёт загрузки (без мигания неоформленного контента). */
export function loadStyle(href) {
  if (!styles.has(href)) {
    styles.set(href, new Promise((resolve) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.onload = resolve;
      link.onerror = resolve;
      document.head.append(link);
    }));
  }
  return styles.get(href);
}

export function setTitle(...parts) {
  document.title = [...parts.filter(Boolean), 'Хроники Фрейдра'].join(' — ');
}

/** Склонение: plural(5, ['глава', 'главы', 'глав']) → «глав». */
export function plural(n, [one, few, many]) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

export const formatNumber = (n) => n.toLocaleString('ru-RU');
