/**
 * Анкета персонажа (схема v3.1): арт, характеристики, шкалы силы, эволюция оружия,
 * способности, биография, связи (кликабельные), путь, факты, тайны, анкеты с артов.
 */
import { getJSON, getContentJSON } from '../core/data.js';
import { html, raw, loadStyle, setTitle } from '../core/dom.js';
import { loadImageManifest, imageTag } from '../core/images.js';
import { renderInline } from '../lib/markdown.js';
import { createLinkResolver } from '../lib/links.js';
import {
  labeledRows, STAT_LABELS, APPEARANCE_LABELS, COMBAT_LABELS, powerRows, relationCards,
} from '../lib/characters.js';
import { emblem, icons } from '../ui/icons.js';
import { openImage } from '../ui/lightbox.js';
import { gateBlock } from '../ui/spoiler-gates.js';

function notFound(root, id) {
  setTitle('Персонаж не найден');
  root.innerHTML = String(html`
    <div class="page">
      <div class="state">
        ${raw(emblem)}
        <h1 tabindex="-1">Такого персонажа нет</h1>
        <p>Анкета «${id}» не найдена. Возможно, ссылка устарела.</p>
        <a class="btn" href="#/characters">Все персонажи</a>
      </div>
    </div>`);
}

function definitionList(rows, rich, className = 'facts') {
  if (!rows.length) return '';
  return html`<dl class="${className}">${rows.map((r) => html`<div><dt>${r.label}</dt><dd>${rich(r.value)}</dd></div>`)}</dl>`;
}

function meters(rows) {
  if (!rows.length) return '';
  return html`
    <div class="meters" aria-label="Шкалы силы">
      ${rows.map((r) => html`
        <div class="meter" role="img" aria-label="${r.label}: ${r.value} из 10">
          <span class="meter-label">${r.label}</span>
          <span class="meter-track" aria-hidden="true"><span style="--value:${r.value}"></span></span>
          <span class="meter-value" aria-hidden="true">${r.value}</span>
        </div>`)}
    </div>`;
}

/** Блок, скрытый до главы (unlockChapter), — плашка «Скрыто до Главы N» вместо содержимого. */
const gated = (unlock, content) => raw(gateBlock(unlock, String(content)));

let groupCounter = 0;
/** Способность в <dl>: название и описание скрываются вместе (обёртка внутри dt и dd, чтобы не ломать список). */
function skillItem(k, rich) {
  if (k.unlockChapter === undefined) return html`<div><dt>${k.name}</dt>${k.text ? html`<dd>${rich(k.text)}</dd>` : ''}</div>`;
  const group = `skill-${(groupCounter += 1)}`;
  const part = (content) => raw(gateBlock(k.unlockChapter, String(content), { tag: 'span', group }));
  return html`<div><dt>${part(html`${k.name}`)}</dt>${k.text ? html`<dd>${part(rich(k.text))}</dd>` : ''}</div>`;
}

function sheetSections(sections, rich) {
  return html`${sections.map((s) => gated(s.unlockChapter, html`
    <section class="sheet-section">
      <h4>${s.title}</h4>
      ${s.fields ? html`<dl class="facts facts-compact">${s.fields.map((f) => html`<div><dt>${f.label}</dt><dd>${rich(f.value)}</dd></div>`)}</dl>` : ''}
      ${s.list ? html`<ul class="bullets">${s.list.map((item) => html`<li>${rich(item)}</li>`)}</ul>` : ''}
      ${s.text ? html`<p>${rich(s.text)}</p>` : ''}
      ${s.skills ? html`<dl class="skills">${s.skills.map((k) => skillItem(k, rich))}</dl>` : ''}
    </section>`))}`;
}

export async function mount(root, { params }) {
  const [index, codex] = await Promise.all([
    getJSON('characters'),
    getJSON('codex'),
    loadImageManifest(),
    loadStyle('src/styles/views/characters.css'),
  ]);
  const entry = index.characters.find((c) => c.id === params.id);
  if (!entry) {
    notFound(root, params.id);
    return;
  }
  const data = await getContentJSON(entry.file, entry.hash);
  const c = { ...data, relatedBy: entry.relatedBy };
  setTitle(c.name, 'Персонажи');

  const resolveLink = createLinkResolver({ characters: index.characters, articles: codex.articles });
  const rich = (text) => raw(renderInline(text, { resolveLink }));
  const quote = (text) => raw(renderInline(text, { resolveLink, quoteDepth: 1 }));

  const stats = labeledRows(c.stats, STAT_LABELS);
  const power = powerRows(c.power);
  const combat = labeledRows(c.combat, COMBAT_LABELS);
  const appearance = labeledRows(c.appearance, APPEARANCE_LABELS);
  const relations = relationCards(c, index.characters);
  const otherNames = [c.fullName, ...(c.aliases ?? [])].filter((n) => n && n !== c.name);

  // Разделы анкеты: показываются только заполненные.
  const sections = [];
  const add = (id, title, body) => body && sections.push({ id, title, body });

  add('summary', 'Описание', c.summary && html`<p class="lead">${rich(c.summary)}</p>`);
  add('character', 'Характер', (c.personality || c.traits?.length) && html`
    ${c.personality ? html`<p>${rich(c.personality)}</p>` : ''}
    ${c.traits?.length ? html`<ul class="bullets">${c.traits.map((t) => html`<li>${rich(t)}</li>`)}</ul>` : ''}`);
  add('story', 'История', c.biography && html`<p>${rich(c.biography)}</p>`);
  add('combat', 'В бою', (combat.length || c.weapons?.length || c.skills?.length) && html`
    ${c.weapons?.length ? html`
      <h3>Эволюция оружия</h3>
      <ol class="weapon-chain">
        ${c.weapons.map((w, i) => html`
          <li${i === c.weapons.length - 1 ? raw(' class="is-current"') : ''}>
            ${gated(w.unlockChapter, html`
              <span class="weapon-name">${w.name}</span>
              ${w.since ? html`<span class="weapon-since">${w.since}</span>` : ''}
              ${w.note ? html`<span class="weapon-note">${rich(w.note)}</span>` : ''}`)}
          </li>`)}
      </ol>` : ''}
    ${combat.length ? definitionList(combat, rich) : ''}
    ${c.skills?.length ? html`
      <h3>Способности</h3>
      <dl class="skills">${c.skills.map((k) => skillItem(k, rich))}</dl>` : ''}`);
  add('appearance', 'Внешность', appearance.length && definitionList(appearance, rich));
  add('relations', 'Связи', relations.length && html`
    <ul class="relations">
      ${relations.map((r) => html`
        <li>
          ${gated(r.unlockChapter, html`
          <a class="relation" href="#/characters/${r.id}">
            <span class="relation-portrait">${raw(imageTag(r.portrait, { alt: '', sizes: '4.5rem' }))}</span>
            <span class="relation-name">${r.name}</span>
            <span class="relation-text">${r.reverse ? html`<span class="relation-reverse">Из анкеты персонажа:</span> ` : ''}${rich(r.relation)}</span>
          </a>`)}
        </li>`)}
    </ul>`);
  add('path', 'Путь', c.timeline?.length && html`<ol class="path">${c.timeline.map((t) => html`<li>${rich(t)}</li>`)}</ol>`);
  add('trivia', 'Интересные факты', c.trivia?.length && html`<ul class="bullets">${c.trivia.map((t) => html`<li>${rich(t)}</li>`)}</ul>`);
  add('secrets', 'Тайны', c.secrets?.length && html`
    <p class="muted">Здесь могут быть спойлеры. Нажмите на скрытый текст, чтобы прочитать.</p>
    <ul class="bullets">${c.secrets.map((t) => html`<li><span class="spoiler" tabindex="0" role="button" aria-label="Спойлер — нажмите, чтобы показать">${rich(t)}</span></li>`)}</ul>`);
  add('sheets', 'Анкеты с артов', c.sheets?.length && html`
    ${c.sheets.map((sheet) => html`
      <article class="sheet">
        <button class="sheet-art" type="button" data-image="${sheet.image}" data-caption="${sheet.title ?? c.name}" aria-label="Открыть арт «${sheet.title ?? c.name}» целиком">
          ${raw(imageTag(sheet.image, { alt: '', sizes: '(min-width: 60rem) 14rem, 38vw' }))}
        </button>
        <div class="sheet-body">
          <h3>${sheet.title ?? c.name}</h3>
          ${sheet.subtitle ? html`<p class="sheet-sub">${sheet.subtitle}</p>` : ''}
          ${sheet.tagline ? html`<p class="sheet-sub">${sheet.tagline}</p>` : ''}
          ${sheet.quote ? html`<blockquote class="sheet-quote"><p>${quote(sheet.quote)}</p></blockquote>` : ''}
          ${sheet.note ? html`<p class="muted">${sheet.note}</p>` : ''}
          ${sheet.sections?.length ? html`
            <details class="sheet-details">
              <summary>Расшифровка анкеты</summary>
              ${sheetSections(sheet.sections, rich)}
            </details>` : ''}
        </div>
      </article>`)}`);

  const others = index.characters.filter((o) => o.id !== c.id).slice(0, 8);
  const art = c.hero ?? c.portrait;

  root.innerHTML = String(html`
    <div class="page profile">
      <nav class="crumbs" aria-label="Навигация"><a href="#/characters">Персонажи</a><span aria-hidden="true">/</span><span>${c.name}</span></nav>

      <header class="profile-hero">
        <figure class="profile-art frame">
          <button type="button" class="profile-art-open" data-image="${art}" data-caption="${c.name}" aria-label="Открыть арт крупно">
            ${raw(imageTag(art, { alt: c.name, sizes: '(min-width: 60rem) 24rem, 100vw', eager: true }))}
          </button>
        </figure>
        <div class="profile-head">
          ${c.role ? html`<p class="profile-role">${c.role}</p>` : ''}
          <h1 tabindex="-1">${c.name}</h1>
          ${otherNames.length ? html`<p class="profile-aka">Также: ${otherNames.join(', ')}</p>` : ''}
          <p class="share-row"><button class="share-button" type="button" data-share>${raw(icons.share)}<span>Поделиться</span></button></p>
          ${c.quote ? html`<blockquote class="profile-quote"><p>${quote(c.quote)}</p></blockquote>` : ''}
          ${c.teaser && !c.summary ? html`<p class="profile-teaser">${rich(c.teaser)}</p>` : ''}
          ${definitionList(stats, rich, 'facts profile-stats')}
          ${meters(power)}
        </div>
      </header>

      ${sections.length > 2 ? html`
        <nav class="profile-nav" aria-label="Разделы анкеты">
          ${sections.map((s) => html`<button type="button" class="chip" data-jump="${s.id}">${s.title}</button>`)}
        </nav>` : ''}

      ${sections.map((s) => html`
        <section class="profile-section" id="section-${s.id}" aria-labelledby="h-${s.id}">
          <h2 id="h-${s.id}">${s.title}</h2>
          ${s.body}
        </section>`)}

      ${others.length ? html`
        <section class="profile-section profile-others" aria-labelledby="h-others">
          <h2 id="h-others">Другие персонажи</h2>
          <ul class="others">
            ${others.map((o) => html`
              <li><a href="#/characters/${o.id}">
                <span class="others-portrait">${raw(imageTag(o.portrait, { alt: '', sizes: '6rem' }))}</span>
                <span>${o.name}</span>
              </a></li>`)}
          </ul>
        </section>` : ''}
    </div>`);

  const page = root.querySelector('.profile');
  page.addEventListener('click', (event) => {
    const jump = event.target.closest('[data-jump]');
    if (jump) {
      // Прокрутка к разделу без смены адреса (адрес — это маршрут страницы)
      page.querySelector(`#section-${jump.dataset.jump}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const opener = event.target.closest('[data-image]');
    if (opener) openImage(opener.dataset.image, { caption: opener.dataset.caption });
  });
}
