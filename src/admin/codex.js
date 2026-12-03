/**
 * Админка → Кодекс: статьи по разделам, редактор статьи (шапка + Markdown с предпросмотром).
 */
import { html } from '../core/dom.js';
import { slugify } from '../lib/slug.js';
import { normalizeText as normalizeSearch } from '../lib/search.js';
import { composeArticle, parseArticleFile, uniqueId } from './authoring.js';
import {
  input, select, checkbox, readForm, splitList, renderPreview, wordStats, drafts, draftBanner,
  runPublish, guardUnsaved, MARKDOWN_HELP, imageOptions, spoilerPicker, bindSpoilerPicker, chapterRefOptions,
  refForFile, sameRef,
} from './ui.js';

const codex = (ctx) => ctx.build.outputs['codex.json'];

export function render(ctx, { a, b }) {
  if (!a) return list(ctx);
  if (a === 'new') return editor(ctx, null, b);
  return editor(ctx, { category: a, id: b });
}

/* ---------------- Список ---------------- */

function list(ctx) {
  const { categories, articles } = codex(ctx);
  ctx.body.innerHTML = String(html`
    <div class="adm-toolbar">
      <a class="btn btn-primary" href="#/admin/codex/new">Новая статья</a>
      <input class="field adm-filter" type="search" placeholder="Найти статью…" aria-label="Найти статью">
    </div>
    ${categories.map((c) => html`
      <section class="adm-group" data-category="${c.id}" aria-labelledby="cat-${c.id}">
        <div class="adm-group-head">
          <h2 id="cat-${c.id}">${c.title}</h2>
          <a class="adm-link" href="#/admin/codex/new/${c.id}">+ статья в раздел</a>
        </div>
        <ul class="adm-list">
          ${articles.filter((a) => a.category === c.id).map((a) => html`
            <li data-search="${normalizeSearch([a.title, ...(a.aliases ?? []), a.region ?? ''].join(' '))}">
              <a href="#/admin/codex/${a.category}/${a.id}">
                <span class="adm-list-title">${a.title}</span>
                ${a.draft ? html`<span class="adm-badge">черновик</span>` : ''}
                ${a.region ? html`<span class="adm-list-meta">${a.region}</span>` : ''}
              </a>
            </li>`)}
        </ul>
      </section>`)}`);
  const filter = ctx.body.querySelector('.adm-filter');
  filter.addEventListener('input', () => {
    const query = normalizeSearch(filter.value.trim());
    for (const group of ctx.body.querySelectorAll('[data-category]')) {
      let visible = 0;
      for (const item of group.querySelectorAll('[data-search]')) {
        const show = !query || item.dataset.search.includes(query);
        item.hidden = !show;
        if (show) visible += 1;
      }
      group.hidden = Boolean(query) && visible === 0;
    }
  });
}

/* ---------------- Редактор статьи ---------------- */

function chapterOptions(ctx) {
  return ctx.build.outputs['book.json'].volumes.flatMap((v) => v.chapters.map((c) => ({
    value: `${v.number}/${c.id}`,
    label: `${v.title}: ${[c.label, c.title].filter(Boolean).join('. ')}`,
  })));
}

function editor(ctx, target, presetCategory) {
  const { categories, articles } = codex(ctx);
  const article = target ? articles.find((a) => a.category === target.category && a.id === target.id) : null;
  if (target && !article) {
    ctx.body.innerHTML = String(html`<p class="adm-empty">Статья не найдена. <a href="#/admin/codex">К Кодексу</a></p>`);
    return;
  }
  const path = article?.file ?? null;
  const parsed = path ? parseArticleFile(ctx.ws.files.get(path)) : { data: {}, body: '' };
  const data = parsed.data;
  const category = article?.category ?? (categories.some((c) => c.id === presetCategory) ? presetCategory : categories[0]?.id);
  const fields = {
    category,
    id: article?.id ?? '',
    title: data.title ?? '',
    aliases: (data.aliases ?? []).join(', '),
    tags: (data.tags ?? []).join(', '),
    region: data.region ?? '',
    danger: data.danger ?? '',
    image: data.image ?? '',
    order: data.order ?? '',
    sources: (data.sources ?? []).map(String),
    unlockChapter: data.unlockChapter ?? '',
    draft: data.draft === true,
    body: parsed.body,
  };
  const draftKey = `article:${path ?? 'new'}`;
  const groups = [...new Set(categories.flatMap((c) => c.groups ?? []))];
  const chapters = chapterOptions(ctx);
  const linkTargets = [
    ...ctx.build.outputs['characters.json'].characters.map((c) => ({ value: c.name, label: `Персонаж: ${c.name}` })),
    ...articles.map((a) => ({ value: a.title, label: `Кодекс: ${a.title}` })),
  ];

  ctx.body.innerHTML = String(html`
    <nav class="crumbs" aria-label="Навигация"><a href="#/admin/codex">Кодекс</a><span aria-hidden="true">/</span><span>${article ? article.title : 'Новая статья'}</span></nav>
    <div data-draft-slot></div>
    <form class="adm-form adm-editor" novalidate>
      <div class="adm-row adm-row-3">
        ${select({ name: 'category', label: 'Раздел', value: fields.category, options: categories.map((c) => ({ value: c.id, label: c.title })), attrs: article ? 'disabled' : '' })}
        ${input({ name: 'title', label: 'Название', value: fields.title, attrs: 'required maxlength="120"' })}
        ${input({ name: 'id', label: 'Адрес статьи', value: fields.id, attrs: `pattern="[a-z0-9-]+" spellcheck="false" ${article ? 'disabled' : ''}`, hint: article ? 'Адрес не меняется, чтобы не сломать ссылки.' : 'Латиница, цифры и дефис. Заполнится сам из названия.' })}
      </div>
      <div class="adm-row">
        ${input({ name: 'aliases', label: 'Другие имена', value: fields.aliases, hint: 'Через запятую — по ним работают [[ссылки]] и поиск' })}
        ${input({ name: 'tags', label: 'Метки', value: fields.tags, hint: 'Через запятую' })}
      </div>
      <div class="adm-row adm-row-4">
        ${input({ name: 'region', label: 'Регион', value: fields.region, list: 'adm-regions' })}
        ${input({ name: 'danger', label: 'Опасность', value: fields.danger, hint: 'Например ⚔⚔⚔ или «Катастрофа»' })}
        ${select({ name: 'image', label: 'Картинка', value: fields.image, options: imageOptions(ctx) })}
        ${input({ name: 'order', label: 'Порядок', value: fields.order, type: 'number', attrs: 'step="1" data-number', hint: 'Меньше — выше в разделе' })}
      </div>
      ${select({
        name: 'unlockChapter',
        label: 'Скрыть статью до главы',
        value: chapterRefOptions(ctx).find((o) => o.value && sameRef(o.value, fields.unlockChapter))?.value ?? '',
        options: chapterRefOptions(ctx),
        hint: 'Пока читатель не дочитал эту главу, вместо текста статьи — плашка «Скрыто до Главы N» (её можно открыть принудительно). Отдельный кусок текста скрывается кнопкой «Спойлер до главы…» над текстом.',
      })}
      <datalist id="adm-regions">${groups.map((g) => html`<option value="${g}"></option>`)}</datalist>
      <fieldset class="adm-fieldset">
        <legend>Главы, где об этом рассказано</legend>
        <div class="adm-chips" data-sources>
          ${fields.sources.map((s) => sourceChip(s, chapters))}
        </div>
        <select class="field adm-insert" data-add-source aria-label="Добавить главу">
          <option value="">Добавить главу…</option>
          ${chapters.map((c) => html`<option value="${c.value}">${c.label}</option>`)}
        </select>
      </fieldset>
      ${checkbox({ name: 'draft', label: 'Черновик — не показывать читателям', checked: fields.draft })}
      <div class="adm-text-tools">
        <label class="adm-label" for="adm-article-body">Текст статьи</label>
        <div class="adm-inline">
          <select class="field adm-insert" data-insert-link aria-label="Вставить ссылку">
            <option value="">Вставить [[ссылку]]…</option>
            ${linkTargets.map((t) => html`<option value="${t.value}">${t.label}</option>`)}
          </select>
          ${spoilerPicker(ctx)}
        </div>
      </div>
      <div class="adm-split" data-view="text">
        <div class="adm-split-tabs" role="tablist" aria-label="Режим">
          <button type="button" role="tab" data-show="text" aria-selected="true">Текст</button>
          <button type="button" role="tab" data-show="preview" aria-selected="false">Как увидят читатели</button>
        </div>
        <textarea class="field adm-textarea adm-text" id="adm-article-body" name="body" rows="20" lang="ru">${fields.body}</textarea>
        <div class="adm-preview" tabindex="0" role="region" aria-label="Предпросмотр статьи"><div class="article-body" data-preview></div></div>
      </div>
      <p class="adm-hint" data-stats></p>
      ${MARKDOWN_HELP}
      <div class="adm-actions">
        <button class="btn btn-primary" type="submit">${article ? 'Опубликовать правки' : 'Опубликовать статью'}</button>
        ${article ? html`<a class="btn" href="#/codex/${article.category}/${article.id}" target="_blank" rel="noopener">Открыть на сайте ↗</a>` : ''}
        ${article ? html`<button class="btn adm-danger" type="button" data-delete>Удалить статью</button>` : ''}
      </div>
      <div class="adm-status" role="status" aria-live="polite" hidden></div>
    </form>`);

  const form = ctx.body.querySelector('form');
  const area = form.querySelector('[name="body"]');
  const preview = form.querySelector('[data-preview]');
  const statsEl = form.querySelector('[data-stats]');
  const panel = form.querySelector('.adm-status');
  const split = form.querySelector('.adm-split');
  const sourcesEl = form.querySelector('[data-sources]');
  const idInput = form.querySelector('[name="id"]');
  let idTouched = Boolean(article);

  const sources = () => [...sourcesEl.querySelectorAll('[data-source]')].map((el) => el.dataset.source);
  const current = () => ({ ...readForm(form), sources: sources() });
  const snapshot = (f) => JSON.stringify([f.title, f.aliases, f.tags, f.region, f.danger, f.image, f.order ?? '', f.sources, String(f.unlockChapter ?? ''), f.draft, f.body]);
  let saved = snapshot(fields);
  const dirty = () => snapshot(current()) !== saved;

  function refresh() {
    const value = current();
    preview.innerHTML = renderPreview(ctx, value.body, { mode: 'article' });
    statsEl.textContent = wordStats(value.body);
  }
  refresh();
  let timer = 0;
  form.addEventListener('input', (event) => {
    if (event.target === idInput) idTouched = true;
    if (event.target.name === 'title' && !idTouched && !article) idInput.value = slugify(event.target.value).slice(0, 60);
    clearTimeout(timer);
    timer = setTimeout(() => {
      refresh();
      if (dirty()) drafts.write(draftKey, current());
    }, 350);
  });
  draftBanner(ctx.body, draftKey, {
    matches: (d) => snapshot(d) === saved,
    restore: (d) => {
      for (const [name, value] of Object.entries(d)) {
        const el = form.elements.namedItem(name);
        if (!el || el.disabled) continue;
        if (el.type === 'checkbox') el.checked = Boolean(value);
        else el.value = value ?? '';
      }
      sourcesEl.innerHTML = String(html`${(d.sources ?? []).map((s) => sourceChip(s, chapters))}`);
      refresh();
    },
  });

  for (const tab of form.querySelectorAll('[data-show]')) {
    tab.addEventListener('click', () => {
      split.dataset.view = tab.dataset.show;
      form.querySelectorAll('[data-show]').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
    });
  }
  bindSpoilerPicker(form, area);
  form.querySelector('[data-insert-link]').addEventListener('change', (event) => {
    const value = event.target.value;
    if (value) {
      const { selectionStart, selectionEnd } = area;
      const selected = area.value.slice(selectionStart, selectionEnd);
      const link = selected && selected !== value ? `[[${value}|${selected}]]` : `[[${value}]]`;
      area.setRangeText(link, selectionStart, selectionEnd, 'end');
      area.focus();
      area.dispatchEvent(new Event('input', { bubbles: true }));
    }
    event.target.value = '';
  });
  form.querySelector('[data-add-source]').addEventListener('change', (event) => {
    const value = event.target.value;
    if (value && !sources().includes(value)) {
      sourcesEl.insertAdjacentHTML('beforeend', String(sourceChip(value, chapters)));
      form.dispatchEvent(new Event('input'));
    }
    event.target.value = '';
  });
  sourcesEl.addEventListener('click', (event) => {
    const remove = event.target.closest('[data-remove-source]');
    if (!remove) return;
    remove.closest('[data-source]').remove();
    form.dispatchEvent(new Event('input'));
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const value = current();
    const cat = article?.category ?? value.category;
    const taken = new Set(articles.filter((a) => a.category === cat).map((a) => a.id));
    const id = article?.id ?? (value.id.trim() || slugify(value.title).slice(0, 60));
    const problems = [];
    if (!value.title.trim()) problems.push('Заполните название.');
    if (!/^[a-z0-9-]+$/.test(id)) problems.push('Адрес статьи — только латиница, цифры и дефис.');
    if (!article && taken.has(id)) problems.push(`В разделе уже есть статья с адресом «${id}». Измените адрес (например, ${uniqueId(id, taken)}).`);
    if (!value.body.trim()) problems.push('Текст статьи пустой.');
    if (problems.length) {
      panel.hidden = false;
      panel.dataset.kind = 'error';
      panel.innerHTML = String(html`<ul class="adm-errors">${problems.map((p) => html`<li>${p}</li>`)}</ul>`);
      return;
    }
    const front = {
      ...data, // неизвестные поля шапки сохраняются как были
      title: value.title.trim(),
      aliases: splitList(value.aliases),
      tags: splitList(value.tags),
      region: value.region.trim() || undefined,
      danger: value.danger.trim() || undefined,
      image: value.image || undefined,
      order: Number.isFinite(value.order) ? value.order : undefined,
      sources: value.sources,
      unlockChapter: refForFile(value.unlockChapter),
      draft: value.draft,
    };
    const target = path ?? `content/codex/${cat}/${id}.md`;
    const text = composeArticle(front, value.body, { keyOrder: Object.keys(data) });
    const result = await runPublish(ctx, {
      message: `${article ? 'Кодекс, правка' : 'Кодекс, новая статья'}: ${front.title}`,
      apply: ({ files }) => files.set(target, text),
    }, panel);
    if (result && !result.unchanged) {
      saved = snapshot(value);
      drafts.clear(draftKey);
      if (!article) ctx.navigate(`#/admin/codex/${cat}/${id}`, { replace: true, flash: panel });
    }
  });

  form.querySelector('[data-delete]')?.addEventListener('click', async () => {
    const backlinks = article.backlinks ?? [];
    const note = backlinks.length ? `\n\nНа неё ссылаются: ${backlinks.map((b) => b.title).join(', ')} — эти ссылки перестанут работать.` : '';
    // eslint-disable-next-line no-alert
    if (!window.confirm(`Удалить статью «${article.title}»?${note}`)) return;
    const result = await runPublish(ctx, { message: `Кодекс, удалена статья: ${article.title}`, apply: ({ files }) => files.delete(path) }, panel);
    if (result) {
      saved = snapshot(current());
      drafts.clear(draftKey);
      ctx.navigate('#/admin/codex', { flash: panel });
    }
  });

  ctx.onLeave(guardUnsaved(dirty));
}

function sourceChip(value, chapters) {
  const label = chapters.find((c) => c.value === value)?.label ?? value;
  return html`<span class="adm-chip" data-source="${value}">${label}<button type="button" data-remove-source aria-label="Убрать главу ${label}">×</button></span>`;
}
