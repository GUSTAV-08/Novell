#!/usr/bin/env node
/**
 * Копия сайта для выкладки на GitHub Pages (job «deploy» в .github/workflows/site.yml):
 *
 *   node tools/pages.mjs _site
 *
 * Берёт файлы из git (только закоммиченное), без служебного (SITE_EXCLUDE: оригиналы артов, инструменты,
 * тесты, документация), и пишет deploy.json { sha, at } — по нему админка видит, какой коммит на сайте.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isSiteFile } from './lib/ci.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2];
if (!target) {
  console.error('Укажите папку: node tools/pages.mjs _site');
  process.exit(1);
}
const OUT = path.resolve(target);
const inside = (child, parent) => child === parent || child.startsWith(`${parent}${path.sep}`);
if (inside(ROOT, OUT)) {
  console.error(`Папка ${OUT} содержит сам репозиторий — выберите отдельную, например _site.`);
  process.exit(1);
}
if (fs.existsSync(OUT) && fs.readdirSync(OUT).length) {
  // Перезаписываем только прошлую копию сайта, а не случайную папку
  if (!fs.existsSync(path.join(OUT, 'deploy.json'))) {
    console.error(`Папка ${OUT} не пуста и не похожа на копию сайта (нет deploy.json) — не трогаю.`);
    process.exit(1);
  }
  fs.rmSync(OUT, { recursive: true, force: true });
}

const git = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
// Выложенный коммит — тот, что в рабочей папке (в job deploy это коммит бота, а не GITHUB_SHA запуска)
const sha = git(['rev-parse', 'HEAD']).trim();
const files = git(['ls-files', '-z']).split('\0').filter((file) => file && isSiteFile(file));
let bytes = 0;
for (const file of files) {
  const from = path.join(ROOT, file);
  if (!fs.existsSync(from)) continue; // удалён в рабочей папке, но ещё в индексе
  const to = path.join(OUT, file);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  bytes += fs.statSync(to).size;
}
fs.writeFileSync(path.join(OUT, 'deploy.json'), `${JSON.stringify({ sha, at: new Date().toISOString() })}\n`);
console.log(`✓ Сайт для выкладки: ${files.length} файлов, ${(bytes / 1048576).toFixed(1)} МБ → ${OUT} (коммит ${sha.slice(0, 7)}).`);
