import test from 'node:test';
import assert from 'node:assert/strict';
import { html, raw } from '../src/core/dom.js';

test('html: значения экранируются', () => {
  assert.equal(String(html`<p title="${'"x"'}">${'<b>жир</b>'}</p>`), '<p title="&quot;x&quot;">&lt;b&gt;жир&lt;/b&gt;</p>');
});

test('html: raw и вложенные шаблоны вставляются как есть', () => {
  const inner = html`<em>${'a&b'}</em>`;
  assert.equal(String(html`<p>${inner}${raw('<br>')}</p>`), '<p><em>a&amp;b</em><br></p>');
});

test('html: массивы склеиваются, пустые значения пропускаются', () => {
  const items = ['раз', 'два'].map((x) => html`<li>${x}</li>`);
  assert.equal(String(html`<ul>${items}</ul>${null}${undefined}${false}`), '<ul><li>раз</li><li>два</li></ul>');
  assert.equal(String(html`${0}`), '0');
});

test('plural: русские формы множественного числа', async () => {
  const { plural } = await import('../src/core/dom.js');
  const forms = ['глава', 'главы', 'глав'];
  assert.equal(plural(1, forms), 'глава');
  assert.equal(plural(21, forms), 'глава');
  assert.equal(plural(3, forms), 'главы');
  assert.equal(plural(73, forms), 'главы');
  assert.equal(plural(5, forms), 'глав');
  assert.equal(plural(11, forms), 'глав');
  assert.equal(plural(14, forms), 'глав');
  assert.equal(plural(112, forms), 'глав');
  assert.equal(plural(0, forms), 'глав');
});
