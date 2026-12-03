/**
 * Общие детали интерфейса админки: поля форм, предпросмотр текста, панель публикации,
 * автосохранение черновиков формы в браузере.
 */
import { html, raw, plural } from '../core/dom.js';
import { parseBlocks, renderBlocks, escapeHtml } from '../lib/markdown.js';
import { createLinkResolver } from '../lib/links.js';
import { countWords } from '../lib/content.js';
import { normalizeRef } from '../lib/spoilers.js';
import { publish, ValidationError } from './workspace.js';

let uid = 0;
const nextId = (name) => `adm-${name.replace(/[^a-z0-9]/gi, '-')}-${(uid += 1)}`;

/* ---------------- Поля ---------------- */

export function input({ name, label, value = '', hint = '', type = 'text', attrs = '', list = '' }) {
  const id = nextId(name);
  return html`
    <div class="adm-field">
      <label class="adm-label" for="${id}">${label}</label>
      <input class="field" id="${id}" name="${name}" type="${type}" value="${value ?? ''}" ${raw(attrs)}${list ? raw(` list="${escapeHtml(list)}"`) : ''}>
      ${hint ? html`<p class="adm-hint">${hint}</p>` : ''}
    </div>`;
}

export function textarea({ name, label, value = '', hint = '', rows = 4, attrs = '' }) {
  const id = nextId(name);
  return html`
    <div class="adm-field">
      <label class="adm-label" for="${id}">${label}</label>
      <textarea class="field adm-textarea" id="${id}" name="${name}" rows="${rows}" ${raw(attrs)}>${value ?? ''}</textarea>
      ${hint ? html`<p class="adm-hint">${hint}</p>` : ''}
    </div>`;
}

export function select({ name, label, value = '', options, hint = '', attrs = '' }) {
  const id = nextId(name);
  return html`
    <div class="adm-field">
      <label class="adm-label" for="${id}">${label}</label>
      <select class="field" id="${id}" name="${name}" ${raw(attrs)}>
        ${options.map((o) => html`<option value="${o.value}" ${String(o.value) === String(value ?? '') ? 'selected' : ''}>${o.label}</option>`)}
      </select>
      ${hint ? html`<p class="adm-hint">${hint}</p>` : ''}
    </div>`;
}

export function checkbox({ name, label, checked = false, hint = '' }) {
  return html`
    <div class="adm-field adm-field-check">
      <label class="adm-check"><input type="checkbox" name="${name}" ${checked ? 'checked' : ''}> <span>${label}</span></label>
      ${hint ? html`<p class="adm-hint">${hint}</p>` : ''}
    </div>`;
}

/** Значения формы: флажки — true/false, data-number — числа (пустое — undefined). */
export function readForm(form) {
  const data = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') data[el.name] = el.checked;
    else if (el.dataset.number !== undefined) data[el.name] = el.value.trim() === '' ? undefined : Number(el.value);
    else data[el.name] = el.value;
  }
  return data;
}

export const splitList = (text) => String(text ?? '').split(',').map((s) => s.trim()).filter(Boolean);

/* ---------------- Картинки ---------------- */

/** Миниатюра по id из манифеста рабочей копии (только что загруженные — из памяти браузера). */
export function thumb(ctx, id, { width = 400, alt = '', className = 'adm-thumb' } = {}) {
  if (!id) return '';
  const local = ctx.localPreviews.get(id);
  const entry = ctx.ws.imageManifest.images?.[id];
  if (!local && !entry) return `<span class="${className} adm-thumb-missing" role="img" aria-label="Нет картинки ${escapeHtml(id)}"></span>`;
  const w = entry ? entry.widths.find((x) => x >= width) ?? entry.widths.at(-1) : 0;
  const src = local ?? `assets/img/${id}-${w}.webp${entry.fp ? `?v=${entry.fp}` : ''}`;
  const ratio = entry ? `aspect-ratio:${entry.w}/${entry.h};background:${entry.color}` : '';
  return `<img class="${className}" src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy" decoding="async" style="${ratio}">`;
}

/** Все картинки репозитория для выпадающих списков. */
export function imageOptions(ctx, { empty = 'Без картинки' } = {}) {
  const ids = Object.keys(ctx.ws.imageManifest.images ?? {}).filter((id) => !id.startsWith('ui/')).sort();
  return [{ value: '', label: empty }, ...ids.map((id) => ({ value: id, label: id }))];
}

/* ---------------- Спойлеры по главам ---------------- */

/** Запись главы как в файлах: 69 — глава тома I, «2/15» — другой том. */
export const refValue = (volume, id) => (Number(volume) === 1 ? String(id) : `${volume}/${id}`);

/** Значение из списка → поле файла: число для глав тома I, иначе строка («2/15», future). */
export const refForFile = (value) => (/^\d+$/.test(String(value)) ? Number(value) : value || undefined);

/** Варианты «Скрыть до главы»: все главы книги и «будущие главы». */
export function chapterRefOptions(ctx, { empty = 'Не скрывать' } = {}) {
  const { volumes } = ctx.build.outputs['book.json'];
  return [
    { value: '', label: empty },
    ...volumes.flatMap((v) => v.chapters.map((c) => ({ value: refValue(v.number, c.id), label: `${v.title}: ${[c.label, c.title].filter(Boolean).join('. ')}` }))),
    { value: 'future', label: 'Будущие главы — ещё не написаны' },
  ];
}

/** Выбранное значение списка для поля файла (69, «1/69», «future» считаются одним и тем же). */
export const sameRef = (a, b) => (normalizeRef(a) ?? '') === (normalizeRef(b) ?? '');

/** Список «Спойлер до главы…»: оборачивает выделенный текст в ||sp:N|…||. */
export function spoilerPicker(ctx) {
  return html`
    <select class="field adm-insert" data-insert-spoiler aria-label="Скрыть выделенный текст до главы">
      <option value="">Спойлер до главы…</option>
      ${chapterRefOptions(ctx).slice(1).map((o) => html`<option value="${o.value}">${o.label}</option>`)}
    </select>`;
}

export function bindSpoilerPicker(form, area) {
  form.querySelector('[data-insert-spoiler]')?.addEventListener('change', (event) => {
    const ref = event.target.value;
    event.target.value = '';
    if (!ref) return;
    const { selectionStart: start, selectionEnd: end, value } = area;
    const selected = value.slice(start, end) || 'скрытый текст';
    area.setRangeText(`||sp:${ref}|${selected}||`, start, end, 'end');
    const inner = start + `||sp:${ref}|`.length;
    area.setSelectionRange(inner, inner + selected.length);
    area.focus();
    area.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/* ---------------- Текст: счётчик и предпросмотр ---------------- */

export function wordStats(text) {
  const words = countWords(text);
  const minutes = Math.max(1, Math.round(words / 170));
  return `${words.toLocaleString('ru')} ${plural(words, ['слово', 'слова', 'слов'])} · ≈ ${minutes} мин чтения`;
}

/** Предпросмотр тем же рендером, что на сайте: ссылки [[…]] и иллюстрации ![[…]] как у читателей. */
export function renderPreview(ctx, text, { mode = 'novel' } = {}) {
  const characters = ctx.build.outputs['characters.json'].characters;
  const articles = ctx.build.outputs['codex.json'].articles;
  const gallery = new Map(ctx.build.outputs['gallery.json'].items.map((item) => [item.id, item]));
  const resolveLink = createLinkResolver({ characters, articles });
  const resolveFigure = (ref, caption) => {
    const item = gallery.get(ref);
    if (!item) return `<p class="adm-warn">Иллюстрация «${escapeHtml(ref)}» не найдена в галерее</p>`;
    return `<figure class="adm-preview-figure">${thumb(ctx, item.image, { width: 800, alt: caption || item.title })}<figcaption>${escapeHtml(caption || item.title)}</figcaption></figure>`;
  };
  return renderBlocks(parseBlocks(text, { mode }), { resolveLink, resolveFigure, skipH1: false });
}

/** Вставка фрагмента в textarea на место курсора (с отдельной строкой). */
export function insertAtCursor(area, snippet) {
  const { selectionStart: start, selectionEnd: end, value } = area;
  const before = value.slice(0, start);
  const after = value.slice(end);
  const lead = before && !before.endsWith('\n') ? '\n' : '';
  const tail = after && !after.startsWith('\n') ? '\n' : '';
  area.value = `${before}${lead}${snippet}${tail}${after}`;
  const caret = (before + lead + snippet).length;
  area.setSelectionRange(caret, caret);
  area.focus();
  area.dispatchEvent(new Event('input', { bubbles: true }));
}

/* ---------------- Черновики формы ---------------- */

const DRAFT_PREFIX = 'freydr:admin-draft:';

export const drafts = {
  read(key) {
    try {
      return JSON.parse(localStorage.getItem(DRAFT_PREFIX + key) ?? 'null');
    } catch {
      return null;
    }
  },
  write(key, value) {
    try {
      localStorage.setItem(DRAFT_PREFIX + key, JSON.stringify({ ...value, savedAt: Date.now() }));
    } catch {
      // нет места или приватный режим — просто не сохраняем
    }
  },
  clear(key) {
    try {
      localStorage.removeItem(DRAFT_PREFIX + key);
    } catch {
      // ignore
    }
  },
};

/** Плашка «Есть несохранённый черновик» с кнопками восстановить/выбросить. */
export function draftBanner(container, key, { matches, restore }) {
  const saved = drafts.read(key);
  const slot = container.querySelector('[data-draft-slot]');
  if (!slot || !saved || matches(saved)) return;
  const time = new Date(saved.savedAt).toLocaleString('ru', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  slot.innerHTML = String(html`
    <div class="adm-banner" role="status">
      <p>Есть несохранённая версия от ${time}. Восстановить её?</p>
      <button class="btn" type="button" data-restore>Восстановить</button>
      <button class="btn" type="button" data-discard>Удалить её</button>
    </div>`);
  slot.querySelector('[data-restore]').addEventListener('click', () => {
    restore(saved);
    slot.innerHTML = '';
  });
  slot.querySelector('[data-discard]').addEventListener('click', () => {
    drafts.clear(key);
    slot.innerHTML = '';
  });
}

/* ---------------- Публикация ---------------- */

/**
 * Публикует изменение и показывает ход дела в panel. Возвращает результат или null при ошибке.
 * Ошибки данных (битая связь, повтор номера…) выводятся списком — ничего не отправляется.
 */
export async function runPublish(ctx, change, panel) {
  const status = (text, kind = 'busy') => {
    panel.hidden = false;
    panel.dataset.kind = kind;
    panel.innerHTML = String(html`<p class="adm-status-text">${text}</p>`);
  };
  status('Публикуем…');
  ctx.busy(true);
  try {
    const result = await publish(ctx.ws, ctx.client, change, { onStatus: (text) => status(text) });
    ctx.refresh();
    if (result.unchanged) {
      status('Изменений нет — публиковать нечего.', 'info');
      return result;
    }
    panel.dataset.kind = 'ok';
    panel.innerHTML = String(html`
      <p class="adm-status-text">Опубликовано: ${result.changed} ${plural(result.changed, ['файл', 'файла', 'файлов'])} в одном коммите. Сайт обновится через 1–2 минуты.</p>
      <p><a href="${result.url}" target="_blank" rel="noopener">Коммит на GitHub ↗</a></p>
      ${warningsList(result.warnings)}`);
    return result;
  } catch (error) {
    panel.hidden = false;
    panel.dataset.kind = 'error';
    if (error instanceof ValidationError) {
      panel.innerHTML = String(html`
        <p class="adm-status-text">Не опубликовано: в данных есть ошибки. Исправьте их и попробуйте снова.</p>
        <ul class="adm-errors">${error.errors.map((e) => html`<li>${e}</li>`)}</ul>
        ${warningsList(error.warnings)}`);
    } else {
      panel.innerHTML = String(html`<p class="adm-status-text">${error.message || 'Не удалось опубликовать.'}</p>`);
      console.error(error);
    }
    return null;
  } finally {
    ctx.busy(false);
  }
}

function warningsList(warnings) {
  if (!warnings?.length) return '';
  return html`
    <details class="adm-warnings">
      <summary>Предупреждения сборки: ${warnings.length}</summary>
      <ul>${warnings.map((w) => html`<li>${w}</li>`)}</ul>
    </details>`;
}

/** Предупреждение о несохранённых правках при закрытии вкладки. */
export function guardUnsaved(isDirty) {
  const handler = (event) => {
    if (!isDirty()) return;
    event.preventDefault();
    event.returnValue = '';
  };
  window.addEventListener('beforeunload', handler);
  return () => window.removeEventListener('beforeunload', handler);
}

export const MARKDOWN_HELP = html`
  <details class="adm-help">
    <summary>Подсказка по разметке</summary>
    <ul>
      <li>Каждая строка — отдельный абзац. Реплики начинайте с дефиса или тире.</li>
      <li><code>*курсив*</code>, <code>**жирный**</code>, <code>||спойлер||</code></li>
      <li><code>[[Лютоволк]]</code> или <code>[[Лютоволк|волк]]</code> — ссылка на статью Кодекса или персонажа</li>
      <li><code>![[first-sea]]</code> — иллюстрация из галереи; <code>![[first-sea|подпись]]</code> — со своей подписью</li>
      <li><code>&gt; строка</code> — цитата или надпись; <code>***</code> — разрыв сцены; <code>## Заголовок</code> — подзаголовок</li>
    </ul>
  </details>`;
