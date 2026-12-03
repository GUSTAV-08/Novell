/**
 * Чистые функции админки (покрыты тестами в tests/authoring.test.mjs):
 * сборка и разбор файлов глав и статей, очистка анкет, имена файлов и хэши git.
 */
import { parseFrontMatter, stringifyFrontMatter } from '../lib/frontmatter.js';
import { parseChapterHeading } from '../lib/book.js';
import { slugify } from '../lib/slug.js';
import { parsePublishDate, hasPublishTime } from '../lib/news.js';

/* ---------------- Главы ---------------- */

export const CHAPTER_KINDS = [
  { value: 'chapter', label: 'Глава' },
  { value: 'prologue', label: 'Пролог' },
  { value: 'interlude', label: 'Интерлюдия' },
  { value: 'epilogue', label: 'Эпилог' },
  { value: 'other', label: 'Свой заголовок' },
];
const KIND_WORD = { prologue: 'Пролог', interlude: 'Интерлюдия', epilogue: 'Эпилог' };

/** «Глава 12. След взрослого», «Пролог. …», «Эпилог»; для «other» — название как есть. */
export function chapterHeading({ kind = 'chapter', number, title = '' }) {
  const name = String(title).trim();
  if (kind === 'other') return name;
  const head = kind === 'chapter' ? `Глава ${number}` : KIND_WORD[kind] ?? 'Глава';
  return name ? `${head}. ${name}` : head;
}

/** Текст из редактора: переводы строк, хвостовые пробелы и пустые строки по краям. */
export function normalizeText(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+$/, ''))
    .join('\n')
    .replace(/^\n+|\n+$/g, '');
}

export function composeChapter({ kind = 'chapter', number, title = '', draft = false, publishedAt = '', text = '' }) {
  const body = `# ${chapterHeading({ kind, number, title })}\n\n${normalizeText(text)}\n`;
  return stringifyFrontMatter({ publishedAt: String(publishedAt ?? '').trim() || undefined, draft: draft ? true : undefined }, body);
}

const pad2 = (n) => String(n).padStart(2, '0');

/**
 * Дата и время из формы главы (по часам автора) → publishedAt: «2026-12-11T18:00+05:00».
 * Без времени — только дата (публикуется сразу), без даты — пусто.
 * offsetMinutes — как у Date#getTimezoneOffset() (для UTC+5 это −300).
 */
export function toPublishedAt({ date = '', time = '' } = {}, offsetMinutes = 0) {
  if (!date) return '';
  if (!time) return date;
  const minutes = -offsetMinutes;
  const abs = Math.abs(minutes);
  return `${date}T${time.slice(0, 5)}${minutes < 0 ? '-' : '+'}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

/** publishedAt → { date, time } для формы, в часовом поясе автора; дата без времени остаётся как есть. */
export function splitPublishedAt(value, offsetMinutes = 0) {
  const at = parsePublishDate(value);
  if (!at) return { date: '', time: '' };
  if (!hasPublishTime(value)) return { date: String(value).trim(), time: '' };
  const local = new Date(at.getTime() - offsetMinutes * 60000).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 16) };
}

/** Файл главы → поля редактора (вид, номер, название, черновик, текст без заголовка). */
export function parseChapterFile(source) {
  const { data, body } = parseFrontMatter(source);
  const lines = body.split('\n');
  const index = lines.findIndex((line) => /^#\s/.test(line));
  const heading = index === -1 ? { kind: 'other', number: null, title: '' } : parseChapterHeading(lines[index]);
  const text = normalizeText(index === -1 ? body : lines.slice(index + 1).join('\n'));
  const kind = ['chapter', 'prologue', 'interlude', 'epilogue'].includes(heading.kind) ? heading.kind : 'other';
  return {
    kind,
    number: heading.number,
    title: kind === 'other' ? (index === -1 ? '' : lines[index].replace(/^#\s*/, '').trim()) : heading.title ?? '',
    draft: data.draft === true,
    publishedAt: String(data.publishedAt ?? data.published ?? ''),
    text,
  };
}

/** 73, «Возвращение командира» → «073-vozvrashchenie-komandira.md». */
export function chapterFileName(number, title) {
  const slug = slugify(String(title ?? '')).slice(0, 60).replace(/-+$/, '');
  return `${String(number).padStart(3, '0')}${slug ? `-${slug}` : ''}.md`;
}

export function nextChapterNumber(chapters) {
  const numbers = chapters.map((c) => Number.parseInt(c.id, 10)).filter(Number.isFinite);
  return numbers.length ? Math.max(...numbers) + 1 : 1;
}

/* ---------------- Статьи Кодекса ---------------- */

export const ARTICLE_KEYS = ['title', 'aliases', 'tags', 'region', 'danger', 'image', 'order', 'sources', 'unlockChapter', 'draft'];

/**
 * Статья Кодекса: шапка + текст. keyOrder — порядок полей исходного файла: при правке
 * существующей статьи поля остаются на своих местах, и в истории видно только изменённое.
 */
export function composeArticle(data, body, { keyOrder = [] } = {}) {
  const ordered = {};
  const keys = [...new Set([...keyOrder, ...ARTICLE_KEYS, ...Object.keys(data)])];
  for (const key of keys) {
    const value = data[key];
    if (key === 'draft' && value !== true) continue;
    if (value !== undefined) ordered[key] = value;
  }
  return stringifyFrontMatter(ordered, `${normalizeText(body)}\n`, { quote: ['danger'] });
}

export function parseArticleFile(source) {
  const { data, body } = parseFrontMatter(source);
  return { data, body: normalizeText(body) };
}

/* ---------------- Данные ---------------- */

/** Убирает пустые строки, списки и объекты (вложенно). Числа и false сохраняются. */
export function cleanObject(value) {
  if (typeof value === 'string') return value.trim() === '' ? undefined : value.trim();
  if (Array.isArray(value)) {
    const items = value.map(cleanObject).filter((item) => item !== undefined);
    return items.length ? items : undefined;
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, inner] of Object.entries(value)) {
      const cleaned = cleanObject(inner);
      if (cleaned !== undefined) out[key] = cleaned;
    }
    return Object.keys(out).length ? out : undefined;
  }
  return value === null ? undefined : value;
}

export function uniqueId(base, taken) {
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

/** JSON-файл контента в каноническом виде (как в репозитории): 2 пробела и перевод строки в конце. */
export const toJsonFile = (value) => `${JSON.stringify(value, null, 2)}\n`;

/* ---------------- Git ---------------- */

const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** SHA-1 объекта git (как git hash-object): по нему видно, изменился ли файл в репозитории. */
export async function gitBlobSha(bytes) {
  const header = new TextEncoder().encode(`blob ${bytes.length}\0`);
  const data = new Uint8Array(header.length + bytes.length);
  data.set(header);
  data.set(bytes, header.length);
  return hex(await crypto.subtle.digest('SHA-1', data));
}

/* ---------------- Порядок полей по схеме ---------------- */

/** Описание поля схемы с подставленной ссылкой $ref (#/definitions/…); refName — имя ссылки. */
export function resolveDef(def, schema) {
  if (!def?.$ref) return def ?? {};
  const name = def.$ref.split('/').pop();
  const { $ref, ...own } = def;
  return { ...(schema.definitions?.[name] ?? schema.$defs?.[name] ?? {}), ...own, refName: name };
}

function mergeKeys(originalKeys, schemaKeys, keys) {
  const result = originalKeys.filter((key) => keys.includes(key));
  for (const key of keys) {
    if (result.includes(key)) continue;
    const position = schemaKeys.indexOf(key);
    let at = position === -1 ? result.length : 0;
    if (position !== -1) {
      result.forEach((existing, i) => {
        const index = schemaKeys.indexOf(existing);
        if (index !== -1 && index < position) at = i + 1;
      });
    }
    result.splice(at, 0, key);
  }
  return result;
}

/**
 * Упорядочивает поля как в исходном файле, а новые ставит на их место по схеме:
 * правка анкеты меняет в файле только то, что действительно изменилось.
 */
export function orderLike(value, original, def, schema = def) {
  const resolved = resolveDef(def, schema);
  if (Array.isArray(value)) return value.map((item, i) => orderLike(item, Array.isArray(original) ? original[i] : undefined, resolved.items, schema));
  if (!value || typeof value !== 'object') return value;
  const schemaKeys = Object.keys(resolved.properties ?? {});
  const originalKeys = original && typeof original === 'object' && !Array.isArray(original) ? Object.keys(original) : [];
  const out = {};
  for (const key of mergeKeys(originalKeys, schemaKeys, Object.keys(value))) {
    out[key] = orderLike(value[key], original?.[key], resolved.properties?.[key], schema);
  }
  return out;
}
