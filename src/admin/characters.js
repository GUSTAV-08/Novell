/**
 * Админка → Персонажи: каталог и анкета. Форма строится по content/characters/_schema.json,
 * для тонкой правки есть вкладка JSON.
 */
import { html, raw } from '../core/dom.js';
import { slugify } from '../lib/slug.js';
import { cleanObject, orderLike, toJsonFile, uniqueId } from './authoring.js';
import { schemaForm } from './schema-form.js';
import {
  thumb, imageOptions, drafts, draftBanner, runPublish, guardUnsaved, chapterRefOptions, refForFile, sameRef,
} from './ui.js';

const SCHEMA_PATH = 'content/characters/_schema.json';
const TIER_LABELS = { main: 'Главный герой', major: 'Ключевой', secondary: 'Второстепенный', minor: 'Эпизодический' };

const GROUPS = [
  { title: 'Основное', keys: ['id', 'name', 'fullName', 'aliases', 'role', 'tier', 'teaser', 'quote', 'firstAppearance'] },
  { title: 'Арты', keys: ['portrait', 'hero', 'images', 'sheets'] },
  { title: 'Сведения', keys: ['stats', 'appearance', 'combat', 'power'] },
  { title: 'Описание и характер', keys: ['summary', 'personality', 'traits', 'biography', 'secrets'] },
  { title: 'Путь и связи', keys: ['relations', 'weapons', 'skills', 'timeline', 'trivia'] },
];

const LABELS = {
  id: 'Адрес (латиницей; пусто — из имени)',
  name: 'Имя',
  fullName: 'Полное имя',
  aliases: 'Прозвища и титулы',
  role: 'Роль',
  tier: 'Значимость',
  teaser: 'Коротко для карточки',
  quote: 'Цитата',
  firstAppearance: 'Первое появление',
  portrait: 'Портрет',
  hero: 'Большой арт для шапки',
  images: 'Другие арты',
  sheets: 'Анкеты с артов',
  stats: 'Общая информация',
  appearance: 'Внешность',
  combat: 'Бой',
  power: 'Шкалы силы (0–10)',
  summary: 'Описание',
  personality: 'Характер',
  traits: 'Черты характера',
  biography: 'История',
  secrets: 'Тайны (под спойлером)',
  relations: 'Связи',
  weapons: 'Оружие',
  skills: 'Способности',
  timeline: 'Ключевые вехи',
  trivia: 'Интересные факты',
  relation: 'Кем приходится',
  note: 'Пояснение',
  since: 'С какого момента',
  image: 'Картинка',
  title: 'Заголовок',
  subtitle: 'Подзаголовок',
  tagline: 'Девиз',
  sections: 'Разделы',
  fields: 'Поля',
  list: 'Список',
  text: 'Текст',
  label: 'Поле',
  value: 'Значение',
  ...Object.fromEntries(Object.entries(TIER_LABELS).map(([k, v]) => [`enum:${k}`, v])),
  'hint:tier': 'Порядок в каталоге: сначала главные герои, затем ключевые, второстепенные и эпизодические.',
  'hint:firstAppearance': '',
  'hint:id': 'Совпадает с именем файла: kaern → content/characters/kaern.json. После создания не меняется.',
  unlockChapter: 'Скрыть до главы',
  'hint:unlockChapter': 'Пока читатель не дочитал эту главу, блок закрыт плашкой «Скрыто до Главы N».',
};

const index = (ctx) => ctx.build.outputs['characters.json'].characters;

export function render(ctx, { a }) {
  if (!a) return list(ctx);
  return editor(ctx, a === 'new' ? null : a);
}

/* ---------------- Каталог ---------------- */

function list(ctx) {
  const characters = index(ctx);
  ctx.body.innerHTML = String(html`
    <div class="adm-toolbar"><a class="btn btn-primary" href="#/admin/characters/new">Новый персонаж</a></div>
    <ul class="adm-cards">
      ${characters.map((c) => html`
        <li><a class="adm-card adm-person" href="#/admin/characters/${c.id}">
          ${raw(thumb(ctx, c.portrait, { width: 300, alt: '' }))}
          <span class="adm-person-name">${c.name}</span>
          <span class="adm-list-meta">${TIER_LABELS[c.tier] ?? c.tier}${c.role ? ` · ${c.role}` : ''}</span>
        </a></li>`)}
    </ul>`);
}

/* ---------------- Анкета ---------------- */

function imageWidget(ctx) {
  return ({ id, value, disabled, onInput }) => {
    const wrap = document.createElement('div');
    wrap.className = 'sf-image';
    const selectEl = document.createElement('select');
    selectEl.className = 'field';
    selectEl.id = id;
    selectEl.disabled = disabled;
    for (const option of imageOptions(ctx)) selectEl.add(new Option(option.label, option.value, false, option.value === value));
    if (value && ![...selectEl.options].some((o) => o.value === value)) selectEl.add(new Option(`${value} (нет в манифесте)`, value, true, true));
    const preview = document.createElement('span');
    preview.className = 'sf-image-preview';
    const show = (v) => { preview.innerHTML = v ? thumb(ctx, v, { width: 300, alt: '' }) : ''; };
    show(value);
    selectEl.addEventListener('change', () => {
      show(selectEl.value);
      onInput(selectEl.value);
    });
    wrap.append(selectEl, preview);
    return wrap;
  };
}

function choiceWidget(options) {
  return ({ id, value, disabled, onInput }) => {
    const selectEl = document.createElement('select');
    selectEl.className = 'field';
    selectEl.id = id;
    selectEl.disabled = disabled;
    selectEl.add(new Option('—', ''));
    for (const option of options) selectEl.add(new Option(option.label, option.value, false, option.value === value));
    if (value && !options.some((o) => o.value === value)) selectEl.add(new Option(value, value, true, true));
    selectEl.addEventListener('change', () => onInput(selectEl.value));
    return selectEl;
  };
}

/** «Скрыть до главы»: список глав и «будущие главы»; в файл пишется 69, «2/15» или future. */
function chapterRefWidget(ctx) {
  return ({ id, value, disabled, onInput }) => {
    const selectEl = document.createElement('select');
    selectEl.className = 'field';
    selectEl.id = id;
    selectEl.disabled = disabled;
    const options = chapterRefOptions(ctx);
    for (const option of options) selectEl.add(new Option(option.label, option.value, false, option.value !== '' && sameRef(option.value, value)));
    if (value !== '' && value !== undefined && !options.some((o) => o.value && sameRef(o.value, value))) {
      selectEl.add(new Option(`${value} (нет такой главы)`, String(value), true, true));
    }
    selectEl.addEventListener('change', () => onInput(refForFile(selectEl.value)));
    return selectEl;
  };
}

function editor(ctx, id) {
  const characters = index(ctx);
  const entry = id ? characters.find((c) => c.id === id) : null;
  if (id && !entry) {
    ctx.body.innerHTML = String(html`<p class="adm-empty">Персонаж не найден. <a href="#/admin/characters">К списку</a></p>`);
    return;
  }
  const schema = JSON.parse(ctx.ws.files.get(SCHEMA_PATH) ?? '{"type":"object","properties":{}}');
  const path = entry?.file ?? null;
  const original = path ? JSON.parse(ctx.ws.files.get(path)) : null;
  const start = original ?? { $schema: './_schema.json', id: '', name: '', tier: 'secondary' };
  const draftKey = `character:${path ?? 'new'}`;
  const chapters = ctx.build.outputs['book.json'].volumes.flatMap((v) => v.chapters.map((c) => ({
    value: `${v.number}/${c.id}`,
    label: `${v.title}: ${[c.label, c.title].filter(Boolean).join('. ')}`,
  })));

  ctx.body.innerHTML = String(html`
    <nav class="crumbs" aria-label="Навигация"><a href="#/admin/characters">Персонажи</a><span aria-hidden="true">/</span><span>${entry ? entry.name : 'Новый персонаж'}</span></nav>
    <div data-draft-slot></div>
    <div class="adm-split-tabs adm-mode-tabs" role="tablist" aria-label="Способ правки">
      <button type="button" role="tab" data-mode="form" aria-selected="true">Форма</button>
      <button type="button" role="tab" data-mode="json" aria-selected="false">JSON</button>
    </div>
    <div class="sf-form" data-form></div>
    <div class="adm-card" data-json hidden>
      <label class="adm-label" for="adm-json">Анкета целиком (JSON)</label>
      <textarea class="field adm-textarea adm-code" id="adm-json" rows="28" spellcheck="false"></textarea>
      <p class="adm-actions"><button class="btn" type="button" data-apply-json>Применить JSON к форме</button></p>
      <p class="adm-error" role="alert" data-json-error></p>
    </div>
    <div class="adm-actions">
      <button class="btn btn-primary" type="button" data-publish>${entry ? 'Опубликовать правки' : 'Создать персонажа'}</button>
      ${entry ? html`<a class="btn" href="#/characters/${entry.id}" target="_blank" rel="noopener">Открыть на сайте ↗</a>` : ''}
      ${entry ? html`<button class="btn adm-danger" type="button" data-delete>Удалить персонажа</button>` : ''}
    </div>
    <div class="adm-status" role="status" aria-live="polite" hidden></div>`);

  const panel = ctx.body.querySelector('.adm-status');
  const formRoot = ctx.body.querySelector('[data-form]');
  const jsonBox = ctx.body.querySelector('[data-json]');
  const jsonArea = jsonBox.querySelector('textarea');
  const jsonError = jsonBox.querySelector('[data-json-error]');
  const snapshot = (value) => JSON.stringify(cleanObject(value) ?? {});
  let saved = snapshot(start);
  let timer = 0;

  const form = schemaForm(formRoot, {
    schema,
    value: start,
    groups: GROUPS,
    labels: LABELS,
    readonly: entry ? ['id'] : [],
    widgets: {
      'ref:imageId': imageWidget(ctx),
      'ref:chapterRef': chapterRefWidget(ctx),
      'relations.*.id': choiceWidget(characters.filter((c) => c.id !== id).map((c) => ({ value: c.id, label: c.name }))),
      firstAppearance: choiceWidget(chapters),
    },
    onChange: () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (dirty()) drafts.write(draftKey, { value: form.value });
      }, 400);
    },
  });
  const dirty = () => snapshot(form.value) !== saved;

  draftBanner(ctx.body, draftKey, {
    matches: (d) => snapshot(d.value) === saved,
    restore: (d) => { form.value = d.value; },
  });

  for (const tab of ctx.body.querySelectorAll('[data-mode]')) {
    tab.addEventListener('click', () => {
      const json = tab.dataset.mode === 'json';
      ctx.body.querySelectorAll('[data-mode]').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
      if (json) jsonArea.value = JSON.stringify(cleanObject(form.value) ?? {}, null, 2);
      jsonBox.hidden = !json;
      formRoot.hidden = json;
      jsonError.textContent = '';
    });
  }
  ctx.body.querySelector('[data-apply-json]').addEventListener('click', () => {
    try {
      const value = JSON.parse(jsonArea.value);
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('нужен объект { … }');
      if (entry && value.id !== entry.id) throw new Error(`id менять нельзя (должен остаться «${entry.id}»)`);
      form.value = value;
      jsonError.textContent = '';
      ctx.body.querySelector('[data-mode="form"]').click();
    } catch (error) {
      jsonError.textContent = `JSON не разобран: ${error.message}`;
    }
  });

  ctx.body.querySelector('[data-publish]').addEventListener('click', async () => {
    if (!jsonBox.hidden) ctx.body.querySelector('[data-apply-json]').click();
    if (jsonError.textContent) return;
    const value = cleanObject(form.value) ?? {};
    const taken = new Set(characters.map((c) => c.id));
    if (!entry && !value.id && value.name) value.id = uniqueId(slugify(value.name), taken);
    const problems = [];
    if (!value.name) problems.push('Заполните имя.');
    if (!/^[a-z0-9-]+$/.test(value.id ?? '')) problems.push('Адрес — латиница, цифры и дефис (например, «kaern»).');
    if (!entry && taken.has(value.id)) problems.push(`Персонаж с адресом «${value.id}» уже есть.`);
    if (problems.length) {
      panel.hidden = false;
      panel.dataset.kind = 'error';
      panel.innerHTML = String(html`<ul class="adm-errors">${problems.map((p) => html`<li>${p}</li>`)}</ul>`);
      return;
    }
    const target = path ?? `content/characters/${value.id}.json`;
    const text = toJsonFile(orderLike(value, original, schema));
    const result = await runPublish(ctx, {
      message: `${entry ? 'Персонаж, правка' : 'Новый персонаж'}: ${value.name}`,
      apply: ({ files }) => files.set(target, text),
    }, panel);
    if (result && !result.unchanged) {
      saved = snapshot(value);
      drafts.clear(draftKey);
      if (!entry) ctx.navigate(`#/admin/characters/${value.id}`, { replace: true, flash: panel });
    }
  });

  ctx.body.querySelector('[data-delete]')?.addEventListener('click', async () => {
    const linked = characters.filter((c) => c.id !== id && JSON.parse(ctx.ws.files.get(c.file)).relations?.some((r) => r.id === id));
    const note = linked.length ? `\n\nСвязи с ним уберутся из анкет: ${linked.map((c) => c.name).join(', ')}.` : '';
    // eslint-disable-next-line no-alert
    if (!window.confirm(`Удалить персонажа «${entry.name}»?${note}`)) return;
    const result = await runPublish(ctx, {
      message: `Удалён персонаж: ${entry.name}`,
      apply: ({ files }) => {
        files.delete(path);
        for (const [file, text] of files) {
          if (!file.startsWith('content/characters/') || file === SCHEMA_PATH) continue;
          const data = JSON.parse(text);
          if (!data.relations?.some((r) => r.id === id)) continue;
          data.relations = data.relations.filter((r) => r.id !== id);
          if (!data.relations.length) delete data.relations;
          files.set(file, toJsonFile(data));
        }
      },
    }, panel);
    if (result) {
      saved = snapshot(form.value);
      drafts.clear(draftKey);
      ctx.navigate('#/admin/characters', { flash: panel });
    }
  });

  ctx.onLeave(guardUnsaved(dirty));
}
