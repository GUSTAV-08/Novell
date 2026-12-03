/**
 * Админка → Галерея: загрузка нового арта прямо из браузера, привязка к главе и персонажам,
 * замена картинки и удаление. Картинка готовится здесь же (WebP нескольких ширин, превью,
 * карточка для соцсетей) и уходит одним коммитом вместе с обновлёнными индексами.
 * Safari не умеет кодировать WebP: оттуда уходит только оригинал, остальное делает автосборка на GitHub.
 */
import { html, raw } from '../core/dom.js';
import { slugify } from '../lib/slug.js';
import { KIND_LABELS } from '../lib/gallery.js';
import { cleanObject, toJsonFile, uniqueId } from './authoring.js';
import {
  prepareArt, imageFiles, deferredRemovals, takenImageIds, extensionOf, ART_FOLDERS, MAX_UPLOAD, webpSupported,
} from './imaging.js';
import { input, select, readForm, thumb, runPublish, guardUnsaved } from './ui.js';
import { loadDeployStatus, branchWarning } from './deploy.js';

const GALLERY_PATH = 'content/gallery/gallery.json';

const readGallery = (files) => JSON.parse(files.get(GALLERY_PATH) ?? '{"items":[]}');
const SERVER_NOTE = 'Сайт подготовит её за 2–3 минуты';
/** Оригинал загружен, а лёгких версий ещё нет — их делает автосборка на GitHub. */
const pending = (ctx, imageId) => Boolean(imageId) && !ctx.ws.imageManifest.images?.[imageId];

export function render(ctx, { a }) {
  if (!a) return list(ctx);
  return editor(ctx, a === 'new' ? null : a);
}

/* ---------------- Список ---------------- */

function list(ctx) {
  const { items } = readGallery(ctx.ws.files);
  ctx.body.innerHTML = String(html`
    <div class="adm-toolbar"><a class="btn btn-primary" href="#/admin/gallery/new">Загрузить арт</a></div>
    <ul class="adm-cards adm-cards-art">
      ${items.map((item) => html`
        <li><a class="adm-card adm-art" href="#/admin/gallery/${item.id}">
          ${item.image ? raw(thumb(ctx, item.image, { width: 400, alt: '' })) : html`<span class="adm-thumb adm-thumb-missing" aria-hidden="true"></span>`}
          <span class="adm-person-name">${item.title}</span>
          <span class="adm-list-meta">${item.planned ? 'Заготовка — нет картинки' : pending(ctx, item.image) ? 'Обрабатывается на сервере' : KIND_LABELS[item.kind] ?? item.kind ?? ''}</span>
        </a></li>`)}
    </ul>`);
}

/* ---------------- Арт ---------------- */

/** Где ещё используется картинка: удалять её файлы можно, только если больше нигде. */
function imageUsage(ctx, imageId, exceptGalleryId) {
  const uses = [];
  for (const c of ctx.build.outputs['characters.json'].characters) {
    const data = JSON.parse(ctx.ws.files.get(c.file));
    const ids = [data.portrait, data.hero, ...(data.images ?? []), ...(data.sheets ?? []).map((s) => s.image)];
    if (ids.includes(imageId)) uses.push(`анкета «${c.name}»`);
  }
  for (const a of ctx.build.outputs['codex.json'].articles) if (a.image === imageId) uses.push(`статья «${a.title}»`);
  for (const v of ctx.build.outputs['book.json'].volumes) if (v.cover === imageId) uses.push(`обложка «${v.title}»`);
  for (const l of ctx.build.outputs['map.json'].layers ?? []) if (l.image === imageId) uses.push(`карта «${l.name}»`);
  for (const item of readGallery(ctx.ws.files).items) if (item.image === imageId && item.id !== exceptGalleryId) uses.push(`арт «${item.title}»`);
  return uses;
}

function chapterOptions(ctx) {
  return [{ value: '', label: 'Не привязан к главе' }, ...ctx.build.outputs['book.json'].volumes.flatMap((v) => v.chapters.map((c) => ({
    value: `${v.number}/${c.id}`,
    label: `${v.title}: ${[c.label, c.title].filter(Boolean).join('. ')}`,
  })))];
}

function editor(ctx, id) {
  const gallery = readGallery(ctx.ws.files);
  const item = id ? gallery.items.find((i) => i.id === id) : null;
  if (id && !item) {
    ctx.body.innerHTML = String(html`<p class="adm-empty">Арт не найден. <a href="#/admin/gallery">К галерее</a></p>`);
    return;
  }
  const characters = ctx.build.outputs['characters.json'].characters;
  const figureIn = item ? ctx.build.outputs['book.json'].volumes.flatMap((v) => v.chapters.filter((c) => c.figures.includes(item.id)).map((c) => `${v.title}, ${c.label}`)) : [];
  const chapterValue = item?.volume !== undefined && item?.chapter !== undefined ? `${item.volume}/${item.chapter}` : '';
  const needsFile = !item?.image;

  ctx.body.innerHTML = String(html`
    <nav class="crumbs" aria-label="Навигация"><a href="#/admin/gallery">Галерея</a><span aria-hidden="true">/</span><span>${item ? item.title : 'Новый арт'}</span></nav>
    <form class="adm-form adm-card adm-art-form" novalidate>
      <div class="adm-art-image">
        <div class="adm-art-preview" data-preview>${item?.image ? raw(thumb(ctx, item.image, { width: 800, alt: item.title })) : html`<span class="adm-thumb adm-thumb-missing" aria-hidden="true"></span>`}</div>
        ${pending(ctx, item?.image) ? html`<p class="adm-hint">Картинка обрабатывается на сервере: лёгкие версии появятся через 2–3 минуты после публикации.</p>` : ''}
        <div class="adm-field">
          <label class="adm-label" for="adm-art-file">${item?.image ? 'Заменить картинку' : 'Картинка'}</label>
          <input class="field adm-file" id="adm-art-file" name="file" type="file" accept="image/jpeg,image/png,image/webp" ${needsFile && !item ? 'required' : ''}>
          <p class="adm-hint">JPG, PNG или WebP до ${MAX_UPLOAD / 1048576} МБ. Сайт сам сделает лёгкие версии для телефонов и карточку для соцсетей.</p>
          <p class="adm-hint" data-webp hidden>Этот браузер не умеет сохранять WebP (так ведёт себя Safari): картинку подготовит сервер после публикации — это 2–3 минуты.</p>
          <p class="adm-warn" data-deploy-warning hidden></p>
        </div>
        ${item ? '' : select({ name: 'folder', label: 'Папка', value: 'scenes', options: ART_FOLDERS })}
      </div>
      <div class="adm-art-fields">
        ${input({ name: 'title', label: 'Название', value: item?.title ?? '', attrs: 'required maxlength="120"' })}
        <div class="adm-row">
          ${input({ name: 'label', label: 'Подпись над названием', value: item?.label ?? '', hint: 'Например «Концепт-арт» или «Глава 12»' })}
          ${select({ name: 'kind', label: 'Вид', value: item?.kind ?? 'scene', options: Object.entries(KIND_LABELS).map(([value, label]) => ({ value, label })) })}
        </div>
        ${select({ name: 'chapter', label: 'Глава', value: chapterValue, options: chapterOptions(ctx), hint: 'Под артом появится ссылка «Читать главу». Чтобы показать арт внутри текста главы, вставьте его в редакторе главы.' })}
        <fieldset class="adm-fieldset">
          <legend>Кто на арте</legend>
          <div class="adm-checks">
            ${characters.map((c) => html`<label class="adm-check"><input type="checkbox" name="char:${c.id}" ${(item?.characters ?? []).includes(c.id) ? 'checked' : ''}> <span>${c.name}</span></label>`)}
          </div>
        </fieldset>
        ${item ? '' : input({ name: 'id', label: 'Адрес арта', value: '', attrs: 'pattern="[a-z0-9-]+" spellcheck="false"', hint: 'Латиница и дефис; заполнится из названия. Используется в ![[адрес]] для вставки в главу.' })}
        ${figureIn.length ? html`<p class="adm-hint">Показан в тексте: ${figureIn.join('; ')}.</p>` : ''}
      </div>
      <div class="adm-actions">
        <button class="btn btn-primary" type="submit">${item ? 'Опубликовать правки' : 'Опубликовать арт'}</button>
        ${item && !item.planned ? html`<a class="btn" href="#/gallery/${item.id}" target="_blank" rel="noopener">Открыть на сайте ↗</a>` : ''}
        ${item ? html`<button class="btn adm-danger" type="button" data-delete>Удалить из галереи</button>` : ''}
      </div>
      <div class="adm-status" role="status" aria-live="polite" hidden></div>
    </form>`);

  const form = ctx.body.querySelector('form');
  const panel = form.querySelector('.adm-status');
  const fileInput = form.querySelector('[name="file"]');
  const previewEl = form.querySelector('[data-preview]');
  const idInput = form.querySelector('[name="id"]');
  let idTouched = false;
  let objectUrl = null;
  let dirty = false;

  webpSupported().then(async (ok) => {
    form.querySelector('[data-webp]').hidden = ok;
    if (ok || (await loadDeployStatus(ctx)).kind !== 'branch') return;
    const warning = form.querySelector('[data-deploy-warning]');
    warning.innerHTML = String(branchWarning(ctx, 'картинка'));
    warning.hidden = false;
  });
  form.addEventListener('input', (event) => {
    dirty = true;
    if (event.target === idInput) idTouched = true;
    if (idInput && event.target.name === 'title' && !idTouched) idInput.value = slugify(event.target.value).slice(0, 60);
  });
  fileInput.addEventListener('change', () => {
    const file = fileInput.files[0];
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = file ? URL.createObjectURL(file) : null;
    if (file) previewEl.innerHTML = String(html`<img class="adm-thumb" src="${objectUrl}" alt="Новая картинка">`);
    if (file && !form.querySelector('[name="title"]').value) {
      const name = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
      const titleInput = form.querySelector('[name="title"]');
      titleInput.value = name.charAt(0).toUpperCase() + name.slice(1);
      titleInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = readForm(form);
    const file = fileInput.files[0] ?? null;
    const problems = [];
    if (!data.title.trim()) problems.push('Заполните название.');
    if (!item && !file) problems.push('Выберите картинку.');
    if (file && !extensionOf(file)) problems.push('Картинка должна быть в формате JPG, PNG или WebP.');
    const galleryIds = new Set(gallery.items.map((i) => i.id));
    const itemId = item?.id ?? (data.id?.trim() || slugify(data.title).slice(0, 60));
    if (!item && !/^[a-z0-9-]+$/.test(itemId)) problems.push('Адрес арта — латиница, цифры и дефис.');
    if (!item && galleryIds.has(itemId)) problems.push(`Арт с адресом «${itemId}» уже есть — выберите другой (например, ${uniqueId(itemId, galleryIds)}).`);
    if (problems.length) {
      panel.hidden = false;
      panel.dataset.kind = 'error';
      panel.innerHTML = String(html`<ul class="adm-errors">${problems.map((p) => html`<li>${p}</li>`)}</ul>`);
      return;
    }

    // Картинка: заменяем на месте (тот же id) или заводим новую в выбранной папке
    let prepared = null;
    let imageId = item?.image ?? null;
    if (file) {
      if (!imageId) imageId = uniqueId(`${data.folder || 'scenes'}/${itemId}`, takenImageIds(ctx.ws.imageManifest, ctx.ws.tree.keys()));
      panel.hidden = false;
      panel.dataset.kind = 'busy';
      try {
        prepared = await prepareArt(file, imageId, { onStatus: (text) => { panel.textContent = text; } });
      } catch (error) {
        panel.dataset.kind = 'error';
        panel.textContent = error.message;
        return;
      }
    }
    const [volume, chapter] = data.chapter ? data.chapter.split('/') : [];
    const characterIds = characters.filter((c) => data[`char:${c.id}`]).map((c) => c.id);
    const updates = {
      title: data.title.trim(),
      label: data.label.trim() || undefined,
      kind: data.kind,
      image: imageId ?? undefined,
      volume: volume !== undefined ? Number(volume) : undefined,
      chapter: chapter !== undefined ? (/^\d+$/.test(chapter) ? Number(chapter) : chapter) : undefined,
      characters: characterIds.length ? characterIds : undefined,
    };
    const newPaths = new Set(prepared?.uploads.map((u) => u.path) ?? []);
    let removals = [];
    if (prepared && item?.image) {
      removals = prepared.deferred
        ? deferredRemovals(imageId, ctx.ws.tree.keys(), newPaths) // прежние WebP показываются, пока сервер готовит новые
        : imageFiles(imageId, ctx.ws.tree.keys()).filter((p) => !newPaths.has(p));
    }
    const result = await runPublish(ctx, {
      message: `${item ? 'Галерея, правка' : 'Галерея, новый арт'}: ${updates.title}`,
      uploads: prepared?.uploads ?? [],
      removals,
      apply: ({ files, manifest }) => {
        if (prepared?.entry) manifest.images[imageId] = prepared.entry;
        const next = readGallery(files);
        const index = next.items.findIndex((i) => i.id === itemId);
        const base = index === -1 ? { id: itemId } : next.items[index];
        const merged = { ...base, ...updates };
        if (merged.image) delete merged.planned;
        for (const key of ['label', 'volume', 'chapter', 'characters']) if (updates[key] === undefined) delete merged[key];
        const clean = cleanObject(merged);
        if (index === -1) next.items.push(clean);
        else next.items[index] = clean;
        files.set(GALLERY_PATH, toJsonFile(next));
      },
    }, panel);
    if (result && !result.unchanged) {
      dirty = false;
      if (prepared?.deferred) panel.insertAdjacentHTML('afterbegin', String(html`<p class="adm-status-text"><strong>Картинка загружена.</strong> ${SERVER_NOTE}${item ? ', до этого в галерее остаётся прежняя' : ' — тогда арт и появится в галерее'}.</p>`));
      if (prepared && objectUrl) {
        ctx.localPreviews.set(imageId, objectUrl); // до выкладки сайта миниатюра берётся из браузера
        objectUrl = null;
      }
      if (!item) ctx.navigate(`#/admin/gallery/${itemId}`, { replace: true, flash: panel });
    }
  });

  form.querySelector('[data-delete]')?.addEventListener('click', async () => {
    const uses = item.image ? imageUsage(ctx, item.image, item.id) : [];
    const removeFiles = item.image && uses.length === 0;
    const notes = [
      figureIn.length ? `Арт вставлен в текст (${figureIn.join('; ')}) — там он пропадёт.` : '',
      item.image && !removeFiles ? `Файлы картинки останутся: она используется ещё — ${uses.join(', ')}.` : '',
      removeFiles ? 'Файлы картинки тоже удалятся.' : '',
    ].filter(Boolean).join('\n');
    // eslint-disable-next-line no-alert
    if (!window.confirm(`Удалить «${item.title}» из галереи?${notes ? `\n\n${notes}` : ''}`)) return;
    const result = await runPublish(ctx, {
      message: `Галерея, удалён арт: ${item.title}`,
      removals: removeFiles ? imageFiles(item.image, ctx.ws.tree.keys()) : [],
      apply: ({ files, manifest }) => {
        const next = readGallery(files);
        next.items = next.items.filter((i) => i.id !== item.id);
        files.set(GALLERY_PATH, toJsonFile(next));
        if (removeFiles) delete manifest.images[item.image];
      },
    }, panel);
    if (result) {
      dirty = false;
      ctx.navigate('#/admin/gallery', { flash: panel });
    }
  });

  ctx.onLeave(guardUnsaved(() => dirty));
}
