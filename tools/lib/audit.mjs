/**
 * Чистая логика аудита живого сайта (tools/audit.mjs): аргументы, какие страницы проверять,
 * код выхода и сводка Markdown. Покрыта тестами в tests/audit.test.mjs.
 */

const USAGE = 'node tools/audit.mjs --base https://gustav-08.github.io/Novell/ [--out audit-report]';

/** @returns {{ base: string, out: string }} base — всегда с «/» на конце */
export function parseAuditArgs(argv) {
  const value = (flag) => {
    const i = argv.indexOf(flag);
    return i === -1 ? undefined : argv[i + 1];
  };
  const base = value('--base');
  if (!base || !/^https?:\/\//.test(base)) throw new Error(`Нужен --base с адресом сайта (http:// или https://): ${USAGE}`);
  return { base: base.replace(/\/?$/, '/'), out: value('--out') || 'audit-report' };
}

const ROUTES = [
  { name: 'home', title: 'Главная', hash: '#/' },
  { name: 'toc', title: 'Оглавление', hash: '#/read' },
  { name: 'chapter', title: 'Глава 1', hash: '#/read/1/1' },
  { name: 'character', title: 'Персонаж', hash: '#/characters/draynord' },
  { name: 'codex', title: 'Кодекс', hash: '#/codex' },
  { name: 'map', title: 'Карта', hash: '#/map' },
  { name: 'gallery', title: 'Галерея', hash: '#/gallery' },
  { name: 'settings', title: 'Настройки', hash: '#/settings' },
  { name: 'bookmarks', title: 'Закладки', hash: '#/bookmarks' },
];

/**
 * Страницы для поисковиков (s/, без приложения) — как их видит новый читатель из поиска:
 * без сохранённых настроек, иначе страница сразу переадресует в приложение.
 */
const STATIC_ROUTES = [
  { name: 'static-chapter', title: 'Глава 1 (страница для поисковиков)', path: 's/read/1/1.html', static: true },
  { name: 'static-codex', title: 'Кодекс (страница для поисковиков)', path: 's/codex.html', static: true },
];

/** Страницы для axe; статья Кодекса — первая из data/codex.json сайта (адреса статей меняются). */
export function auditRoutes(codex) {
  const routes = [...ROUTES];
  const article = codex?.articles?.[0];
  if (article) {
    const at = routes.findIndex((r) => r.name === 'codex') + 1;
    routes.splice(at, 0, { name: 'article', title: `Статья Кодекса «${article.title ?? article.id}»`, hash: `#/codex/${article.category}/${article.id}` });
  }
  return [...routes, ...STATIC_ROUTES];
}

/** Адрес проверки: приложение — сайт + #/…, страница для поисковиков — сайт + s/….html. */
export const routeUrl = (base, route) => `${base}${route.static ? route.path : route.hash}`;

/** Lighthouse — самые тяжёлые и самые посещаемые страницы и вход из поиска, как телефон. */
export const LIGHTHOUSE_PAGES = [
  { name: 'home', title: 'Главная', hash: '#/' },
  { name: 'chapter', title: 'Глава 1', hash: '#/read/1/1' },
  { name: 'codex', title: 'Кодекс', hash: '#/codex' },
  { name: 'map', title: 'Карта', hash: '#/map' },
  STATIC_ROUTES[0],
];

const BLOCKING = new Set(['serious', 'critical']);
const isBlocking = (violation) => BLOCKING.has(violation.impact);

/**
 * Код выхода 1 — серьёзные нарушения доступности (serious/critical) или не открылась ни одна страница
 * (сайт недоступен или сломан — проверки не было). Отдельная страница не открылась или упала
 * с ошибкой — это в сводке, но не повод для письма каждую неделю.
 */
export function auditExitCode(checks) {
  if (!checks.some((check) => !check.error)) return 1;
  return checks.some((check) => (check.violations ?? []).some(isBlocking)) ? 1 : 0;
}

const decimal = (value, digits) => value.toFixed(digits).replace('.', ',');
const score = (category) => (typeof category?.score === 'number' ? Math.round(category.score * 100) : '—');
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

/** Главное из отчёта Lighthouse (LHR): баллы из 100 и три показателя скорости. */
export function lighthouseRow(lhr) {
  const metric = (id) => lhr?.audits?.[id]?.numericValue;
  const lcp = metric('largest-contentful-paint');
  const tbt = metric('total-blocking-time');
  const cls = metric('cumulative-layout-shift');
  const clsRounded = isNumber(cls) ? Math.round(cls * 100) / 100 : null;
  return {
    performance: score(lhr?.categories?.performance),
    accessibility: score(lhr?.categories?.accessibility),
    bestPractices: score(lhr?.categories?.['best-practices']),
    seo: score(lhr?.categories?.seo),
    lcp: isNumber(lcp) ? `${decimal(lcp / 1000, 1)} с` : '—',
    tbt: isNumber(tbt) ? `${Math.round(tbt)} мс` : '—',
    cls: clsRounded === null ? '—' : clsRounded === 0 ? '0' : decimal(clsRounded, 2),
  };
}

const VIEWPORTS = { phone: 'телефон', desktop: 'компьютер' };
const MODES = { standard: '«Стандарт»', lite: '«Лайт»' };
const IMPACTS = ['critical', 'serious', 'moderate', 'minor'];
const PLACES_SHOWN = 4;

const where = (check) => `${check.route.title} — ${VIEWPORTS[check.viewport] ?? check.viewport}${check.mode ? `, ${MODES[check.mode] ?? check.mode}` : ''}`;
const firstLine = (text) => String(text ?? '').split('\n')[0].trim();
const cell = (text) => String(text ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();
const rank = (impact) => (IMPACTS.includes(impact) ? IMPACTS.indexOf(impact) : IMPACTS.length);

function places(list) {
  const shown = list.slice(0, PLACES_SHOWN).join('; ');
  return list.length > PLACES_SHOWN ? `${shown} и ещё ${list.length - PLACES_SHOWN}` : shown;
}

/**
 * Сводка для страницы запуска в Actions и для summary.md.
 * @param {{
 *   base: string, date?: Date, axeVersion?: string,
 *   checks: Array<{ route: { name, title }, viewport: string, mode: string, violations?: object[], pageErrors?: string[], error?: string }>,
 *   lighthouse?: Array<{ page: { name, title }, row?: ReturnType<typeof lighthouseRow>, error?: string }>,
 * }} input
 */
export function formatSummary({ base, date = new Date(), axeVersion = '', checks, lighthouse = [] }) {
  const lines = [`# Аудит сайта — ${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`, '', `Сайт: ${base}`, ''];

  // Доступность: одна строка на правило, места — где оно нарушено
  const pages = (list) => new Set(list.map((c) => c.route.name)).size;
  const statics = pages(checks.filter((c) => c.route.static));
  lines.push(`## Доступность (axe-core${axeVersion ? ` ${axeVersion}` : ''})`, '');
  lines.push(`Проверок: ${checks.length} — страниц ${pages(checks.filter((c) => !c.route.static))} × телефон и компьютер × «Стандарт» и «Лайт»`
    + `${statics ? `, страниц для поисковиков ${statics} × телефон и компьютер` : ''}.`, '');
  const rules = new Map();
  for (const check of checks) {
    for (const violation of check.violations ?? []) {
      const rule = rules.get(violation.id) ?? { id: violation.id, impact: violation.impact, help: violation.help, helpUrl: violation.helpUrl, places: [] };
      rule.places.push(where(check));
      rules.set(violation.id, rule);
    }
  }
  const sorted = [...rules.values()].sort((a, b) => rank(a.impact) - rank(b.impact) || b.places.length - a.places.length || a.id.localeCompare(b.id));
  const blocking = sorted.filter(isBlocking);
  const failed = checks.filter((c) => c.error).length;
  const notOpened = failed ? ` Не открылись: ${failed} — см. «Ошибки страниц».` : '';
  if (failed === checks.length) lines.push('⚠ Ни одна страница не открылась — доступность не проверена, поэтому запуск завершился с ошибкой.', '');
  else if (blocking.length) lines.push(`❌ Серьёзные нарушения доступности: ${blocking.length} (serious/critical) — поэтому запуск завершился с ошибкой.${notOpened}`, '');
  else lines.push(`✅ Серьёзных нарушений доступности нет (serious/critical).${notOpened}`, '');
  if (sorted.length) {
    lines.push('| Правило | Важность | Проверок | Где | Что не так |', '|---|---|---|---|---|');
    for (const rule of sorted) {
      lines.push(`| [${rule.id}](${rule.helpUrl}) | ${rule.impact} | ${rule.places.length} | ${cell(places(rule.places))} | ${cell(rule.help)} |`);
    }
    lines.push('', 'Подробности с элементами страниц — в axe.json артефакта запуска «audit-report».');
  } else if (failed < checks.length) {
    lines.push('Нарушений не найдено.');
  }

  // Страницы, которые не открылись или упали с ошибкой
  const broken = checks.filter((c) => c.error || c.pageErrors?.length);
  if (broken.length) {
    lines.push('', '## Ошибки страниц', '');
    for (const check of broken) {
      if (check.error) lines.push(`- ${where(check)}: не открылась — ${firstLine(check.error)}`);
      if (check.pageErrors?.length) lines.push(`- ${where(check)}: ${check.pageErrors.map(firstLine).join('; ')}`);
    }
  }

  // Скорость
  lines.push('', '## Скорость и качество (Lighthouse, телефон)', '');
  if (!lighthouse.length) {
    lines.push('Lighthouse не запускался.');
  } else {
    lines.push('| Страница | Скорость | Доступность | Практики | SEO | LCP | TBT | CLS |', '|---|---|---|---|---|---|---|---|');
    for (const item of lighthouse) {
      const r = item.row;
      lines.push(r
        ? `| ${item.page.title} | ${r.performance} | ${r.accessibility} | ${r.bestPractices} | ${r.seo} | ${r.lcp} | ${r.tbt} | ${r.cls} |`
        : `| ${item.page.title} | ${cell(firstLine(item.error))} | | | | | | |`);
    }
    lines.push('', 'LCP — когда показался главный элемент (хорошо — до 2,5 с), TBT — сколько страница не отвечала при загрузке '
      + '(хорошо — до 200 мс), CLS — насколько сдвигалась вёрстка (хорошо — до 0,1). Полные отчёты — lighthouse/*.html в артефакте.');
  }
  return `${lines.join('\n')}\n`;
}
