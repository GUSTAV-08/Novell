#!/usr/bin/env node
/**
 * Анонсы новых глав после выкладки сайта — шаг «Анонсы новых глав» в job «Выкладка»
 * (.github/workflows/site.yml): сообщение в Telegram-канал и адреса для IndexNow (Яндекс, Bing).
 *
 *   ANNOUNCE='{"initial":false,"chapters":["1/74"]}' TELEGRAM_BOT_TOKEN=… node tools/announce.mjs
 *
 * ANNOUNCE пишет tools/autobuild.mjs (job «Сборка»). Канал — content/site.json → telegram
 * или переменная TELEGRAM_CHAT_ID. Никогда не падает: сбой — предупреждение в отчёте запуска.
 * Отправляет по-настоящему (адреса в IndexNow — даже без токена): проверять — npm test, поддельный fetch.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAnnounce } from './lib/announce.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lines = ['## Анонсы новых глав', ''];
const result = await runAnnounce({
  root: ROOT,
  env: process.env,
  log: (line) => {
    console.log(line);
    lines.push(line);
  },
});
for (const status of Object.values(result)) if (status.startsWith('⚠')) console.log(`::warning::${status.slice(2)}`);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
