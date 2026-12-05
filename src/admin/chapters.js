/**
 * Админка → Главы: список по томам, редактор главы (Markdown с предпросмотром), тома.
 */
import { html } from '../core/dom.js';
import {
  CHAPTER_KINDS, composeChapter, parseChapterFile, chapterFileName, nextChapterNumber, chapterHeading, toJsonFile,
  toPublishedAt, splitPublishedAt,
} from './authoring.js';
import { parsePublishDate, describeNext } from '../lib/news.js';
import { loadDeployStatus, branchWarning } from './deploy.js';
import {
  input, select, checkbox, textarea, readForm, renderPreview, wordStats, insertAtCursor, drafts, draftBanner,
  runPublish, guardUnsaved, MARKDOWN_HELP, imageOptions, spoilerPicker, bindSpoilerPicker,
} from './ui.js';

const book = (ctx) => ctx.build.outputs['book.json'];

/** Сегодняшняя дата по часам автора: «2026-12-03». */
function today() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** Смещение пояса автора (как Date#getTimezoneOffset) в момент publishedAt — с учётом перехода на летнее время. */
function offsetAt(value) {
  return (parsePublishDate(value) ?? new Date()).getTimezoneOffset();
}

/** Поля формы «Дата» и «Время» (по часам автора) → publishedAt со смещением. */
function composeWhen(date, time) {
  const offset = date && time ? new Date(`${date}T${time.slice(0, 5)}`).getTimezoneOffset() : 0;
  return toPublishedAt({ date, time }, Number.isFinite(offset) ? offset : 0);
}

const SHORT_DAY = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
const SHORT_TIME = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });

/** «11 дек., 18:00» — для отметки в списке глав. */
function shortWhen(value) {
  const at = parsePublishDate(value);
  return at ? `${SHORT_DAY.format(at)}, ${SHORT_TIME.format(at)}` : '';
}

export function render(ctx, { a, b }) {
  if (!a) return list(ctx);
  if (a === 'volume') return volumeEditor(ctx, b);
  if (a === 'new') return editor(ctx, null);
  return editor(ctx, { volume: Number(a), chapter: b });
}

/* ---------------- Список ---------------- */

function list(ctx) {
  const { volumes } = book(ctx);
  ctx.body.innerHTML = String(html`
    <div class="adm-toolbar">
      <a class="btn btn-primary" href="#/admin/chapters/new">Новая глава</a>
      <a class="btn" href="#/admin/chapters/volume/new">Новый том</a>
    </div>
    ${volumes.length ? '' : html`<p class="adm-empty">Томов пока нет — начните с «Новый том».</p>`}
    ${volumes.map((v) => html`
      <section class="adm-group" aria-labelledby="vol-${v.number}">
        <div class="adm-group-head">
          <h2 id="vol-${v.number}">${v.title}</h2>
          <a class="adm-link" href="#/admin/chapters/volume/${v.number}">Настройки тома</a>
        </div>
        ${v.chapters.length ? html`
          <ol class="adm-list">
            ${v.chapters.map((c) => html`
              <li>
                <a href="#/admin/chapters/${v.number}/${c.id}">
                  <span class="adm-list-title">${[c.label, c.title].filter(Boolean).join('. ')}</span>
                  ${c.draft ? html`<span class="adm-badge">черновик</span>` : ''}
                  ${c.scheduled && !c.draft ? html`<span class="adm-badge adm-badge-scheduled">по расписанию · ${shortWhen(c.publishedAt)}</span>` : ''}
                  <span class="adm-list-meta">${c.words.toLocaleString('ru')} сл.</span>
                </a>
              </li>`)}
          </ol>` : html`<p class="adm-empty">В томе пока нет глав. Читатели увидят том, когда появится первая глава.</p>`}
      </section>`)}`);
}

/* ---------------- Редактор главы ---------------- */

function volumeDir(ctx, number) {
  return book(ctx).volumes.find((v) => v.number === Number(number))?.id ?? null;
}

function editor(ctx, target) {
  const { volumes } = book(ctx);
  if (!volumes.length) {
    ctx.body.innerHTML = String(html`<p class="adm-empty">Сначала создайте том: <a href="#/admin/chapters/volume/new">Новый том</a>.</p>`);
    return;
  }
  const volume = target ? volumes.find((v) => v.number === target.volume) : volumes.at(-1);
  const chapter = target ? volume?.chapters.find((c) => c.id === target.chapter) : null;
  if (target && !chapter) {
    ctx.body.innerHTML = String(html`<p class="adm-empty">Глава не найдена. <a href="#/admin/chapters">К списку глав</a></p>`);
    return;
  }
  const path = chapter?.file ?? null;
  const original = path ? parseChapterFile(ctx.ws.files.get(path)) : null;
  const fields = original
    ? { ...original, number: Number.parseInt(chapter.id, 10), volume: volume.number }
    : { kind: 'chapter', number: nextChapterNumber(volume.chapters), title: '', draft: false, publishedAt: today(), text: '', volume: volume.number };
  // Дата и время — в поясе автора; publishedAt приводится к виду, который сохранит форма (иначе «есть правки» сразу)
  const when = splitPublishedAt(fields.publishedAt, offsetAt(fields.publishedAt));
  fields.publishDate = when.date;
  fields.publishTime = when.time;
  fields.publishedAt = composeWhen(when.date, when.time);
  const live = Boolean(chapter && !chapter.draft && !chapter.scheduled);
  const draftKey = `chapter:${path ?? 'new'}`;
  const galleryItems = ctx.build.outputs['gallery.json'].items;

  ctx.body.innerHTML = String(html`
    <nav class="crumbs" aria-label="Навигация"><a href="#/admin/chapters">Главы</a><span aria-hidden="true">/</span><span>${chapter ? chapterHeading(fields) : 'Новая глава'}</span></nav>
    <div data-draft-slot></div>
    <form class="adm-form adm-editor" novalidate>
      <div class="adm-row adm-row-4">
        ${select({ name: 'volume', label: 'Том', value: fields.volume, options: volumes.map((v) => ({ value: v.number, label: v.title })), attrs: 'data-number' })}
        ${input({ name: 'number', label: 'Номер', value: fields.number, type: 'number', attrs: 'min="0" step="1" required data-number', hint: 'Порядок в оглавлении и адрес главы' })}
        ${select({ name: 'kind', label: 'Заголовок', value: fields.kind, options: CHAPTER_KINDS })}
        ${input({ name: 'title', label: 'Название', value: fields.title, attrs: 'maxlength="120"' })}
      </div>
      <p class="adm-hint" data-heading></p>
      <div class="adm-row">
        ${input({ name: 'publishDate', label: 'Дата публикации', value: fields.publishDate, type: 'date', hint: 'Подпись главы: вышедшие за последние 7 дней получают отметку «Новая» и встают в RSS-ленте сверху.' })}
        ${input({ name: 'publishTime', label: 'Время выхода', value: fields.publishTime, type: 'time', attrs: 'step="900"', hint: 'По вашим часам. Пусто — глава выходит сразу; время в будущем — выйдет сама в этот момент.' })}
        ${checkbox({ name: 'draft', label: 'Черновик — не показывать читателям', checked: fields.draft })}
      </div>
      <p class="adm-hint adm-schedule" data-schedule aria-live="polite"></p>
      <p class="adm-warn" data-deploy-warning hidden></p>
      <div class="adm-text-tools">
        <label class="adm-label" for="adm-chapter-text">Текст главы</label>
        <div class="adm-inline">
          <select class="field adm-insert" aria-label="Вставить иллюстрацию из галереи" data-insert-figure>
            <option value="">Вставить иллюстрацию…</option>
            ${galleryItems.map((item) => html`<option value="${item.id}">${item.title} (${item.id})</option>`)}
          </select>
          ${spoilerPicker(ctx)}
        </div>
      </div>
      <div class="adm-split" data-view="text">
        <div class="adm-split-tabs" role="tablist" aria-label="Режим">
          <button type="button" role="tab" data-show="text" aria-selected="true">Текст</button>
          <button type="button" role="tab" data-show="preview" aria-selected="false">Как увидят читатели</button>
        </div>
        <textarea class="field adm-textarea adm-text" id="adm-chapter-text" name="text" rows="24" spellcheck="true" lang="ru">${fields.text}</textarea>
        <div class="adm-preview reader" tabindex="0" role="region" aria-label="Предпросмотр главы"><article class="chapter"><div class="chapter-text" data-preview></div></article></div>
      </div>
      <p class="adm-hint" data-stats></p>
      ${MARKDOWN_HELP}
      <div class="adm-actions">
        <button class="btn btn-primary" type="submit" data-submit>${chapter ? 'Опубликовать правки' : 'Опубликовать главу'}</button>
        ${chapter ? html`<a class="btn" href="#/read/${volume.number}/${chapter.id}" target="_blank" rel="noopener">Открыть на сайте ↗</a>` : ''}
        ${chapter ? html`<button class="btn adm-danger" type="button" data-delete>Удалить главу</button>` : ''}
      </div>
      <div class="adm-status" role="status" aria-live="polite" hidden></div>
    </form>`);

  const form = ctx.body.querySelector('form');
  const area = form.querySelector('[name="text"]');
  const preview = form.querySelector('[data-preview]');
  const statsEl = form.querySelector('[data-stats]');
  const headingEl = form.querySelector('[data-heading]');
  const panel = form.querySelector('.adm-status');
  const split = form.querySelector('.adm-split');

  const scheduleEl = form.querySelector('[data-schedule]');
  const deployWarning = form.querySelector('[data-deploy-warning]');
  const submitButton = form.querySelector('[data-submit]');
  let fromBranch = false; // сайт выкладывается напрямую из ветки — расписание само не сработает

  const current = () => {
    const data = readForm(form);
    return { ...data, publishedAt: composeWhen(data.publishDate, data.publishTime) };
  };

  /** Когда глава появится у читателей: строка под датой и надпись на кнопке. */
  function schedule(data = current()) {
    const at = parsePublishDate(data.publishedAt);
    const now = Date.now();
    if (!data.draft && data.publishTime && at && at.getTime() > now) {
      const { when, relative } = describeNext({ at: at.toISOString() }, now);
      return { scheduled: true, when, relative, text: `Появится на сайте ${when} — ${relative} (обычно с задержкой до 20 минут).${live ? ' Сейчас глава на сайте: до этого времени читатели её не увидят.' : ''}` };
    }
    let text = '';
    if (data.draft) text = 'Черновик: читатели не увидят главу, пока не снимете отметку.';
    else if (data.publishTime && !data.publishDate) text = 'Укажите дату — без неё время не учитывается.';
    else if (data.publishTime) text = live ? '' : 'Время уже прошло — глава выйдет сразу.';
    else if (data.publishDate > today()) text = 'Без времени глава выйдет сразу, но будет подписана этой датой. Чтобы выпустить её позже, укажите время.';
    else if (!live) text = 'Без времени глава выйдет сразу после публикации.';
    return { scheduled: false, text };
  }
  function refreshSchedule() {
    const state = schedule();
    scheduleEl.textContent = state.text;
    scheduleEl.hidden = !state.text;
    deployWarning.hidden = !(state.scheduled && fromBranch);
    submitButton.textContent = state.scheduled ? 'Запланировать' : chapter ? 'Опубликовать правки' : 'Опубликовать главу';
  }
  refreshSchedule();
  loadDeployStatus(ctx).then((status) => {
    fromBranch = status.kind === 'branch';
    deployWarning.innerHTML = fromBranch ? String(branchWarning(ctx, 'запланированная глава')) : '';
    refreshSchedule();
  });
  for (const type of ['input', 'change']) {
    form.addEventListener(type, (event) => {
      if (['publishDate', 'publishTime', 'draft'].includes(event.target.name)) refreshSchedule();
    });
  }
  const snapshot = (f) => JSON.stringify([f.volume, f.number, f.kind, f.title, f.draft, f.publishedAt ?? '', f.text]);
  let saved = snapshot(fields);
  const dirty = () => snapshot(current()) !== saved;

  let timer = 0;
  function refreshPreview() {
    const data = current();
    headingEl.textContent = `На сайте: ${chapterHeading({ ...data, number: data.number ?? '?' }) || 'без заголовка'}`;
    statsEl.textContent = wordStats(data.text);
    preview.innerHTML = renderPreview(ctx, data.text);
  }
  refreshPreview();
  form.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      refreshPreview();
      if (dirty()) drafts.write(draftKey, current());
    }, 350);
  });
  draftBanner(ctx.body, draftKey, {
    matches: (d) => snapshot(d) === saved,
    restore: (d) => {
      for (const [name, value] of Object.entries(d)) {
        const el = form.elements.namedItem(name);
        if (!el) continue;
        if (el.type === 'checkbox') el.checked = Boolean(value);
        else el.value = value ?? '';
      }
      refreshPreview();
      refreshSchedule();
    },
  });

  // Текст / предпросмотр — вкладки на телефоне, рядом на широком экране
  for (const tab of form.querySelectorAll('[data-show]')) {
    tab.addEventListener('click', () => {
      split.dataset.view = tab.dataset.show;
      form.querySelectorAll('[data-show]').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
    });
  }
  bindSpoilerPicker(form, area);
  form.querySelector('[data-insert-figure]').addEventListener('change', (event) => {
    if (event.target.value) insertAtCursor(area, `![[${event.target.value}]]`);
    event.target.value = '';
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = current();
    const problems = [];
    if (!Number.isInteger(data.number) || data.number < 0) problems.push('Номер главы — целое число от 0.');
    if (!data.text.trim()) problems.push('Текст главы пустой.');
    if (data.kind === 'other' && !data.title.trim()) problems.push('Для своего заголовка заполните поле «Название».');
    if (data.publishTime && !data.publishDate) problems.push('Укажите дату выхода — без неё время не учитывается.');
    const dir = volumeDir(ctx, data.volume);
    const targetVolume = book(ctx).volumes.find((v) => v.number === data.volume);
    const sameSlot = chapter && volume.number === data.volume && Number.parseInt(chapter.id, 10) === data.number;
    if (!sameSlot && targetVolume?.chapters.some((c) => Number.parseInt(c.id, 10) === data.number)) {
      problems.push(`В томе «${targetVolume.title}» уже есть глава с номером ${data.number}.`);
    }
    if (problems.length) {
      panel.hidden = false;
      panel.dataset.kind = 'error';
      panel.innerHTML = String(html`<ul class="adm-errors">${problems.map((p) => html`<li>${p}</li>`)}</ul>`);
      return;
    }
    const newPath = sameSlot ? path : `content/book/${dir}/${chapterFileName(data.number, data.title || data.kind)}`;
    const text = composeChapter({ ...data, number: data.number });
    const heading = chapterHeading(data);
    const planned = schedule(data);
    const result = await runPublish(ctx, {
      message: `${planned.scheduled ? 'По расписанию' : chapter ? 'Правка' : 'Новая глава'}: ${heading}`,
      apply: ({ files }) => {
        if (path && path !== newPath) files.delete(path);
        files.set(newPath, text);
      },
    }, panel);
    if (result && !result.unchanged) {
      if (planned.scheduled) {
        panel.insertAdjacentHTML('afterbegin', String(html`<p class="adm-status-text"><strong>Глава запланирована:</strong> появится на сайте ${planned.when} — ${planned.relative}. До этого её не будет ни в оглавлении, ни в RSS, ни в поиске.</p>`));
      }
      saved = snapshot(data);
      drafts.clear(draftKey);
      const id = String(data.number);
      if (!chapter || !sameSlot) ctx.navigate(`#/admin/chapters/${data.volume}/${id}`, { replace: true, flash: panel });
    }
  });

  form.querySelector('[data-delete]')?.addEventListener('click', async () => {
    // eslint-disable-next-line no-alert
    if (!window.confirm(`Удалить «${chapterHeading(fields)}»? Глава исчезнет с сайта (в истории GitHub она останется).`)) return;
    const result = await runPublish(ctx, {
      message: `Удалена глава: ${chapterHeading(fields)}`,
      apply: ({ files }) => files.delete(path),
    }, panel);
    if (result) {
      saved = snapshot(current());
      drafts.clear(draftKey);
      ctx.navigate('#/admin/chapters', { flash: panel });
    }
  });

  ctx.onLeave(guardUnsaved(dirty));
}

/* ---------------- Том ---------------- */

// Значения как на сайте (оглавление и главная): ongoing — «Выходит», complete — «Завершён»
const STATUSES = [
  { value: 'ongoing', label: 'Выходит' },
  { value: 'complete', label: 'Завершён' },
];

function volumeEditor(ctx, numberParam) {
  const { volumes } = book(ctx);
  const existing = numberParam && numberParam !== 'new' ? volumes.find((v) => v.number === Number(numberParam)) : null;
  if (numberParam && numberParam !== 'new' && !existing) {
    ctx.body.innerHTML = String(html`<p class="adm-empty">Том не найден. <a href="#/admin/chapters">К списку глав</a></p>`);
    return;
  }
  const path = existing ? `content/book/${existing.id}/volume.json` : null;
  const meta = existing ? JSON.parse(ctx.ws.files.get(path)) : null;
  const number = existing?.number ?? (volumes.length ? Math.max(...volumes.map((v) => v.number)) + 1 : 1);
  const roman = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][number] ?? String(number);

  ctx.body.innerHTML = String(html`
    <nav class="crumbs" aria-label="Навигация"><a href="#/admin/chapters">Главы</a><span aria-hidden="true">/</span><span>${existing ? existing.title : 'Новый том'}</span></nav>
    <form class="adm-form adm-card" novalidate>
      <div class="adm-row">
        ${input({ name: 'title', label: 'Название тома', value: meta?.title ?? `Том ${roman}`, attrs: 'required' })}
        ${input({ name: 'subtitle', label: 'Подзаголовок', value: meta?.subtitle ?? '' })}
      </div>
      ${textarea({ name: 'description', label: 'Описание', value: meta?.description ?? '', rows: 3 })}
      <div class="adm-row">
        ${select({ name: 'status', label: 'Статус', value: meta?.status ?? 'ongoing', options: STATUSES })}
        ${select({ name: 'cover', label: 'Обложка', value: meta?.cover ?? '', options: imageOptions(ctx) })}
      </div>
      <p class="adm-hint">Номер тома: ${number}${existing ? '' : ` (папка content/book/vol-${number})`}.</p>
      <div class="adm-actions"><button class="btn btn-primary" type="submit">${existing ? 'Опубликовать' : 'Создать том'}</button></div>
      <div class="adm-status" role="status" aria-live="polite" hidden></div>
    </form>`);
  const form = ctx.body.querySelector('form');
  const panel = form.querySelector('.adm-status');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = readForm(form);
    const next = { ...(meta ?? {}), number, title: data.title.trim() || `Том ${roman}` };
    for (const key of ['subtitle', 'description', 'cover']) {
      if (data[key].trim()) next[key] = data[key].trim();
      else delete next[key];
    }
    next.status = data.status;
    const target = path ?? `content/book/vol-${number}/volume.json`;
    const result = await runPublish(ctx, {
      message: `${existing ? 'Правка тома' : 'Новый том'}: ${next.title}`,
      apply: ({ files }) => files.set(target, toJsonFile(next)),
    }, panel);
    if (result && !existing) ctx.navigate('#/admin/chapters', { flash: panel });
  });
}
