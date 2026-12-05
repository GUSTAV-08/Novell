import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadWorkspace, publish, ValidationError, manifestText, buildWorkspace } from '../src/admin/workspace.js';
import { composeChapter, gitBlobSha, chapterFileName } from '../src/admin/authoring.js';
import { committedNow } from '../tools/build.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function walk(rel) {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) return [];
  if (fs.statSync(abs).isFile()) return [rel];
  return fs.readdirSync(abs).flatMap((name) => walk(`${rel}/${name}`));
}

/** GitHub в памяти: настоящее содержимое репозитория, коммиты только «вперёд». */
async function fakeRepo() {
  const blobs = new Map();
  const files = new Map();
  for (const rel of ['content', 'data', 's', 'sitemap.xml', 'feed.xml', 'index.html'].flatMap(walk)) {
    const bytes = new Uint8Array(fs.readFileSync(path.join(ROOT, rel)));
    const sha = await gitBlobSha(bytes);
    blobs.set(sha, bytes);
    files.set(rel, sha);
  }
  let state = { commit: 'c0', tree: 't0', files };
  let counter = 0;
  const repo = {
    commits: [],
    blobRequests: 0,
    async head() { return { commit: state.commit, tree: state.tree }; },
    async tree() { return new Map([...state.files].map(([p, sha]) => [p, { sha, size: blobs.get(sha).length, mode: '100644' }])); },
    async blob(sha) { repo.blobRequests += 1; return blobs.get(sha); },
    async createBlob(bytes) {
      const sha = await gitBlobSha(bytes);
      blobs.set(sha, bytes);
      return sha;
    },
    async commit({ base, entries, message }) {
      if (base.commit !== state.commit) throw Object.assign(new Error('Update is not a fast forward'), { status: 422 });
      const next = new Map(state.files);
      for (const entry of entries) {
        if (entry.sha === null) next.delete(entry.path);
        else if (entry.content !== undefined) next.set(entry.path, await repo.createBlob(encoder.encode(entry.content)));
        else next.set(entry.path, entry.sha);
      }
      counter += 1;
      state = { commit: `c${counter}`, tree: `t${counter}`, files: next };
      repo.commits.push({ message, entries });
      return { commit: state.commit, tree: state.tree, url: `https://example/commit/c${counter}` };
    },
    read(rel) { return state.files.has(rel) ? decoder.decode(blobs.get(state.files.get(rel))) : undefined; },
  };
  return repo;
}

const memoryCache = () => {
  const map = new Map();
  return { get: async (sha) => map.get(sha), put: async (sha, text) => { map.set(sha, text); } };
};

// Номер новой главы — следующий за последним файлом Тома I (включая запланированные):
// тест не сталкивается с настоящими главами, сколько бы их ни вышло
const NEXT = Math.max(...fs.readdirSync(path.join(ROOT, 'content/book/vol-1')).map((name) => Number.parseInt(name, 10)).filter(Number.isFinite)) + 1;
const CHAPTER = `content/book/vol-1/${chapterFileName(NEXT, 'Новая глава')}`;
const PREVIEW = `s/read/1/${NEXT}.html`;
const addChapter = ({ files }) => {
  files.set(CHAPTER, composeChapter({ kind: 'chapter', number: NEXT, title: 'Новая глава', text: 'Снег падал на крыши лагеря.' }));
};

// «Сейчас», при котором собраны данные в репозитории: тест не зависит от того, когда его запускают
const NOW = committedNow(fs.readFileSync(path.join(ROOT, 'data/book.json'), 'utf8'));

test('пересборка в «браузере» совпадает с npm run build: без правок коммит не нужен', async () => {
  const repo = await fakeRepo();
  const ws = await loadWorkspace(repo, { cache: memoryCache() });
  assert.ok(ws.files.has('content/book/vol-1/001-posledniy-kadr.md'));
  assert.ok(!ws.files.has('data/book.json'), 'сгенерированные файлы не загружаются');
  const result = await publish(ws, repo, { message: 'ничего', apply: () => {} }, { now: NOW });
  assert.equal(result.unchanged, true);
  assert.equal(repo.commits.length, 0);
});

test('новая глава: один коммит с файлом главы, индексами, превью и sitemap', async () => {
  const repo = await fakeRepo();
  const ws = await loadWorkspace(repo, { cache: memoryCache() });
  const result = await publish(ws, repo, { message: `Глава ${NEXT}`, apply: addChapter });
  assert.equal(repo.commits.length, 1);
  const paths = result.paths.sort();
  for (const expected of [CHAPTER, 'data/book.json', 'data/build.json', 'data/search.json', PREVIEW, 'sitemap.xml']) {
    assert.ok(paths.includes(expected), `в коммите есть ${expected}`);
  }
  assert.ok(!paths.includes('data/characters.json'), 'неизменённые индексы не трогаются');
  assert.ok(!paths.includes('data/images.json'));
  const book = JSON.parse(repo.read('data/book.json'));
  assert.equal(book.volumes[0].chapters.at(-1).title, 'Новая глава');
  // рабочая копия обновилась: повторная публикация без правок ничего не меняет
  assert.equal((await publish(ws, repo, { message: 'ещё раз', apply: addChapter })).unchanged, true);
});

test('коды подтверждения из админки: в том же коммите — index.html с мета-тегом', async () => {
  const repo = await fakeRepo();
  const ws = await loadWorkspace(repo, { cache: memoryCache() });
  assert.ok(!ws.files.has('index.html'), 'index.html — не текст content/');
  const setCode = ({ files }) => {
    const site = JSON.parse(files.get('content/site.json'));
    site.seo = { ...site.seo, google: 'AbC_123-xyz' };
    files.set('content/site.json', `${JSON.stringify(site, null, 2)}\n`);
  };
  const result = await publish(ws, repo, { message: 'Поисковики', apply: setCode }, { now: NOW });
  assert.deepEqual(result.paths.sort(), ['content/site.json', 'data/build.json', 'data/site.json', 'index.html']);
  assert.match(repo.read('index.html'), /<meta name="google-site-verification" content="AbC_123-xyz">/);
  assert.equal(repo.read('index.html').replace(/\n *<meta name="google-site-verification"[^>]*>/, ''), fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), 'остальное в index.html не тронуто');
  // рабочая копия знает новый index.html: повтор ничего не меняет
  assert.equal((await publish(ws, repo, { message: 'ещё раз', apply: setCode }, { now: NOW })).unchanged, true);
});

test('удаление главы убирает и её страницу-превью', async () => {
  const repo = await fakeRepo();
  const ws = await loadWorkspace(repo, { cache: memoryCache() });
  await publish(ws, repo, { message: 'Удалить главу 72', apply: ({ files }) => files.delete('content/book/vol-1/072-varvarskaya-shkola.md') });
  assert.equal(repo.read('content/book/vol-1/072-varvarskaya-shkola.md'), undefined);
  assert.equal(repo.read('s/read/1/72.html'), undefined);
  assert.ok(!repo.read('sitemap.xml').includes('s/read/1/72.html'));
});

test('если ветка ушла вперёд, публикация повторяется на свежих данных и ничего не теряет', async () => {
  const repo = await fakeRepo();
  const ws = await loadWorkspace(repo, { cache: memoryCache() });
  // правка «с другого устройства» после загрузки админки
  const wolf = 'content/codex/bestiary/lyutovolk.md';
  const edited = repo.read(wolf).replace('Огромный хищный волк', 'Громадный хищный волк');
  await repo.commit({ base: await repo.head(), entries: [{ path: wolf, content: edited }], message: 'другое устройство' });
  const statuses = [];
  await publish(ws, repo, { message: `Глава ${NEXT}`, apply: addChapter }, { onStatus: (s) => statuses.push(s) });
  assert.equal(repo.commits.length, 2);
  assert.equal(repo.read(wolf), edited, 'чужая правка сохранилась');
  assert.ok(repo.read(CHAPTER));
  assert.ok(JSON.parse(repo.read('data/codex.json')).articles.find((a) => a.id === 'lyutovolk').excerpt.startsWith('Громадный'), 'индексы учитывают обе правки');
  assert.ok(statuses.some((s) => s.includes('изменился')));
});

test('ошибка в данных останавливает публикацию, ничего не отправляется', async () => {
  const repo = await fakeRepo();
  const ws = await loadWorkspace(repo, { cache: memoryCache() });
  await assert.rejects(
    publish(ws, repo, { message: 'битый', apply: ({ files }) => files.set('content/characters/kaern.json', '{ "id": "kaern" ') }),
    (error) => error instanceof ValidationError && error.errors.some((e) => e.includes('kaern.json')),
  );
  assert.equal(repo.commits.length, 0);
});

test('новая картинка: файлы-варианты, манифест и новая версия сборки в одном коммите', async () => {
  const repo = await fakeRepo();
  const ws = await loadWorkspace(repo, { cache: memoryCache() });
  const bytes = new Uint8Array([82, 73, 70, 70, 1, 2, 3]);
  const result = await publish(ws, repo, {
    message: 'Новый арт',
    uploads: [{ path: 'assets/img/scenes/test-art-400.webp', bytes }],
    apply: ({ manifest }) => {
      manifest.images['scenes/test-art'] = { w: 400, h: 300, widths: [400], color: '#111111', fp: 'abc' };
    },
  });
  assert.ok(result.paths.includes('assets/img/scenes/test-art-400.webp'));
  assert.ok(result.paths.includes('data/images.json'));
  assert.ok(result.paths.includes('data/build.json'), 'версия сборки меняется вместе с манифестом');
  assert.ok(JSON.parse(repo.read('data/images.json')).images['scenes/test-art']);
  assert.equal(repo.read('data/images.json'), manifestText(JSON.parse(repo.read('data/images.json'))), 'формат как у npm run images');
});

test('повторный вход берёт неизменённые файлы из кэша', async () => {
  const repo = await fakeRepo();
  const cache = memoryCache();
  await loadWorkspace(repo, { cache });
  const first = repo.blobRequests;
  await loadWorkspace(repo, { cache });
  assert.equal(repo.blobRequests, first);
});

test('глава по расписанию: файл в коммите, а в оглавлении — только время следующей главы', async () => {
  const repo = await fakeRepo();
  const ws = await loadWorkspace(repo, { cache: memoryCache() });
  // «сейчас» — за минуту до выхода, в далёком будущем: настоящие главы автора к этому времени
  // уже вышли, так что ближайшая запланированная — наша, что бы ни лежало в репозитории
  const now = Date.UTC(2099, 11, 11, 13, 6);
  const id = String(NEXT);
  const result = await publish(ws, repo, {
    message: `Глава ${NEXT} по расписанию`,
    apply: ({ files }) => files.set(CHAPTER, composeChapter({ kind: 'chapter', number: NEXT, title: 'Новая глава', publishedAt: '2099-12-11T18:07+05:00', text: 'Снег.' })),
  }, { now });
  assert.ok(result.paths.includes(CHAPTER));
  assert.ok(!result.paths.includes(PREVIEW), 'превью появится в момент выхода');
  const book = JSON.parse(repo.read('data/book.json'));
  assert.ok(!book.volumes[0].chapters.some((c) => c.id === id));
  assert.deepEqual(book.next, { volume: 1, id, label: `Глава ${NEXT}`, at: '2099-12-11T13:07:00.000Z' });
  // админка показывает её в списке с пометкой
  const lists = buildWorkspace(ws, { drafts: true, now });
  assert.equal(lists.outputs['book.json'].volumes[0].chapters.find((c) => c.id === id).scheduled, true);
});
