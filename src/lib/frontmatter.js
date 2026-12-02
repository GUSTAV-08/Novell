/**
 * Минимальный разбор front matter (подмножество YAML) без зависимостей.
 * Работает и в браузере, и в Node.
 *
 * Поддерживается:
 *   key: значение            — строка, число, true/false, null
 *   key: "в кавычках: можно" — строки в "..." или '...'
 *   key: [a, b, "c, d"]      — однострочный массив
 *   key:                     — блочный список
 *     - элемент
 *   # комментарий
 */

const NUMBER = /^-?\d+(\.\d+)?$/;

function unquote(raw) {
  const s = raw.trim();
  if (s.length >= 2 && ((s[0] === '"' && s.at(-1) === '"') || (s[0] === "'" && s.at(-1) === "'"))) {
    return { value: s.slice(1, -1), quoted: true };
  }
  return { value: s, quoted: false };
}

function scalar(raw) {
  const { value, quoted } = unquote(raw);
  if (quoted) return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value === 'null' || value === '~') return null;
  if (NUMBER.test(value)) return Number(value);
  return value;
}

/** Делит строку по запятым, не разрывая элементы в кавычках. */
function splitInlineArray(inner) {
  const items = [];
  let current = '';
  let quote = null;
  for (const ch of inner) {
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      current += ch;
      quote = ch;
    } else if (ch === ',') {
      items.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim() !== '') items.push(current);
  return items.map((item) => scalar(item)).filter((item) => item !== '');
}

function parseValue(raw) {
  const s = raw.trim();
  if (s.startsWith('[') && s.endsWith(']')) return splitInlineArray(s.slice(1, -1));
  return scalar(s);
}

function parseYamlSubset(source) {
  const data = {};
  let listKey = null;
  for (const line of source.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const item = /^\s+-\s+(.*)$/.exec(line) || /^-\s+(.*)$/.exec(line);
    if (item && listKey) {
      data[listKey].push(scalar(item[1]));
      continue;
    }
    const pair = /^([A-Za-z_][\w-]*)\s*:(.*)$/.exec(line);
    if (!pair) continue;
    const [, key, rest] = pair;
    if (rest.trim() === '') {
      data[key] = [];
      listKey = key;
    } else {
      data[key] = parseValue(rest);
      listKey = null;
    }
  }
  return data;
}

/**
 * @param {string} text
 * @returns {{ data: Record<string, unknown>, body: string }}
 */
export function parseFrontMatter(text) {
  const normalized = String(text).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  if (!normalized.startsWith('---\n')) return { data: {}, body: normalized };
  const end = normalized.indexOf('\n---', 3);
  if (end === -1) return { data: {}, body: normalized };
  const afterFence = normalized.indexOf('\n', end + 4);
  const body = afterFence === -1 ? '' : normalized.slice(afterFence + 1);
  return { data: parseYamlSubset(normalized.slice(4, end)), body };
}
