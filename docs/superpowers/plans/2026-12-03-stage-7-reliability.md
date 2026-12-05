# Этап 7. Проверки и надёжность — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** главы выходят по расписанию сами, сайт выкладывается через GitHub Actions с проверкой данных, арты из Safari обрабатывает сервер, PR проверяются автоматически, раз в неделю — аудит живого сайта, анонимная статистика GoatCounter.

**Architecture:** «текущее время» становится параметром общей сборки (`buildIndexes`), поэтому Node, админка и CI видят одно и то же. Workflow «Сайт» каждые 15 минут и на каждый push приводит сгенерированные файлы `main` в соответствие с контентом и временем, коммитит их и выкладывает Pages из Actions. Вся логика решений — чистые функции с тестами; workflow — тонкие обёртки над `tools/*.mjs`.

**Tech Stack:** чистые ES-модули, Node 22 (`node --test`), GitHub Actions (`actions/checkout@v4`, `actions/setup-node@v4`, `actions/upload-pages-artifact@v3`, `actions/deploy-pages@v4`), sharp (уже есть), epubcheck 5.2.1, Playwright + axe-core + Lighthouse (только в аудите, без записи в package.json), GoatCounter.

**Spec:** [docs/superpowers/specs/2026-12-03-stage-7-reliability-design.md](../specs/2026-12-03-stage-7-reliability-design.md)

## Global Constraints

- Весь интерфейс, сообщения сборки, сводки Actions и коммиты бота — по-русски.
- Никаких новых зависимостей в `package.json`; инструменты проверок ставятся на время запуска.
- Сборка в Node и в админке совпадает байт в байт при одинаковом `now` (тест `tests/workspace.test.mjs`).
- Новый ключ хранилища браузера — только вместе с записью в `DEFAULTS` (`src/core/store.js`).
- Запланирована = не черновик, у `publishedAt` есть время, и оно позже `now`. Дата без времени — не расписание.
- Расписание workflow: `4,19,34,49 * * * *`; `concurrency: site` без отмены идущего запуска.
- Бот коммитит только `data/`, `s/`, `sitemap.xml`, `feed.xml`, `index.html`, `sw.js`, `assets/img/`, `assets/og/` — никогда `content/`.
- В `_site` не попадают `.git`, `.github`, `node_modules`, `art`, `tests`, `tools`, `docs`; добавляется `deploy.json` (`{ sha, at }`).
- Падает только запуск по push или ручной; запуск по расписанию при ошибке — успех с предупреждением в сводке.
- Выкладка по расписанию: если был коммит или для текущего `main` ещё нет deployment окружения `github-pages`.
- Следующая глава до выхода — без названия: номер (подпись) и время. Статистика по умолчанию включена.
- Имена скачиваемых файлов — латиницей.

## Review Focus

1. Автор восточнее UTC публикует главу «сразу» после местной полуночи — глава видна немедленно (дата без времени не считается расписанием). Тест в задаче 1.
2. Часы компьютера автора спешат — админка собрала главу как опубликованную, сервер считает её запланированной: следующий запуск «Сайта» пересоберёт по серверному времени, глава не «мигает» в RSS. Тест в задаче 2 (сборка зависит только от `now`).
3. Том, в котором пока только запланированные главы (Том II «скоро»): оглавление, главная, «Продолжить чтение», экспорт не ломаются, кнопки скачивания не показываются. Проверка в задаче 13 + тест в задаче 9.
4. Ошибка в данных при запуске по расписанию не шлёт письмо каждые 15 минут. Тест `shouldFail` в задаче 5.
5. Гонка: автор публикует из админки, пока бот коммитит — пуш бота отклонён, повтор на свежем `main` не теряет правку автора. Тест на функцию повтора в задаче 5.

---

### Task 1: Даты публикации со временем и часовым поясом

**Files:**
- Modify: `src/lib/news.js`
- Test: `tests/news.test.mjs`

**Interfaces:**
- Produces: `parsePublishDate(value): Date|null` (теперь и `2026-12-11T18:00+05:00`, `…Z`); `hasPublishTime(value): boolean`; `isScheduled({ publishedAt, draft }, now): boolean`; `formatPublishDate(value, now, { timeZone }?)` — дата без времени по UTC, со временем — по `timeZone` (по умолчанию — зона браузера); `describeNext(next, now, { timeZone }?) → { when: string, relative: string, due: boolean }`, где `when` = «пятница, 11 декабря, 18:00», `relative` = «через 2 дня» / «через 3 часа» / «через 20 минут», `due` = время прошло.

- [ ] **Step 1: Write the failing tests**

```js
test('время публикации: смещение и Z', () => {
  assert.equal(parsePublishDate('2026-12-11T18:00+05:00').toISOString(), '2026-12-11T13:00:00.000Z');
  assert.equal(parsePublishDate('2026-12-11T18:00Z').toISOString(), '2026-12-11T18:00:00.000Z');
  assert.equal(parsePublishDate('2026-12-11T18:00+5'), null);
});
test('расписание: только со временем, в будущем и не черновик', () => {
  const now = Date.UTC(2026, 11, 10, 12);
  assert.equal(isScheduled({ publishedAt: '2026-12-11T18:00+05:00' }, now), true);
  assert.equal(isScheduled({ publishedAt: '2026-12-11T18:00+05:00', draft: true }, now), false);
  assert.equal(isScheduled({ publishedAt: '2026-12-11' }, now), false, 'дата без времени — подпись, не расписание');
  assert.equal(isScheduled({ publishedAt: '2026-12-10T11:59Z' }, now), false);
});
test('следующая глава: когда и через сколько', () => {
  const now = Date.UTC(2026, 11, 9, 13);
  const next = { volume: 1, id: '74', label: 'Глава 74', at: '2026-12-11T13:00:00.000Z' };
  assert.deepEqual(describeNext(next, now, { timeZone: 'Asia/Almaty' }), { when: 'пятница, 11 декабря, 18:00', relative: 'через 2 дня', due: false });
  assert.equal(describeNext(next, Date.UTC(2026, 11, 11, 12, 40), { timeZone: 'UTC' }).relative, 'через 20 минут');
  assert.equal(describeNext(next, Date.UTC(2026, 11, 11, 13, 5)).due, true);
});
```

- [ ] **Step 2: Run** `node --test tests/news.test.mjs` — FAIL (`isScheduled`/`describeNext` не определены).
- [ ] **Step 3: Implement** в `src/lib/news.js`: регулярное выражение с необязательным `(?:Z|[+-]\d{2}:\d{2})`; без смещения — UTC, как сейчас. `describeNext` — `Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone })`; склонения для `relative` — локальная функция `plural(n, forms)` в news.js (модули `src/lib` не зависят от DOM).
- [ ] **Step 4: Run** `node --test tests/news.test.mjs` — PASS.
- [ ] **Step 5: Commit** `git commit -m "Расписание: даты публикации со временем и часовым поясом"`

### Task 2: Время — параметр сборки; запланированные главы

**Files:**
- Modify: `src/lib/indexer.js` (`buildBook`, `buildIndexes`), `tools/build.mjs` (`buildAll`, CLI), `src/admin/workspace.js` (`publish`, `buildWorkspace`)
- Test: `tests/indexer.test.mjs`, `tests/workspace.test.mjs`

**Interfaces:**
- Consumes: `isScheduled`, `parsePublishDate` (задача 1).
- Produces: `buildIndexes(files, { …, now = Date.now() })`; глава в режиме `drafts` получает `scheduled: true`; `book.json` → `next: { volume, id, label, at }` (ближайшая запланированная, `at` ISO UTC) или отсутствует; `counts.scheduled`; `buildAll({ root, write, drafts, now })`; CLI: `now` из `process.env.BUILD_NOW` (ISO), иначе текущее; `publish(ws, client, change, { onStatus, now })`; `buildWorkspace(ws, { drafts, now })`.

- [ ] **Step 1: Write the failing tests** (tests/indexer.test.mjs)

```js
test('запланированная глава скрыта до времени выхода везде', () => {
  const files = fixture({ 'content/book/vol-1/002-skoro.md': '---\npublishedAt: "2026-12-11T18:00+05:00"\n---\n# Глава 2. Тайна\n\nТекст.\n' });
  const before = buildIndexes(files, { imageManifest: IMAGES, now: Date.UTC(2026, 11, 11, 12) });
  assert.deepEqual(before.outputs['book.json'].volumes[0].chapters.map((c) => c.id), ['0', '1']);
  assert.deepEqual(before.outputs['book.json'].next, { volume: 1, id: '2', label: 'Глава 2', at: '2026-12-11T13:00:00.000Z' });
  assert.equal(before.counts.scheduled, 1);
  assert.ok(!before.files['s/read/1/2.html'] && !before.files['feed.xml'].includes('Тайна') && !before.files['sitemap.xml'].includes('read/1/2'));
  assert.ok(!JSON.stringify(before.outputs['search.json']).includes('Тайна'));
  const after = buildIndexes(files, { imageManifest: IMAGES, now: Date.UTC(2026, 11, 11, 13) });
  assert.equal(after.outputs['book.json'].volumes[0].chapters.length, 3);
  assert.equal(after.outputs['book.json'].next, undefined);
  const preview = buildIndexes(files, { imageManifest: IMAGES, drafts: true, now: Date.UTC(2026, 11, 11, 12) });
  assert.equal(preview.outputs['book.json'].volumes[0].chapters[2].scheduled, true);
});
test('дата без времени в будущем — глава видна (подпись, не расписание)', () => { /* publishedAt: 2099-01-01 → 3 главы, next нет */ });
```

В `tests/workspace.test.mjs` все вызовы `publish`/`buildAll` получают общий `now`, а тест «совпадение с npm run build» — `now` из фиксированной даты.

- [ ] **Step 2: Run** `node --test tests/indexer.test.mjs tests/workspace.test.mjs` — FAIL.
- [ ] **Step 3: Implement**: в `buildBook` — `if (isScheduled(data, ctx.now) && !ctx.drafts) { collect next; continue; }`; в drafts-режиме метка `scheduled: true`; `next` — минимум по времени среди запланированных не-черновиков (и в drafts-режиме тоже); подпись `label` — как у главы (`heading.label`). `buildAll` пробрасывает `now`; CLI печатает «запланировано глав: N, ближайшая — <ISO>».
- [ ] **Step 4: Run** `npm test` — PASS; `npm run build -- --check` — PASS без изменений файлов.
- [ ] **Step 5: Commit** `git commit -m "Расписание: время — параметр сборки, запланированные главы скрыты до выхода"`

### Task 3: Тесты, устойчивые к росту контента

**Files:**
- Modify: `tests/build.test.mjs` и любые тесты, где реальный контент сверяется точным числом (найти: `grep -n "length, [0-9]\|deepEqual(ids" tests/*.mjs`).

- [ ] **Step 1:** Заменить точные количества на «не меньше» (`assert.ok(chapters.length >= 73)`) и точные списки на «содержит» (`for (const id of ['draynord','elvira','kaern','shion']) assert.ok(ids.includes(id))`). Проверки конкретных глав (пролог, глава 11) оставить.
- [ ] **Step 2: Verify** во временной копии репозитория: добавить главу 73 и персонажа — `node --test` проходит. Команда: `cp -r . $SCRATCH/grow && (cd $SCRATCH/grow && printf '# Глава 73. Проба\n\nТекст.\n' > content/book/vol-1/073-proba.md && printf '{"id":"proba","name":"Проба"}' > content/characters/proba.json && node --test "tests/**/*.test.mjs")` — PASS.
- [ ] **Step 3: Commit** `git commit -m "Тесты: проверки реального контента не ломаются от новых глав и персонажей"`

### Task 4: Проверка артов без sharp

**Files:**
- Modify: `src/lib/imageplan.js`, `tools/images.mjs`
- Test: `tests/images.test.mjs`

**Interfaces:**
- Produces: `staleImages(entries, previous, outputExists): string[]` в `imageplan.js`, где `entries = [{ id, fp }]`, `previous = { [id]: { fp, widths } }`, `outputExists(id, width) → boolean`; результат — id новых, изменённых (fp) и без файлов, плюс id из `previous`, которых больше нет в `entries` (удалить). `node tools/images.mjs --check` — печатает список, код выхода 1, если что-то не обработано; sharp загружается только при обработке.

- [ ] **Step 1: Write the failing test**

```js
test('какие арты надо обработать: новые, изменённые, без файлов, удалённые', () => {
  const previous = { 'a': { fp: '1', widths: [400] }, 'b': { fp: '2', widths: [400] }, 'gone': { fp: '3', widths: [400] }, 'c': { fp: '4', widths: [400] } };
  const entries = [{ id: 'a', fp: '1' }, { id: 'b', fp: 'X' }, { id: 'c', fp: '4' }, { id: 'new', fp: '5' }];
  assert.deepEqual(staleImages(entries, previous, (id) => id !== 'c').sort(), ['b', 'c', 'gone', 'new']);
  assert.deepEqual(staleImages([{ id: 'a', fp: '1' }], { a: { fp: '1', widths: [400] } }, () => true), []);
});
```

- [ ] **Step 2: Run** `node --test tests/images.test.mjs` — FAIL.
- [ ] **Step 3: Implement** `staleImages`; в `tools/images.mjs` вынести сбор отпечатков в функцию `fingerprints()` (без sharp), `--check` — отчёт и `process.exit(stale.length ? 1 : 0)`; `sharp` — динамический импорт перед обработкой.
- [ ] **Step 4: Run** `node --test tests/images.test.mjs && node tools/images.mjs --check` — PASS, «Все картинки обработаны», код 0 (без `node_modules`).
- [ ] **Step 5: Commit** `git commit -m "Картинки: проверка необработанных артов без sharp"`

### Task 5: Автосборка для Actions и сборка сайта для Pages

**Files:**
- Create: `tools/autobuild.mjs`, `tools/pages.mjs`, `tools/lib/ci.mjs`
- Test: `tests/ci.test.mjs`

**Interfaces:**
- Consumes: `buildAll` (задача 2), `tools/images.mjs --check` (задача 4).
- Produces (в `tools/lib/ci.mjs`, чистые):
  - `GENERATED_PATHS = ['data', 's', 'sitemap.xml', 'feed.xml', 'index.html', 'sw.js', 'assets/img', 'assets/og']`
  - `SITE_EXCLUDE = ['.git', '.github', 'node_modules', 'art', 'tests', 'tools', 'docs', '_site']`
  - `commitMessage({ beforeBook, afterBook, images }) → string` — «Публикация по расписанию: Глава 74. Тайна» (несколько — через «; »), «Картинки: обработан арт scenes/x» (несколько — «обработано артов: N»), иначе «Автосборка: обновлены индексы»; несколько частей — через « · ».
  - `deployDecision({ event, committed, buildType, headDeployed }) → { deploy: boolean, note: string }` — `buildType !== 'workflow'` (и не null) → не выкладывать, note с инструкцией; push/workflow_dispatch → выкладывать; schedule → `committed || !headDeployed`.
  - `shouldFail({ event }) → boolean` — `event !== 'schedule'`.
  - `isSiteFile(path) → boolean` по `SITE_EXCLUDE` (первый сегмент) .
- CLI `node tools/autobuild.mjs [--dry-run]`: шаги из дизайна (проверка артов → `npm ci && npm run images` → сборка с `BUILD_NOW`/текущим временем → коммит от `github-actions[bot]` → push, до 3 попыток с `git fetch origin main && git reset --hard origin/main`). Источник Pages: `gh api repos/$GITHUB_REPOSITORY/pages --jq .build_type` (ошибка → null). Выложен ли HEAD: `gh api "repos/$GITHUB_REPOSITORY/deployments?environment=github-pages&sha=$HEAD&per_page=1" --jq length`. Пишет `deploy`, `sha` в `$GITHUB_OUTPUT`, отчёт — в `$GITHUB_STEP_SUMMARY`. `--dry-run`: без коммита, пуша и запросов к API.
  - `node tools/pages.mjs <dir>` — копирует файлы сайта и пишет `deploy.json` `{ sha: $GITHUB_SHA|HEAD, at: ISO }`.

- [ ] **Step 1: Write the failing tests** — по одному тесту на каждую чистую функцию с конкретными значениями (сообщение для одной/двух глав и арта; решение для legacy/push/schedule с коммитом и без, с выложенным HEAD и без; `shouldFail` для schedule/push; `isSiteFile('art/x.jpg') === false`, `isSiteFile('assets/img/x.webp') === true`, `isSiteFile('index.html') === true`).
- [ ] **Step 2: Run** `node --test tests/ci.test.mjs` — FAIL.
- [ ] **Step 3: Implement** `tools/lib/ci.mjs`, затем CLI-обёртки (git через `execFileSync`).
- [ ] **Step 4: Verify**: `node --test tests/ci.test.mjs` — PASS; `node tools/autobuild.mjs --dry-run` в чистом рабочем дереве — «изменений нет», код 0; во временной копии с запланированной главой, срок которой прошёл, — dry-run сообщает «Публикация по расписанию: …»; `node tools/pages.mjs $SCRATCH/site && ls $SCRATCH/site` — есть `index.html`, `deploy.json`, нет `art`, `tools`.
- [ ] **Step 5: Commit** `git commit -m "Actions: автосборка, решение о выкладке и сборка сайта для Pages"`

### Task 6: Workflows «Сайт», «Проверки», «Аудит»

**Files:**
- Create: `.github/workflows/site.yml`, `.github/workflows/checks.yml`, `.github/workflows/audit.yml`

- [ ] **Step 1:** `site.yml` — по дизайну (раздел 1): `on: push(main) / schedule / workflow_dispatch`; `concurrency: { group: site, cancel-in-progress: false }`; `permissions: {}` на уровне файла; job `build` (`contents: write, pages: read, deployments: read`, checkout `ref: main`, setup-node 22 с кэшем npm, `node tools/autobuild.mjs`, env `GH_TOKEN`, `EVENT_NAME`); job `deploy` (`needs: build`, `if: needs.build.outputs.deploy == 'true'`, `pages: write, id-token: write`, `environment: { name: github-pages, url: … }`, checkout `ref: ${{ needs.build.outputs.sha }}`, `node tools/pages.mjs _site`, upload-pages-artifact `path: _site`, deploy-pages).
- [ ] **Step 2:** `checks.yml` — `on: pull_request / workflow_dispatch`; `npm test`; `node tools/build.mjs --check`; `BUILD_NOW="$(git log -1 --format=%cI)" node tools/build.mjs && git diff --exit-code`; `node tools/autobuild.mjs --dry-run`; EPUB и epubcheck (задача 7).
- [ ] **Step 3:** `audit.yml` — `schedule: '23 3 * * 1'` и `workflow_dispatch`; установка `playwright axe-core lighthouse` через `npm i --no-save`, `npx playwright install --with-deps chromium`, `node tools/audit.mjs --base https://gustav-08.github.io/Novell/`, отчёты — `actions/upload-artifact@v4`.
- [ ] **Step 4: Verify** `actionlint` (скачать бинарник из релизов rhysd/actionlint) — без ошибок.
- [ ] **Step 5: Commit** `git commit -m "Actions: выкладка сайта, проверки PR и еженедельный аудит"`

### Task 7: EPUB и FB2 в Node, epubcheck

**Files:**
- Create: `tools/ebook.mjs`
- Test: `tests/ebook.test.mjs` (добавить)

**Interfaces:**
- Consumes: `buildEpub`, `buildFb2` (`src/lib/ebook.js`), `createZip` (`src/lib/zip.js`), `parseBlocks`.
- Produces: `buildVolumeFiles({ root, volume }) → { epub: Uint8Array, fb2: string, name: string }` — главы из `data/book.json` и `content/`, иллюстрации и обложка — заглушка JPEG 1×1 (константа) с теми же именами файлов, что в браузере. CLI `node tools/ebook.mjs <outDir>` пишет `freydr-chronicles-tom-1.epub/.fb2` (имя как в браузере: `slugify(site.title)`).

- [ ] **Step 1: Write the failing test** — `buildVolumeFiles({ root: ROOT, volume: 1 })`: архив начинается с записи `mimetype` (`application/epub+zip`), FB2 начинается с `<?xml` и содержит `<FictionBook`, число `<section>` в FB2 ≥ числу глав тома.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS; затем `node tools/ebook.mjs $SCRATCH/book && java -jar $SCRATCH/epubcheck-5.2.1/epubcheck.jar $SCRATCH/book/*.epub` — «No errors or warnings detected» (найденные ошибки исправить в `src/lib/ebook.js` с тестом).
- [ ] **Step 5:** Добавить шаг EPUB в `checks.yml` (кэш архива epubcheck по версии). **Commit** `git commit -m "Проверки: EPUB тома собирается в Node и проходит epubcheck"`

### Task 8: Расписание в админке

**Files:**
- Modify: `src/admin/authoring.js`, `src/admin/chapters.js`, `src/styles/views/admin.css`
- Test: `tests/authoring.test.mjs`

**Interfaces:**
- Consumes: `isScheduled`, `describeNext`, `parsePublishDate` (задача 1); `publish(…, { now })` (задача 2).
- Produces: `toPublishedAt({ date, time }, offsetMinutes) → string` (`'2026-12-11', '18:00', -300` → `'2026-12-11T18:00+05:00'`; без времени → `'2026-12-11'`; без даты → `''`); `splitPublishedAt(value, offsetMinutes) → { date, time }` (обратное, в часовом поясе автора; дата без времени → `{ date, time: '' }`). `offsetMinutes` — как `Date#getTimezoneOffset()` (для UTC+5 это `-300`).

- [ ] **Step 1: Write the failing tests** для обеих функций (включая `+00:00`, отрицательные пояса `-03:30`, переход через полночь при чтении в другом поясе).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement**; в форме главы — поле `publishTime` (`type="time" step="900"`), строка состояния под полями (сразу / «Появится на сайте <when> — <relative> (обычно с задержкой до 20 минут)» / «время уже прошло — глава выйдет сразу»), кнопка «Запланировать» при будущем времени, отметка в списке глав «по расписанию · <when>», сообщение после публикации. Смещение — `new Date(\`${date}T${time}\`).getTimezoneOffset()`.
- [ ] **Step 4: Verify**: `npm test` — PASS; Playwright по админке с GitHub API в памяти (как в этапе 5): новая глава с временем через час → в коммите `publishedAt: "…+05:00"`, в `data/book.json` её нет, есть `next`.
- [ ] **Step 5: Commit** `git commit -m "Админка: публикация главы по расписанию"`

### Task 9: «Следующая глава» на сайте

**Files:**
- Create: `src/ui/next-chapter.js`
- Modify: `src/views/home.js`, `src/views/toc.js`, `src/views/chapter.js`, `src/styles/components.css`
- Test: `tests/news.test.mjs` (через `describeNext`) и Playwright-проверка

**Interfaces:**
- Consumes: `book.next` (задача 2), `describeNext` (задача 1).
- Produces: `nextChapterNote(book, { now, compact })` → строка HTML или `''`: «Следующая глава — <when> (<relative>)» / при `due` — «<label> выходит прямо сейчас — обновите страницу через несколько минут»; тег `<time datetime="…">`.

- [ ] **Step 1:** Вставить в блок «Что нового» (главная), в шапку тома в оглавлении (для `next.volume`) и вместо/рядом с «Это последняя опубликованная глава» в конце главы.
- [ ] **Step 2:** Том без глав: в оглавлении — «Скоро», без кнопок скачивания и полосы прогресса; на главной и в «Продолжить чтение» пустой том не ломает вёрстку (`book.volumes.at(-1)` с нулём глав → брать последний том с главами).
- [ ] **Step 3: Verify** Playwright на локальной сборке с запланированной главой (временная копия): строка видна на трёх страницах, на телефоне и компьютере, в «Лайте» тоже; axe — без новых нарушений.
- [ ] **Step 4: Commit** `git commit -m "Сайт: «Следующая глава — пятница, 18:00» на главной, в оглавлении и в конце главы"`

### Task 10: Арты из Safari обрабатывает сервер

**Files:**
- Modify: `src/admin/imaging.js`, `src/admin/gallery.js`
- Test: `tests/authoring.test.mjs`

**Interfaces:**
- Produces: `prepareArt(file, id, { onStatus, webp })` при `webp === false` (по умолчанию — `await webpSupported()`) → `{ entry: null, uploads: [{ path: 'art/<id>.<ext>', bytes }], deferred: true }`; `deferredRemovals(imageId, treePaths, newPaths) → string[]` — только прежние оригиналы `art/<id>.*`, не совпадающие с новыми (WebP и карточка остаются).

- [ ] **Step 1: Write the failing test** для `deferredRemovals` (`art/scenes/x.png` удаляется при загрузке `art/scenes/x.jpg`; `assets/img/scenes/x-400.webp` и `assets/og/scenes/x.jpg` — нет).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement**; в форме: предупреждение для Safari — «Картинку подготовит сервер после публикации — это 2–3 минуты»; после публикации — то же сообщение; в списке галереи — «Обрабатывается на сервере» для картинки без записи в манифесте.
- [ ] **Step 4: Verify** Playwright: админка с `webp: false` (подмена `webpSupported`) → в коммите только `art/…` и `gallery.json`, манифест не изменён; затем `node tools/images.mjs --check` во временной копии с этим коммитом сообщает об арте.
- [ ] **Step 5: Commit** `git commit -m "Админка: арты из Safari загружаются оригиналом, WebP делает сервер"`

### Task 11: Анонимная статистика GoatCounter

**Files:**
- Create: `src/lib/analytics.js`, `src/core/analytics.js`
- Modify: `src/main.js`, `src/core/store.js` (`DEFAULTS.analytics = true`), `src/views/settings.js`, `src/views/toc.js` (события скачивания), `src/admin/admin.js` (блок «Статистика»), `content/site.json` (`analytics: { goatcounter: "" }` и строка в `$comment`)
- Test: `tests/analytics.test.mjs`

**Interfaces:**
- Produces: `countUrl({ code, path, title, referrer, event }) → string|null` (`https://<code>.goatcounter.com/count?p=…&t=…&r=…[&e=true]&rnd=…`; некорректный код — `null`; параметры сверить с документацией GoatCounter); `shouldCount({ code, enabled, host, siteHost, route }) → boolean` (нет кода, выключено, другой хост, маршрут `admin*` — `false`); `trackPage(info)`, `trackEvent(name)` в `src/core/analytics.js` (`navigator.sendBeacon`, иначе `new Image()`).

- [ ] **Step 1: Write the failing tests** (`countUrl` экранирует кириллицу в заголовке, событие `e=true`, код только `[a-z0-9-]`; `shouldCount` для пяти случаев).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement**; настройки — переключатель «Анонимная статистика посещений» с пояснением; админка — блок «Статистика»: поле кода, «Сохранить» (коммит `site.json` через `runPublish`), ссылка на панель, флажок «Не учитывать мои визиты на этом устройстве».
- [ ] **Step 4: Verify** Playwright: с кодом `test` и адресом сайта → запросы на `test.goatcounter.com/count` при переходах (перехват), путь без `?p=`; на `#/admin` — нет; после выключения в настройках — нет. `npm test` — PASS.
- [ ] **Step 5: Commit** `git commit -m "Статистика: анонимный подсчёт визитов через GoatCounter"`

### Task 12: Блок «Выкладка сайта» в админке

**Files:**
- Create: `src/lib/deploy-status.js`
- Modify: `src/admin/admin.js`, `src/admin/github.js` (`commitTime(sha)`), `src/admin/chapters.js` (предупреждение при расписании), `sw.js` (`deploy.json` мимо Service Worker)
- Test: `tests/deploy-status.test.mjs`

**Interfaces:**
- Produces: `deployStatus({ deploy, headSha, headTime, now, onSite }) → { kind: 'actions'|'branch'|'behind'|'unknown', text: string }`. `deploy` — объект из `deploy.json`, `null` (ответ 404) или `undefined` (запрос не удался); `onSite` — админка открыта на адресе сайта. `!onSite` или `undefined` → `unknown`; `null` → `branch` («Сайт пока выкладывается напрямую из ветки…»); `deploy.sha === headSha` или `now - headTime <= 10 мин` → `actions` («выложено через GitHub Actions <дата>»); иначе → `behind` («последние правки ещё не на сайте»).

- [ ] **Step 1: Write the failing tests** для четырёх состояний. **Step 2: Run** — FAIL. **Step 3: Implement**; `fetch('deploy.json', { cache: 'no-store' })`; в `sw.js` — `if (path === 'deploy.json') return;`. **Step 4: Run** `npm test` — PASS. **Step 5: Commit** `git commit -m "Админка: состояние выкладки сайта"`

### Task 13: Разовые проверки и два тома

- [ ] **Step 1:** epubcheck тома I (задача 7) и XML FB2 — без ошибок; исправления — в `src/lib/ebook.js` с тестами.
- [ ] **Step 2:** Lighthouse по живому сайту (главная, глава, Кодекс, карта; телефон) — результаты в итоговый отчёт.
- [ ] **Step 3:** Временная копия с `content/book/vol-2/` (`volume.json` + запланированная глава + одна опубликованная + `||sp:2/1|…||` в статье): `npm run build`, сервер с `BASE=/Novell/`, Playwright по оглавлению, главной, главе тома II, RSS, спойлеру, экспорту; все найденные ошибки — исправить с тестами.
- [ ] **Step 4: Commit** исправлений `git commit -m "Два тома: …"` (по факту найденного).

### Task 14: Аудит живого сайта

**Files:**
- Create: `tools/audit.mjs`

**Interfaces:**
- Produces: `node tools/audit.mjs --base <url> [--out <dir>]` — маршруты: `#/`, `#/read`, `#/read/1/1`, `#/characters/draynord`, `#/codex`, статья Кодекса, `#/map`, `#/gallery`, `#/settings`, `#/bookmarks` × телефон/компьютер × «Стандарт»/«Лайт»; axe-core, Lighthouse (4 страницы, телефон); сводка Markdown (в `$GITHUB_STEP_SUMMARY`, если задан) и JSON-отчёты; код 1 только при нарушениях axe уровня serious/critical.

- [ ] **Step 1: Implement**; **Step 2: Verify** локально против `https://gustav-08.github.io/Novell/` — сводка печатается, код 0 (или исправить найденное). **Step 3: Commit** `git commit -m "Аудит: доступность и Lighthouse живого сайта"`

### Task 15: Документация и финальная проверка

**Files:**
- Modify: `README.md`, `docs/HANDOFF.md`, `docs/ROADMAP.md`, `MIGRATION.md` (не трогать, если не нужно)

- [ ] **Step 1:** README: «Публикация» (Actions, разовое переключение Pages, вкладка Actions, письма о сбоях), «Публикация по расписанию», «Статистика», арты из Safari, «Автопроверки».
- [ ] **Step 2:** HANDOFF: этап 7 в «Что уже есть», новые принципы (время сборки, бот, workflow), открытые вопросы; ROADMAP: отметить сделанное.
- [ ] **Step 3: Verify** `npm test`, `npm run build -- --check`, `node tools/autobuild.mjs --dry-run`, `actionlint`, обход маршрутов Playwright (телефон/компьютер × Стандарт/Лайт), axe — всё зелёное.
- [ ] **Step 4: Commit + push** `git push -u origin claude/clever-mccarthy-bxs023`.
