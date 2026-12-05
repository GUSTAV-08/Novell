#!/usr/bin/env node
/**
 * Аудит живого сайта — для workflow «Аудит» (.github/workflows/audit.yml), можно запускать и вручную:
 *
 *   node tools/audit.mjs --base https://gustav-08.github.io/Novell/ [--out audit-report]
 *
 * Доступность: axe-core на 10 разделах сайта × телефон и компьютер × «Стандарт» и «Лайт»
 * и на двух страницах для поисковиков (s/) × телефон и компьютер — как у нового читателя из поиска.
 * Скорость: Lighthouse на главной, главе, Кодексе, карте и главе для поисковиков (как телефон).
 * В папке отчётов: summary.md (она же — на странице запуска в Actions), axe.json, lighthouse/<страница>.json и .html.
 * Код выхода 1 — только при нарушениях доступности уровня serious/critical.
 *
 * Инструменты не входят в package.json и ставятся на время запуска:
 *   npm install --no-save playwright axe-core lighthouse && npx playwright install chromium
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { parseAuditArgs, auditRoutes, routeUrl, LIGHTHOUSE_PAGES, auditExitCode, lighthouseRow, formatSummary } from './lib/audit.mjs';

const require = createRequire(import.meta.url);
const INSTALL = 'npm install --no-save playwright axe-core lighthouse && npx playwright install chromium';

function resolveTool(name, from = require) {
  try {
    return from.resolve(name);
  } catch {
    throw new Error(`Нет пакета ${name}. Поставьте инструменты аудита: ${INSTALL}`);
  }
}

const DEVICES = {
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1280, height: 900 } },
};
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
  resultTypes: ['violations'],
};
const RENDER_TIMEOUT = 20000;

// За прокси (например, в песочнице) браузеру нужен тот же прокси, что и остальным программам;
// локальный сайт (--base http://localhost:…) — напрямую
const proxyServer = process.env.HTTPS_PROXY || process.env.https_proxy || '';
const playwrightProxy = proxyServer ? { proxy: { server: proxyServer, bypass: 'localhost,127.0.0.1' } } : {};

/**
 * Страница открыта с нуля (новая вкладка: смена только #/… не перезагружает приложение) и отрисована —
 * роутер вешает на <main id="view"> класс is-entering после показа страницы. Страница для поисковиков
 * (s/) — без приложения: готова после load и шрифтов, и не должна переадресовать в приложение.
 */
async function openRoute(page, route, url) {
  const response = await page.goto(url, { waitUntil: 'load', timeout: RENDER_TIMEOUT });
  if (response && !response.ok()) throw new Error(`сайт ответил HTTP ${response.status()}`);
  if (route.static) {
    if (new URL(page.url()).pathname !== new URL(url).pathname) throw new Error(`переадресовала на ${page.url()} — новый читатель должен видеть саму страницу`);
  } else {
    await page.waitForSelector('#view.is-entering', { timeout: RENDER_TIMEOUT });
  }
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {}); // картинки и комментарии — по возможности
  // Анимации с концом (появление страницы, проявление картинок) — доиграть: иначе axe мерит контраст
  // полупрозрачного текста. Бесконечные (туман, северное сияние) не ждём.
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime))
    .map((animation) => animation.finished.catch(() => {}))));
}

const shortNodes = (nodes) => nodes.slice(0, 10).map((node) => ({ target: node.target, html: node.html.slice(0, 300), summary: node.failureSummary }));

async function runAxe({ chromium, axeSource, base }) {
  const browser = await chromium.launch(playwrightProxy);
  const checks = [];
  /** Проверить страницы в одном контексте браузера (mode — режим приложения, у страниц s/ — null). */
  const audit = async (context, list, viewport, mode) => {
    for (const route of list) {
      const check = { route, viewport, mode, url: routeUrl(base, route), violations: [], pageErrors: [] };
      const page = await context.newPage();
      page.on('pageerror', (error) => check.pageErrors.push(error.message));
      try {
        await openRoute(page, route, check.url);
        await page.evaluate(axeSource);
        const result = await page.evaluate((options) => window.axe.run(document, options), AXE_OPTIONS);
        check.violations = result.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, helpUrl: v.helpUrl, nodes: shortNodes(v.nodes) }));
      } catch (error) {
        check.error = error.message;
      }
      await page.close();
      const found = check.violations.map((v) => `${v.id} (${v.impact})`).join(', ');
      console.log(`${check.error ? '!' : found ? '×' : '✓'} ${route.title} — ${viewport}${mode ? `, ${mode}` : ''}${found ? `: ${found}` : ''}${check.error ? `: ${check.error.split('\n')[0]}` : ''}`);
      checks.push(check);
    }
  };
  try {
    // Статья Кодекса для проверки — первая из данных сайта (не открылся — страницы ниже запишут это сами)
    const probe = await browser.newPage();
    const codex = await probe.goto(base, { waitUntil: 'load', timeout: RENDER_TIMEOUT })
      .then(() => probe.evaluate(() => fetch('data/codex.json').then((r) => r.json())))
      .catch(() => null);
    await probe.close();
    const routes = auditRoutes(codex);
    const appRoutes = routes.filter((route) => !route.static);
    const staticRoutes = routes.filter((route) => route.static);

    for (const viewport of Object.keys(DEVICES)) {
      for (const mode of ['standard', 'lite']) {
        const context = await browser.newContext({ ...DEVICES[viewport], locale: 'ru-RU', serviceWorkers: 'block' });
        // Режим — как его сохраняет сайт; статистика с этого браузера не считается
        await context.addInitScript((value) => {
          try { localStorage.setItem('freydr:v2', JSON.stringify({ mode: value, analytics: false })); } catch { /* без хранилища — режим по устройству */ }
        }, mode);
        await audit(context, appRoutes, viewport, mode);
        await context.close();
      }
      // Страницы для поисковиков — в чистом браузере: с сохранёнными настройками они переадресуют в приложение
      const context = await browser.newContext({ ...DEVICES[viewport], locale: 'ru-RU', serviceWorkers: 'block' });
      await audit(context, staticRoutes, viewport, null);
      await context.close();
    }
  } finally {
    await browser.close();
  }
  return checks;
}

async function runLighthouse({ chromium, base, out }) {
  const lighthousePath = resolveTool('lighthouse');
  const { default: lighthouse } = await import(pathToFileURL(lighthousePath));
  // chrome-launcher — зависимость Lighthouse: берём ту же копию, что и он
  const chromeLauncher = await import(pathToFileURL(resolveTool('chrome-launcher', createRequire(lighthousePath))));
  const results = [];
  for (const page of LIGHTHOUSE_PAGES) {
    const chrome = await chromeLauncher.launch({
      chromePath: chromium.executablePath(),
      chromeFlags: ['--headless=new', '--no-sandbox', ...(proxyServer ? [`--proxy-server=${proxyServer}`] : [])],
    });
    try {
      const run = await lighthouse(routeUrl(base, page), {
        port: chrome.port,
        output: ['json', 'html'],
        logLevel: 'error',
        onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
      });
      if (!run?.lhr) throw new Error('Lighthouse не вернул отчёт');
      const [json, htmlReport] = run.report;
      fs.writeFileSync(path.join(out, 'lighthouse', `${page.name}.json`), json);
      fs.writeFileSync(path.join(out, 'lighthouse', `${page.name}.html`), htmlReport);
      const problem = run.lhr.runtimeError?.message;
      results.push(problem ? { page, error: `Lighthouse: ${problem}` } : { page, row: lighthouseRow(run.lhr) });
    } catch (error) {
      results.push({ page, error: `Lighthouse не смог проверить страницу: ${error.message}` });
    } finally {
      await chrome.kill();
    }
    const last = results.at(-1);
    console.log(last.row ? `✓ Lighthouse ${page.title}: скорость ${last.row.performance}, LCP ${last.row.lcp}` : `! ${last.error}`);
  }
  return results;
}

async function main() {
  const { base, out } = parseAuditArgs(process.argv.slice(2));
  const { chromium } = require(resolveTool('playwright'));
  const axe = require(resolveTool('axe-core'));
  fs.mkdirSync(path.join(out, 'lighthouse'), { recursive: true });

  console.log(`Аудит ${base}`);
  const checks = await runAxe({ chromium, axeSource: axe.source, base });
  fs.writeFileSync(path.join(out, 'axe.json'), `${JSON.stringify(checks, null, 2)}\n`);
  // Lighthouse не встал или упал целиком — сводка по доступности всё равно нужна
  const lighthouse = await runLighthouse({ chromium, base, out })
    .catch((error) => LIGHTHOUSE_PAGES.map((page) => ({ page, error: error.message })));

  const summary = formatSummary({ base, date: new Date(), axeVersion: axe.version, checks, lighthouse });
  fs.writeFileSync(path.join(out, 'summary.md'), summary);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  console.log(`\n${summary}`);
  process.exitCode = auditExitCode(checks);
}

main().catch((error) => {
  console.error(`✗ ${error.message}`);
  process.exitCode = 2;
});
