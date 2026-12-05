# Этап 8 «Рост» Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Полнотекстовые страницы `s/` для поисковиков, IndexNow и коды подтверждения поисковиков, анонсы новых глав в Telegram из Actions, подписка у читателя, исправления аудита.

**Architecture:** Новый чистый модуль `src/lib/static-pages.js` (без Node API и DOM) строит все страницы `s/`, sitemap и файл ключа IndexNow; его вызывает единый сборщик `src/lib/indexer.js` (CLI и админка). Анонсы: состояние `data/announced.json` ведёт `tools/autobuild.mjs` (job «Сборка»), рассылку после выкладки делает `tools/announce.mjs` (job «Выкладка»), чистая логика — `tools/lib/announce.mjs`.

**Tech Stack:** ES-модули, `node:test`, Playwright (`npm i --no-save`, только проверка), GitHub Actions, Telegram Bot API, IndexNow.

**Spec:** `docs/superpowers/specs/2026-12-03-stage-8-growth-design.md`

## Global Constraints

- Никаких новых зависимостей в `package.json`; инструменты проверки — `npm i --no-save`.
- `src/lib/**` — чистые ES-модули: ни `node:*`, ни `document`/`window`/`localStorage` на уровне модуля (сборщик работает и в админке).
- Новые ключи хранилища — только в `DEFAULTS` (`src/core/store.js`); этот план новых ключей не вводит.
- Имена файлов — латиницей; интерфейс и тексты — по-русски.
- Канон не трогаем: Драйнорд, Эльвира, Шион, Бальмунг, структура томов.
- Запуск workflow «Сайт» по расписанию не падает никогда; анонсы не роняют ни один запуск.
- Спойлеры (`||sp:…||`, `unlockChapter`), черновики и запланированные главы не попадают в `s/`, sitemap, поиск, Telegram.
- Адреса `s/<маршрут>.html` не меняются.
- Коммиты оканчиваются строками `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` и `Claude-Session: https://claude.ai/code/session_0189bDWZnrb5XM5eZA3EAKyp`.

## Review Focus

1. Спойлер в главе (`||sp:69|…||`, `||sp:future|…||`) или в анкете/статье — на статической странице только плашка без текста (тест в Task 3 и Task 4).
2. Вернувшийся читатель уходит в приложение на тот же маршрут, новый — нет; у разделов (`s/read.html` → `#/read`, `s/codex/myths.html` → `#/codex/myths`) цель верная (тест Task 3/4, Playwright в Task 9).
3. Все относительные ссылки и картинки на страницах любой глубины (`s/read.html` и `s/read/1/12.html`) ведут на существующие файлы (тест-проверка ссылок в Task 5).
4. Тестовая глава опубликована и удалена, потом вышла настоящая с тем же номером — настоящая анонсируется; первый запуск ничего не шлёт (тест Task 8).
5. Telegram без токена, с ответом 403 или без сети — запуск зелёный, токен нигде не печатается (тест Task 8).

---

### Task 1: Исправления аудита

**Files:**
- Modify: `src/lib/indexer.js` (проверки формы JSON у персонажей, галереи, категорий Кодекса, слоёв карты; `buildSearch` без спойлеров)
- Modify: `src/lib/news.js` (`describeNext` — год)
- Modify: `src/lib/book.js` (+`readingTimeText`), `src/views/toc.js` (использует его)
- Test: `tests/indexer.test.mjs`, `tests/news.test.mjs`, `tests/book.test.mjs`

**Interfaces:**
- Produces: `readingTimeText(words: number): string` в `src/lib/book.js` («1 минута чтения» … «6 часов чтения»; при `words > 0` — не меньше 1 минуты).

- [ ] **Step 1: Failing tests**
  - `indexer.test.mjs` «кривой JSON — ошибка с файлом и полем, а не исключение»: таблица случаев поверх `fixture()` — `gallery.json` `{"items":[null]}`, `{"items":"x"}`, персонаж с `relations: "elvira"`, `aliases: 5`, `trivia: {}`, `stats: []`, `categories.json` `{"categories":[null]}`, `map.json` `{"layers":[5]}`; для каждого `assert.doesNotThrow(() => buildIndexes(...))` и `errors.some((e) => e.includes(<файл>))`.
  - «поиск по Кодексу не находит слова из спойлера»: статья `Тайна ||sp:5|Гномья секира|| хранится.` → в `search.json` у статьи `text` нет `гномья`, есть `тайна`.
  - `news.test.mjs` «следующая глава в другом году — с годом»: `describeNext({ at: '2027-01-01T13:00:00Z' }, Date.parse('2026-12-30T10:00:00Z'), { timeZone: 'Asia/Yekaterinburg' }).when` содержит `2027`; в том же году — без года (прежний тест).
  - `book.test.mjs` «время чтения не меньше минуты»: `readingTimeText(20) === '1 минута чтения'`, `readingTimeText(170 * 5) === '5 минут чтения'`, `readingTimeText(170 * 120) === '2 часа чтения'`.
- [ ] **Step 2: Run** `node --test tests/indexer.test.mjs tests/news.test.mjs tests/book.test.mjs` — Expected: новые тесты FAIL (TypeError/нет экспорта/нет года).
- [ ] **Step 3: Implement.** Проверки — маленькие помощники `expectArray(ctx, value, where, field)` / `expectObject(...)` в `indexer.js`, неверное поле — ошибка «`<файл>`: поле `<поле>` должно быть списком/объектом», элемент списка не объект — «элемент N — не объект», такой элемент пропускается. Поиск — `excerpt(…, { spoilers: 'hide' })` для статей и текстовых полей персонажей. `describeNext` — год, если год `at` ≠ год `now` в `timeZone`. `readingTime` из `toc.js` переезжает в `book.js` как `readingTimeText` с `Math.max(1, …)` при `words > 0`.
- [ ] **Step 4: Run** `npm test` — Expected: всё зелёное; `node tools/build.mjs --check` — без ошибок.
- [ ] **Step 5: Commit** «Аудит: сборщик не падает на кривом JSON, год у следующей главы, поиск без спойлеров».

### Task 2: Общие помощники для статических страниц

**Files:**
- Create: `src/lib/hash.js` (`hashText` переезжает; `indexer.js` реэкспортирует)
- Create: `src/lib/images.js` (`IMAGE_ROOT`, `imageAttrs` переезжают; `src/core/images.js` реэкспортирует)
- Modify: `src/lib/spoilers.js` (экспорт `spoilerLabel(value, book): string`)
- Modify: `src/lib/markdown.js` (`renderInline`: режим `spoilers: 'static'` + опция `spoilerLabel(ref): string`)
- Modify: `src/lib/links.js` (`createLinkResolver(sources, { toHref = (route) => '#/' + route })`)
- Test: `tests/markdown.test.mjs`, `tests/spoilers.test.mjs`, `tests/links.test.mjs` (дописать; файлов нет — создать)

**Interfaces:**
- Produces: `spoilerLabel(value, book)` — тот же текст, что у плашки («Скрыто до Главы 69», «Скрыто: события будущих глав»); `renderInline(text, { spoilers: 'static', spoilerLabel })` — `||sp:N|x||` → `<span class="sp-locked">Скрыто до Главы N</span>` без `x`, `||x||` → `<span class="sp" tabindex="0">x</span>`; `renderBlocks` передаёт опции в `renderInline` как сейчас; `createLinkResolver(..., { toHref })` — `route` вида `characters/<id>` или `codex/<cat>/<id>`.

- [ ] **Step 1: Failing tests** — `renderInline('А ||sp:69|тайна|| и ||шутка||', { spoilers: 'static', spoilerLabel: () => 'Скрыто до Главы 69' })` не содержит `тайна`, содержит `Скрыто до Главы 69` и `<span class="sp" tabindex="0">шутка</span>`; `spoilerLabel('future', book)` и `spoilerLabel(69, book)`; резолвер с `toHref: (r) => \`../s/${r}.html\`` даёт `../s/characters/hero.html` по имени и `../s/codex/myths/dragon.html` по пути; без опции — прежние `#/…`.
- [ ] **Step 2: Run** `node --test tests/markdown.test.mjs tests/spoilers.test.mjs tests/links.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** (переезды — без изменения поведения; старые импорты работают через реэкспорт).
- [ ] **Step 4: Run** `npm test` — Expected: всё зелёное.
- [ ] **Step 5: Commit** «Общие помощники: спойлеры для статики, ссылки, картинки и хэш в src/lib».

### Task 3: Модуль статических страниц, главы и оглавление

**Files:**
- Create: `src/lib/static-pages.js`
- Modify: `src/lib/indexer.js` (`buildSharePages`, `sharePage`, `ogTags`, `ogImage`, `sitemap` уходят в модуль; `buildIndexes` зовёт `buildStaticPages`)
- Test: `tests/static-pages.test.mjs` (новый; сборка через `buildIndexes(fixture())`, `fixture` — копия из `indexer.test.mjs` или общий `tests/helpers/fixture.mjs`)

**Interfaces:**
- Produces: `buildStaticPages(ctx, site, { book, bookBodies, characters, codex, codexBodies, gallery }) → { files: Record<string,string>, entries: { path: string, lastmod?: string, noindex?: boolean }[] }` (ctx — тот же объект сборщика: `imageManifest`, `warnings`); `ogTags(...)` (для `homeHead` в `indexer.js`); `staticPage({ site, route, title, description, image, imageAlt, type, breadcrumbs, body, jsonLd, noindex })` — общая вёрстка.
- Вёрстка: `<script>try{if(localStorage.getItem('freydr:v2')!==null)location.replace('<up>#/<route>')}catch(e){}</script>` в `<head>` (вместо прежнего безусловного `location.replace`); стили в `<head>`; `@font-face` EB Garamond/Forum из `<up>assets/fonts/`; шапка: `site.title` → `<up>` (приложение), «Оглавление · Персонажи · Кодекс · Галерея» → `s/read.html`, `s/characters.html`, `s/codex.html`, `s/gallery.html`, кнопка «Открыть в читалке» → `<up>#/<route>`; хлебные крошки; подвал «© {copyrightYear} {author} · {title}»; `<link rel="alternate" type="application/rss+xml" href="<up>feed.xml">`.
- Глава `s/read/<v>/<id>.html`: kicker — `volume.title`; `<h1>` — «Глава 12. След взрослого»; текст — `renderBlocks(chapterBlocks(source), { skipH1: true, spoilers: 'static', spoilerLabel, resolveLink, resolveFigure })`; иллюстрация — `<figure>` с `<img src srcset sizes width height alt loading="lazy">` (`imageAttrs`, пути с `<up>`); навигация «← предыдущая · Оглавление · следующая →» (через границу тома — «Том I · Глава 72…»); блок «Читать в приложении» (закладки, прогресс, темы, офлайн) с кнопкой и подпиской (Telegram из `site.telegram`, если задан; RSS); JSON-LD `Chapter` (`name`, `url`, `inLanguage: 'ru'`, `datePublished` — дата `publishedAt`, `isPartOf: Book {name, author, url}`) и `BreadcrumbList`.
- Оглавление `s/read.html` (маршрут `read`): аннотация, тома со списками глав (ссылки), JSON-LD `Book`.
- Черновики и запланированные главы страниц не получают никогда (в том числе при `drafts: true`).

- [ ] **Step 1: Failing tests** (`static-pages.test.mjs`):
  - «глава — полный текст, без переадресации для нового читателя»: файл `s/read/1/1.html` содержит текст абзаца главы, `localStorage.getItem('freydr:v2')`, `location.replace('../../../#/read/1/1')`, не содержит безусловного `<script>location.replace`.
  - «спойлер в главе — только плашка»: глава с `||sp:future|Бальмунг||` → нет `Бальмунг`, есть `Скрыто: события будущих глав`.
  - «соседние главы и оглавление»: в `s/read/1/0.html` ссылка `1.html` с «Глава 1. Кадр»; в `s/read/1/1.html` — `0.html` и `../../read.html`.
  - «черновик и запланированная глава — без страниц, даже в drafts»: `buildIndexes(fixture({ ...draft, ...scheduled }), { drafts: true, now })` → нет `s/read/1/<id>.html` для них.
  - «оглавление»: `s/read.html` ссылается на `read/1/0.html` и `read/1/1.html`, цель переадресации `../#/read`, есть `"@type":"Book"`.
  - «JSON-LD читается»: содержимое каждого `<script type="application/ld+json">` проходит `JSON.parse`.
- [ ] **Step 2: Run** `node --test tests/static-pages.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** `src/lib/static-pages.js`; перенос из `indexer.js` без изменения адресов и Open Graph (старые тесты превью и RSS остаются зелёными).
- [ ] **Step 4: Run** `npm test` — Expected: всё зелёное; `node tools/build.mjs` — страницы пересобраны; глазами: `s/read/1/12.html` в браузере (Playwright-скриншот телефона).
- [ ] **Step 5: Commit** «Страницы для поисковиков: полный текст глав и оглавление».

### Task 4: Анкеты, Кодекс, галерея и разделы

**Files:**
- Modify: `src/lib/static-pages.js`
- Test: `tests/static-pages.test.mjs`

**Interfaces:**
- Consumes: `staticPage`, `renderInline/renderBlocks` со `spoilers: 'static'`, резолвер ссылок на `s/`.
- Produces: `s/characters/<id>.html`, `s/characters.html`, `s/codex/<cat>/<id>.html`, `s/codex/<cat>.html`, `s/codex.html`, `s/gallery/<id>.html`, `s/gallery.html`; записи в `entries` (закрытая статья — `noindex: true`).
- Анкета: портрет (`imageAttrs`), роль, тизер, цитата, «Характер», «История», «Внешность» (пары ключ — значение), «Связи» (ссылки на анкеты), «Интересное» — только элементы без `unlockChapter`; строки — `renderInline` со `spoilers: 'static'`.
- Статья: текст (`parseBlocks(body, { mode: 'article' })`, `headingOffset: 0`), регион, источники («Впервые: Глава N» со ссылкой); закрытая `unlockChapter` — заголовок и «Статья откроется в приложении после Главы N.», `<meta name="robots" content="noindex, follow">`.
- Галерея: картинка (самая крупная ширина в `src`, `srcset`), подпись, ссылка на главу и анкеты; раздел — сетка превью.

- [ ] **Step 1: Failing tests:** анкета `hero` содержит тизер и ссылку `friend.html`, связь с `unlockChapter` не выводится, `||sp:…||` в биографии — плашка; статья `dragon` содержит текст и ссылку на `../../characters/hero.html`; статья с `unlockChapter: 5` — нет текста, есть `noindex`; `s/codex/myths.html` → цель `../../#/codex/myths`; `s/gallery/art.html` содержит `srcset`; `s/characters.html` ссылается на `characters/hero.html`.
- [ ] **Step 2: Run** `node --test tests/static-pages.test.mjs` — Expected: новые FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`; `node tools/build.mjs`.
- [ ] **Step 5: Commit** «Страницы для поисковиков: анкеты, Кодекс, галерея и разделы».

### Task 5: Sitemap, robots.txt, IndexNow-ключ, коды подтверждения, проверка ссылок

**Files:**
- Modify: `src/lib/static-pages.js` (`sitemapXml(site, entries)`, `robotsTxt(site)`, `indexNowKey(siteUrl): string`)
- Modify: `src/lib/indexer.js` (`isGeneratedPath` — ещё `s/*.txt`; `homeHead` — `seo.google`/`seo.yandex`)
- Modify: `tools/lib/ci.mjs` (`GENERATED_PATHS` += `robots.txt`)
- Create: `src/lib/social.js` (`parseVerification(input): string | '' | null`, `parseTelegramChannel(input): string | '' | null`, `telegramUrl(name)`)
- Modify: `content/site.json` (`seo: { google: '', yandex: '' }`, `telegram: ''`, `$comment`)
- Test: `tests/static-pages.test.mjs`, `tests/social.test.mjs`, `tests/ci.test.mjs`

**Interfaces:**
- Produces: `indexNowKey(url)` — 32 шестнадцатеричных знака (`hashText(url)` + `hashText(url + '#2')` + `#3` + `#4`), файл `s/<ключ>.txt` с ключом без перевода строки; `parseVerification('<meta name="google-site-verification" content="AbC_123-xyz" />') === 'AbC_123-xyz'`, код `[A-Za-z0-9_-]{8,100}`, пусто — `''`, мусор — `null`; `parseTelegramChannel` принимает `@freydr_chronicles`, `t.me/freydr_chronicles`, `https://t.me/freydr_chronicles` → `freydr_chronicles` (5–32 знака `[A-Za-z0-9_]`, начинается с буквы), пусто — `''`, иначе `null`; `telegramUrl('x') === 'https://t.me/x'`.

- [ ] **Step 1: Failing tests:** sitemap — главная, разделы, страницы; у главы `<lastmod>2026-12-03</lastmod>` при `publishedAt: 2026-12-03T18:00+05:00` (дата по UTC); закрытой статьи нет; `robots.txt` есть только при `url: 'https://freydr.ru/'` (с `Sitemap: https://freydr.ru/sitemap.xml`); `s/<indexNowKey>.txt` есть, `isGeneratedPath('s/old.txt') === true`; `index.html` с `seo.google` содержит `<meta name="google-site-verification" content="…">`, неверный код — предупреждение сборки; «все относительные ссылки ведут на файлы»: по всем `s/**/*.html` сборки `fixture()` каждый `href`/`src`/`srcset` без схемы и `#` разрешается в путь из `files` сборки, файлов фикстуры или `assets/` (картинки — по манифесту, шрифты — `assets/fonts/*.woff2`, существующие в репозитории); `GENERATED_PATHS` содержит `robots.txt`; `social.test.mjs` — таблицы для обоих разборщиков.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`; `BUILD_NOW=committed node tools/build.mjs` и `git status` — сгенерированное обновлено, `content/` не тронут сборкой.
- [ ] **Step 5: Commit** «Поисковики: sitemap с датами, IndexNow-ключ, коды подтверждения».

### Task 6: Админка — «Поисковики» и «Telegram»

**Files:**
- Create: `src/admin/seo.js` (`seoCard(ctx)`, `mountSeoCard(ctx)`), `src/admin/telegram.js` (`telegramCard(ctx)`, `mountTelegramCard(ctx)`)
- Modify: `src/admin/admin.js` (подключение, как `statsCard`), `src/styles/views/admin.css` (если нужно), `sw.js` (новые модули — в список, как в этапе 7)
- Test: `tests/admin-growth.test.mjs` — только чистые функции текста состояния, если вынесены; основное — сценарий Playwright с поддельным GitHub (`fakegh.mjs` из этапа 7, scratchpad)

**Interfaces:**
- Consumes: `parseVerification`, `parseTelegramChannel`, `telegramUrl`, `runPublish` (как в `src/admin/stats.js`).
- «Поисковики»: поля «Google Search Console» и «Яндекс Вебмастер» (принимают код или весь тег), сохранение — коммит в `content/site.json → seo`; текст: адрес `sitemap.xml` для Search Console, «Яндекс и Bing узнают о новых главах сами (IndexNow)», про Вебмастер — «принимает только сайты со своим доменом».
- «Telegram»: поле «Канал» → `content/site.json → telegram` (`https://t.me/<имя>`); три шага: @BotFather → /newbot; бот — администратор канала с правом публикации; секрет `TELEGRAM_BOT_TOKEN` (ссылка `${webUrl}/settings/secrets/actions/new`). «Черновик не анонсируется» — подсказка про тестовые главы.

- [ ] **Step 1: Failing check** — сценарий Playwright `t6-admin.mjs`: карточки есть, неверный код — ошибка в форме без коммита, верный — коммит с ожидаемым `site.json` (поддельный GitHub видит файл).
- [ ] **Step 2: Run** — Expected: FAIL (карточек нет).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** сценарий и `npm test` — Expected: OK.
- [ ] **Step 5: Commit** «Админка: блоки «Поисковики» и «Telegram»».

### Task 7: «Подписаться» у читателя

**Files:**
- Create: `src/ui/subscribe.js` (`subscribeLinks(site, { compact = false } = {}): string`)
- Modify: `src/ui/icons.js` (`icons.telegram`), `src/views/home.js`, `src/views/toc.js`, `src/views/chapter.js` (конец последней вышедшей главы), `src/styles/components.css`, `sw.js`
- Test: `tests/subscribe.test.mjs`

**Interfaces:**
- `subscribeLinks(site)` — ссылка «Telegram» на `telegramUrl(...)` (`target="_blank" rel="noopener"`), если `site.telegram` разбирается, и «RSS» на `feed.xml`; без канала — только RSS (как сейчас).

- [ ] **Step 1: Failing test** — с `telegram: 'https://t.me/freydr_chronicles'` есть ссылка и `RSS`; без — только `RSS`; с мусором — только `RSS`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** (заменить прежние RSS-ссылки на главной и в оглавлении; в конце последней главы — под «Следующая глава…»). **Step 4:** `npm test` + Playwright-скриншоты телефона: главная, оглавление, конец главы 73.
- [ ] **Step 5: Commit** «Подписка на новые главы: Telegram и RSS».

### Task 8: Анонсы — состояние, Telegram, IndexNow, workflow

**Files:**
- Create: `tools/lib/announce.mjs`, `tools/announce.mjs`
- Modify: `tools/autobuild.mjs`, `tools/lib/ci.mjs` (`commitMessage` — `announced`), `.github/workflows/site.yml`
- Test: `tests/announce.test.mjs`, `tests/ci.test.mjs`

**Interfaces:**
- `publishedKeys(book): string[]` — `«том/глава»` вышедших (не черновик, не запланирована), в порядке книги.
- `announcePlan(book, state): { state: { chapters: string[] }, fresh: string[], initial: boolean, changed: boolean }` — нет/битое состояние → `initial`, `fresh: []`, состояние = все вышедшие; иначе `fresh` = вышедшие − `state.chapters`; новое состояние = вышедшие (зеркало: удалённая глава уходит из состояния).
- `telegramMessages({ site, book, chapters: string[], excerpts: Map<string,string> }): { text: string, url: string }[]` — до 5 по одному на главу; больше 5 — одно общее «Вышло новых глав: N» со списком первых 5 и ссылкой на `s/read.html`.
- `indexNowUrls({ site, book, chapters, initial, sitemap }): string[]` — первый запуск: все адреса `s/` из sitemap; иначе новые главы, предыдущие им главы, `s/read.html`.
- `runAnnounce({ root, env, fetch, log }): Promise<{ telegram: string, indexNow: string }>` — читает `env.ANNOUNCE`, `data/book.json`, `data/site.json`, `sitemap.xml`; Telegram — `POST https://api.telegram.org/bot<токен>/sendMessage` (`parse_mode: 'HTML'`, `link_preview_options: { url, prefer_large_media: true }`), чат — `env.TELEGRAM_CHAT_ID` или `@<канал>`; IndexNow — `POST https://api.indexnow.org/indexnow` `{ host, key, keyLocation, urlList }`; итог по-русски в `log` и в `GITHUB_STEP_SUMMARY`; токен в выводе не встречается никогда; исключений наружу нет.
- `autobuild.mjs`: `buildType` узнаётся до попыток; в попытке после сборки — `announcePlan` и запись `data/announced.json` (не в `--dry-run`, не при `buildType` ∉ {`workflow`, null}); выход `announce` = `JSON.stringify({ initial, chapters: fresh })`, если `initial || fresh.length` и выкладка будет, иначе пусто.
- `commitMessage({ ..., announced = [], initialAnnounced = 0 })` — «Анонс: Глава 74. Тайна» для объявленных, которых нет среди «Публикация по расписанию»; первый запуск — «Анонсы: запомнены вышедшие главы (73)».
- `site.yml`: `build.outputs.announce`; в job «Выкладка» после выкладки шаг «Анонсы новых глав» (`if: needs.build.outputs.announce != ''`, `continue-on-error: true`, `run: node tools/announce.mjs`, env `ANNOUNCE`, `TELEGRAM_BOT_TOKEN: ${{ secrets.TELEGRAM_BOT_TOKEN }}`, `TELEGRAM_CHAT_ID: ${{ vars.TELEGRAM_CHAT_ID }}`).

- [ ] **Step 1: Failing tests** (`announce.test.mjs`): первый запуск; новая глава; тестовая глава 74 создана → удалена → настоящая 74 вышла и анонсирована; черновик и запланированная не анонсируются; >5 глав — одно общее сообщение; HTML экранирован (`<`, `&` в названии); `runAnnounce` с поддельным `fetch`: без токена — Telegram «не настроен», IndexNow отправлен; 403 от Telegram — предупреждение с подсказкой «бот — администратор канала?», `fetch` бросает — предупреждение; в журнале нет строки токена; `ANNOUNCE` пустой/битый — ничего не отправлено. `ci.test.mjs`: сообщения коммита.
- [ ] **Step 2: Run** `node --test tests/announce.test.mjs tests/ci.test.mjs` — FAIL.
- [ ] **Step 3: Implement**; workflow — проверить локальной структурной проверкой из этапа 7 (`wfcheck.py`, scratchpad) и `node tools/autobuild.mjs --dry-run` (сообщает «был бы анонс», файл не пишет).
- [ ] **Step 4: Run** `npm test`; копия репозитория со «свежей главой» (как в этапе 7): `--dry-run` по расписанию и по push — код 0, в отчёте строка об анонсе.
- [ ] **Step 5: Commit** «Анонсы новых глав: Telegram и IndexNow после выкладки».

### Task 9: Проверка целиком и документация

**Files:**
- Modify: `tools/lib/audit.mjs` (+ две статические страницы в аудит: `s/read/1/1.html`, `s/codex.html` — без ожидания `#view`), `tests/audit.test.mjs`
- Modify: `README.md`, `docs/HANDOFF.md`, `docs/ROADMAP.md`

- [ ] **Step 1:** `tests/audit.test.mjs` — `auditRoutes` включает статические страницы с `static: true`; `tools/audit.mjs` для них ждёт `load` и шрифты, а не `#view.is-entering`. RED→GREEN.
- [ ] **Step 2:** Локальный аудит (`BASE=/Novell/ node tools/serve.mjs` + `node tools/audit.mjs --base http://localhost:…/Novell/`): axe без serious/critical, Lighthouse статической главы (отдельный прогон, цель — скорость ≥ 95, SEO 100).
- [ ] **Step 3:** Playwright: статическая глава у нового читателя (нет переадресации, текст виден, телефон и компьютер), у вернувшегося (переадресация на `#/read/1/12`), обход всех ссылок `s/**` — 200; офлайн-проверка этапа 7 — без регрессий.
- [ ] **Step 4:** Документация: README («Поисковики», «Telegram», что видит новый и вернувшийся читатель), HANDOFF (новые модули, состояние `data/announced.json`, памятка), ROADMAP (2.6 — частично ✓: статические страницы, без перевода приложения на пути; 4.4 — ✓ канал; новая строка про IndexNow).
- [ ] **Step 5:** `npm test`, `node tools/build.mjs --check`, `BUILD_NOW=committed node tools/build.mjs` без расхождений, `node tools/autobuild.mjs --dry-run`; commit «Документация этапа 8».
