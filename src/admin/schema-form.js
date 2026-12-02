/**
 * Визуальная форма по JSON Schema (анкета персонажа: content/characters/_schema.json).
 * Строки, тексты, числа, вложенные разделы и списки (добавить, убрать, переставить).
 * Схема — единственный источник: новое поле в ней сразу появляется в админке.
 */
import { resolveDef } from './authoring.js';

let uid = 0;

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'className') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

const getAt = (obj, path) => path.reduce((value, key) => (value == null ? undefined : value[key]), obj);

function setAt(obj, path, value) {
  let target = obj;
  path.slice(0, -1).forEach((key, i) => {
    if (target[key] == null || typeof target[key] !== 'object') target[key] = typeof path[i + 1] === 'number' ? [] : {};
    target = target[key];
  });
  target[path.at(-1)] = value;
}

const pathKey = (path) => path.map((p) => (typeof p === 'number' ? '*' : p)).join('.');

function emptyFor(def) {
  if (def.type === 'object') return {};
  if (def.type === 'array') return [];
  if (def.type === 'integer' || def.type === 'number') return undefined;
  return '';
}

/**
 * @param {HTMLElement} root
 * @param {object} options
 * @param {object} options.schema — JSON Schema
 * @param {object} options.value — начальные данные (копируются)
 * @param {{ title: string, keys: string[] }[]} options.groups — раскладка верхних полей по разделам
 * @param {Record<string, string>} [options.labels] — подписи полей по имени; «hint:имя» — своя подсказка, «enum:значение» — подпись варианта
 * @param {Record<string, Function>} [options.widgets] — свои поля по пути («relations.*.id») или ссылке («ref:imageId»)
 * @param {string[]} [options.readonly] — пути только для чтения
 * @param {() => void} [options.onChange]
 */
export function schemaForm(root, { schema, value, groups, labels = {}, widgets = {}, readonly = [], onChange }) {
  let state = structuredClone(value ?? {});
  const changed = () => onChange?.();

  const labelFor = (key, def) => {
    if (labels[key]) return labels[key];
    const description = String(def.description ?? '');
    if (description && description.length <= 40) return description.replace(/\.$/, '');
    return typeof key === 'number' ? `№ ${key + 1}` : key;
  };
  const hintFor = (key, def) => {
    if (labels[`hint:${key}`] !== undefined) return labels[`hint:${key}`];
    const description = String(def.description ?? '');
    return labels[key] && description && description !== labels[key] ? description : (description.length > 40 ? description : '');
  };

  function scalar(def, path, key, itemLabel = '') {
    const id = `sf-${(uid += 1)}`;
    const current = getAt(state, path);
    const custom = widgets[pathKey(path)] ?? (def.refName ? widgets[`ref:${def.refName}`] : null);
    const disabled = readonly.includes(pathKey(path));
    const commit = (next) => {
      setAt(state, path, next);
      changed();
    };
    let control;
    if (custom) {
      control = custom({ id, value: current ?? '', disabled, onInput: commit });
    } else if (def.enum) {
      control = el('select', { className: 'field', id, disabled, onchange: (e) => commit(e.target.value) },
        el('option', { value: '', text: '—' }),
        ...def.enum.map((option) => el('option', { value: option, selected: option === current, text: labels[`enum:${option}`] ?? option })));
    } else if (def.type === 'integer' || def.type === 'number') {
      const isScale = def.minimum !== undefined && def.maximum !== undefined && def.maximum - def.minimum <= 20;
      const output = el('output', { className: 'sf-scale-value', for: id, text: current ?? '—' });
      const field = el('input', {
        className: isScale ? 'sf-range' : 'field',
        id,
        type: isScale ? 'range' : 'number',
        min: def.minimum,
        max: def.maximum,
        step: def.type === 'integer' ? 1 : 'any',
        value: current ?? (isScale ? def.minimum : ''),
        disabled,
        oninput: (e) => {
          const next = e.target.value === '' ? undefined : Number(e.target.value);
          output.textContent = next ?? '—';
          commit(next);
        },
      });
      control = isScale ? el('div', { className: 'sf-scale' }, field, output) : field;
    } else if (def.refName === 'text' || String(current ?? '').length > 90) {
      const lines = Math.min(12, Math.max(2, Math.ceil(String(current ?? '').length / 70)));
      control = el('textarea', { className: 'field adm-textarea', id, rows: lines, disabled, oninput: (e) => commit(e.target.value) });
      control.value = current ?? '';
    } else {
      control = el('input', { className: 'field', id, value: current ?? '', disabled, oninput: (e) => commit(e.target.value) });
    }
    // У элементов списка нет своей подписи — называем поле для экранного диктора («Прозвища, № 2»)
    const target = control.matches('input, select, textarea') ? control : control.querySelector('input, select, textarea');
    if (itemLabel && target) target.setAttribute('aria-label', itemLabel);
    const hint = hintFor(key, def);
    return el('div', { className: 'adm-field' },
      typeof key === 'number' ? null : el('label', { className: 'adm-label', for: id, text: labelFor(key, def) }),
      control,
      hint ? el('p', { className: 'adm-hint', text: hint }) : null);
  }

  function objectNode(def, path, key, { legend = true, itemLabel = '' } = {}) {
    const fieldset = el('fieldset', { className: 'adm-fieldset sf-object', 'aria-label': itemLabel || undefined });
    if (legend) fieldset.append(el('legend', { text: labelFor(key, def) }));
    const hint = legend ? hintFor(key, def) : '';
    if (hint) fieldset.append(el('p', { className: 'adm-hint', text: hint }));
    const grid = el('div', { className: 'sf-grid' });
    for (const [childKey, childDef] of Object.entries(def.properties ?? {})) {
      grid.append(node(childDef, [...path, childKey], childKey));
    }
    fieldset.append(grid);
    return fieldset;
  }

  function arrayNode(def, path, key) {
    const itemDef = resolveDef(def.items, schema);
    const fieldset = el('fieldset', { className: 'adm-fieldset sf-array' }, el('legend', { text: labelFor(key, def) }));
    const hint = hintFor(key, def);
    if (hint) fieldset.append(el('p', { className: 'adm-hint', text: hint }));
    const listEl = el('ol', { className: 'sf-items' });
    const add = el('button', {
      type: 'button',
      className: 'btn sf-add',
      text: `+ Добавить${itemDef.type === 'object' ? '' : ' строку'}`,
      onclick: () => {
        const items = getAt(state, path) ?? [];
        setAt(state, path, [...items, emptyFor(itemDef)]);
        renderItems();
        changed();
        listEl.lastElementChild?.querySelector('input, textarea, select')?.focus();
      },
    });
    function move(index, delta) {
      const items = [...(getAt(state, path) ?? [])];
      const target = index + delta;
      if (target < 0 || target >= items.length) return;
      [items[index], items[target]] = [items[target], items[index]];
      setAt(state, path, items);
      renderItems();
      changed();
    }
    function renderItems() {
      listEl.replaceChildren(...(getAt(state, path) ?? []).map((_, index) => {
        const label = `${labelFor(key, def)}, № ${index + 1}`;
        const controls = el('div', { className: 'sf-item-controls' },
          el('button', { type: 'button', className: 'icon-button', 'aria-label': `${label}: выше`, title: 'Выше', text: '↑', onclick: () => move(index, -1) }),
          el('button', { type: 'button', className: 'icon-button', 'aria-label': `${label}: ниже`, title: 'Ниже', text: '↓', onclick: () => move(index, 1) }),
          el('button', {
            type: 'button',
            className: 'icon-button sf-remove',
            'aria-label': `${label}: убрать`,
            title: 'Убрать',
            text: '×',
            onclick: () => {
              const items = [...(getAt(state, path) ?? [])];
              items.splice(index, 1);
              setAt(state, path, items);
              renderItems();
              changed();
            },
          }));
        const body = itemDef.type === 'object'
          ? objectNode(itemDef, [...path, index], index, { legend: false, itemLabel: label })
          : scalar(itemDef, [...path, index], index, label);
        return el('li', { className: 'sf-item' }, body, controls);
      }));
    }
    renderItems();
    fieldset.append(listEl, add);
    return fieldset;
  }

  function node(rawDef, path, key) {
    const def = resolveDef(rawDef, schema);
    if (def.type === 'object' && def.properties) return objectNode(def, path, key);
    if (def.type === 'array') return arrayNode(def, path, key);
    return scalar(def, path, key);
  }

  function render() {
    const known = new Set(groups.flatMap((g) => g.keys));
    const extra = Object.keys(state).filter((key) => !known.has(key) && key !== '$schema' && !schema.properties?.[key]);
    root.replaceChildren(...groups.map((group, i) => el('details', { className: 'adm-card sf-group', open: i === 0 || undefined },
      el('summary', { text: group.title }),
      el('div', { className: 'sf-grid' }, ...group.keys.filter((key) => schema.properties?.[key]).map((key) => node(schema.properties[key], [key], key))))));
    if (extra.length) {
      root.append(el('p', { className: 'adm-hint', text: `Поля вне схемы (${extra.join(', ')}) сохраняются как есть — их можно править во вкладке JSON.` }));
    }
  }
  render();

  return {
    get value() {
      return state;
    },
    set value(next) {
      state = structuredClone(next ?? {});
      render();
    },
  };
}
