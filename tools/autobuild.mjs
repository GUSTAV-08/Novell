#!/usr/bin/env node
/**
 * Автосборка на GitHub Actions (workflow «Сайт», .github/workflows/site.yml):
 * арты → сборка на текущий момент (главы по расписанию) → какие главы объявить (data/announced.json)
 * → коммит от github-actions[bot] → решение о выкладке.
 *
 *   node tools/autobuild.mjs            — в Actions (переменные EVENT_NAME, GITHUB_REPOSITORY, GH_TOKEN)
 *   node tools/autobuild.mjs --dry-run  — пробный прогон: собирает в рабочей папке, как npm run build,
 *                                         но не обрабатывает арты, ничего не коммитит, не отправляет
 *                                         и не обращается к GitHub API
 *
 * Пишет deploy=true|false, sha=<коммит> и announce=<JSON для tools/announce.mjs или пусто> в $GITHUB_OUTPUT,
 * отчёт по-русски — в $GITHUB_STEP_SUMMARY.
 * Бот коммитит только сгенерированные файлы (GENERATED_PATHS), никогда content/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildAll, resolveNow } from './build.mjs';
import {
  GENERATED_PATHS, commitMessage, deployDecision, shouldFail, processedImages, runAttempts,
} from './lib/ci.mjs';
import { ANNOUNCED_PATH, announcePlan } from './lib/announce.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DRY = process.argv.includes('--dry-run');
const EVENT = process.env.EVENT_NAME || 'workflow_dispatch';
const REPO = process.env.GITHUB_REPOSITORY || '';
const ATTEMPTS = 3;
const BOT = ['-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com'];
const EVENTS = { schedule: 'по расписанию', push: 'после изменений в main', workflow_dispatch: 'вручную' };

const summary = [];
const say = (line = '') => {
  console.log(line);
  summary.push(line);
};

const git = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** gh api …; любая ошибка (нет прав, нет сети, нет Pages) → null. */
function gh(args) {
  const result = spawnSync('gh', args, { cwd: ROOT, encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : null;
}

const parse = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};
const committed = (rel) => {
  const result = spawnSync('git', ['show', `HEAD:${rel}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return result.status === 0 ? parse(result.stdout) : null;
};
const onDisk = (rel) => (fs.existsSync(path.join(ROOT, rel)) ? parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')) : null);

/** Изменённые, новые и удалённые сгенерированные файлы. */
function changedGenerated() {
  const out = execFileSync('git', ['status', '--porcelain', '-z', '--untracked-files=all', '--', ...GENERATED_PATHS], { cwd: ROOT, encoding: 'utf8' });
  return out.split('\0').filter(Boolean).map((entry) => entry.slice(3));
}

/** Арты: проверка без sharp; если что-то не обработано — npm ci и npm run images. */
function processArt() {
  const check = spawnSync(process.execPath, ['tools/images.mjs', '--check'], { cwd: ROOT, encoding: 'utf8' });
  if (check.status === 0) {
    say('- Арты: все обработаны.');
    return;
  }
  const list = `${check.stdout}${check.stderr}`.trim();
  if (DRY) {
    say('- Арты: есть необработанные — настоящий запуск обработает их (npm ci && npm run images).');
    say(`\n\`\`\`\n${list}\n\`\`\`\n`);
    return;
  }
  try {
    execFileSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: ROOT, stdio: 'inherit' });
    execFileSync('npm', ['run', 'images'], { cwd: ROOT, stdio: 'inherit' });
    say('- Арты: обработаны.');
  } catch {
    // Недоделанные файлы не коммитим: сломанный арт не должен задерживать главы и остальные правки
    for (const args of [['checkout', 'HEAD', '--', 'assets/img', 'assets/og', 'data/images.json'], ['clean', '-fdq', '--', 'assets/img', 'assets/og']]) {
      spawnSync('git', args, { cwd: ROOT });
    }
    say('- ⚠ Арты: обработать не удалось — сайт собран без них. Проверьте оригиналы в art/ (лог шага выше).');
    say(`\n\`\`\`\n${list}\n\`\`\`\n`);
  }
}

// Источник Pages узнаём до сборки: пока сайт выкладывается из ветки, job выкладки (и анонсы после неё)
// не запускается — тогда и состояние анонсов не трогаем, иначе главы отметятся объявленными впустую
const buildType = DRY || !REPO ? null : gh(['api', `repos/${REPO}/pages`, '--jq', '.build_type']) || null;
const TRACK_ANNOUNCED = buildType === null || buildType === 'workflow';
const ANNOUNCED_COMMENT = 'Главы, о которых уже объявлено (Telegram, IndexNow). Пишет автосборка — вручную не правьте; '
  + 'если удалить файл, следующий запуск только запомнит вышедшие главы, без анонсов.';

const chapterNames = (book, keys) => {
  const names = new Map((book?.volumes ?? []).flatMap((v) => v.chapters.map((c) => [`${v.number}/${c.id}`, c.title ? `${c.label}. ${c.title}` : c.label])));
  return keys.map((key) => names.get(key) ?? key).join('; ');
};

/** Строка отчёта об анонсах этой сборки. */
function reportAnnounce(plan, book) {
  if (!TRACK_ANNOUNCED) {
    if (plan.initial || plan.fresh.length) say('- Анонсы: отложены — сайт выкладывается из ветки; новые главы объявятся после переключения выкладки на GitHub Actions.');
    return;
  }
  if (plan.initial) say(`- Анонсы: первый запуск — запоминаю вышедшие главы (${plan.state.chapters.length}); в Telegram ничего не уходит, поисковикам — все страницы.`);
  else if (plan.fresh.length) say(`- Анонсы: ${DRY ? 'пробный запуск — был бы анонс: ' : ''}${chapterNames(book, plan.fresh)}${DRY ? '.' : ' — после выкладки (Telegram, IndexNow).'}`);
}

/** Одна попытка: арты, сборка, состояние анонсов, коммит и push. */
async function attempt() {
  processArt();
  let now;
  try {
    now = resolveNow(process.env.BUILD_NOW);
  } catch (error) {
    return { error: error.message };
  }
  const result = await buildAll({ root: ROOT, now });
  if (result.errors.length) return { error: `Ошибки в данных (${result.errors.length}):\n${result.errors.map((e) => `- ${e}`).join('\n')}` };
  const { counts } = result;
  const next = result.outputs['book.json'].next;
  say(`- Сборка: томов ${counts.volumes}, глав ${counts.chapters}${next ? `; по расписанию: ${counts.scheduled}, ближайшая — ${next.label}, ${next.at}` : ''}.`);
  if (result.warnings.length) {
    say(`\n<details><summary>Предупреждения сборки: ${result.warnings.length}</summary>\n`);
    for (const warning of result.warnings) say(`- ${warning}`);
    say('\n</details>\n');
  }

  const book = result.outputs['book.json'];
  const plan = announcePlan(book, onDisk(ANNOUNCED_PATH));
  reportAnnounce(plan, book);
  const track = TRACK_ANNOUNCED && plan.changed;
  if (track && !DRY) fs.writeFileSync(path.join(ROOT, ANNOUNCED_PATH), `${JSON.stringify({ $comment: ANNOUNCED_COMMENT, ...plan.state }, null, 2)}\n`);

  const written = changedGenerated();
  // В пробном запуске файл анонсов не пишется, но в настоящем он попал бы в коммит
  const changed = DRY && track && !written.includes(ANNOUNCED_PATH) ? [...written, ANNOUNCED_PATH] : written;
  if (!changed.length) {
    say('- Коммит: не нужен — изменений нет.');
    return { committed: false, plan };
  }
  const message = commitMessage({
    beforeBook: committed('data/book.json'),
    afterBook: book,
    images: processedImages(committed('data/images.json')?.images, onDisk('data/images.json')?.images),
    announced: TRACK_ANNOUNCED ? plan.fresh : [],
    initialAnnounced: TRACK_ANNOUNCED && plan.initial ? plan.state.chapters.length : 0,
  });
  if (DRY) {
    say(`- Коммит: пробный запуск — был бы «${message}» (файлов: ${changed.length}).`);
    return { committed: false, plan };
  }
  git(['add', '-A', '--', ...changed]);
  git([...BOT, 'commit', '-q', '-m', message]);
  const push = spawnSync('git', ['push', '-q', 'origin', 'HEAD:main'], { cwd: ROOT, encoding: 'utf8' });
  if (push.status !== 0) {
    const raced = /rejected|fetch first|non-fast-forward/.test(push.stderr);
    return { pushFailed: true, detail: raced ? 'в main появились новые коммиты' : push.stderr.trim().split('\n').pop() };
  }
  say(`- Коммит: «${message}» (файлов: ${changed.length}).`);
  return { committed: true, plan };
}

function writeOutputs(values) {
  if (!process.env.GITHUB_OUTPUT) return;
  fs.appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(values).map(([k, v]) => `${k}=${v}\n`).join(''));
}

say(`## Автосборка сайта${DRY ? ' — пробный запуск' : ''}\n`);
say(`- Запуск: ${EVENTS[EVENT] ?? EVENT}.`);

const outcome = await runAttempts(attempt, {
  attempts: ATTEMPTS,
  onPushFailed: (n, failed) => say(`- ⚠ Отправить коммит не удалось (попытка ${n} из ${ATTEMPTS}): ${failed.detail}.`),
  beforeRetry: () => {
    // Пока собирали, в main пришла правка (например, из админки): берём свежий main и повторяем всё
    git(['fetch', '-q', 'origin', 'main']);
    git(['reset', '-q', '--hard', 'origin/main']);
  },
});

const failure = outcome.error ?? (outcome.pushFailed ? `Не удалось отправить коммит после ${ATTEMPTS} попыток.` : null);
const head = git(['rev-parse', 'HEAD']);
let decision = { deploy: false, note: '' };
if (!failure) {
  const count = DRY || !REPO ? null : gh(['api', `repos/${REPO}/deployments?environment=github-pages&sha=${head}&per_page=1`, '--jq', 'length']);
  decision = deployDecision({ event: EVENT, committed: outcome.committed === true, buildType, headDeployed: count === null ? null : Number(count) > 0 });
  if (DRY) say('- Выкладка: в пробном запуске не решается (нужны запросы к GitHub API).');
  else say(`- Выкладка: ${decision.deploy ? 'да' : 'нет'}${decision.note ? ` — ${decision.note}` : '.'}`);
} else {
  say(`\n### ✖ Сайт не обновлён\n\n${failure}\n`);
  if (!shouldFail({ event: EVENT })) {
    say('Запуск по расписанию завершается без ошибки, чтобы не присылать письмо каждые 15 минут. '
      + 'Исправьте данные — следующий запуск выложит сайт. Что сайт отстал, видно в админке (блок «Выкладка сайта»).');
    console.log(`::warning::Сайт не обновлён: ${failure.split('\n')[0]}`);
  }
}

// Анонсы — только если сайт выкладывается: job выкладки отправит их после выкладки
const plan = outcome.plan;
const announce = !DRY && !failure && decision.deploy && TRACK_ANNOUNCED && plan && (plan.initial || plan.fresh.length)
  ? JSON.stringify({ initial: plan.initial, chapters: plan.fresh })
  : '';
writeOutputs({ deploy: String(!DRY && !failure && decision.deploy), sha: head, announce });
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary.join('\n')}\n`);
if (failure && shouldFail({ event: EVENT })) process.exitCode = 1;
