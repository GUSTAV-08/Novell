import test from 'node:test';
import assert from 'node:assert/strict';
import { hashText } from '../src/lib/hash.js';
import { hashText as hashFromIndexer } from '../src/lib/indexer.js';
import { imageAttrs, IMAGE_ROOT } from '../src/lib/images.js';
import { imageAttrs as imageAttrsFromCore, IMAGE_ROOT as rootFromCore } from '../src/core/images.js';

test('хэш живёт в src/lib/hash.js; сборщик отдаёт тот же', () => {
  assert.match(hashText('абв'), /^[0-9a-f]{8}$/);
  assert.equal(hashFromIndexer, hashText);
});

test('атрибуты картинок — чистая функция в src/lib/images.js; core/images.js отдаёт ту же', () => {
  const manifest = { 'scenes/art': { w: 1600, h: 900, widths: [400, 800], fp: 'ab12' } };
  assert.equal(IMAGE_ROOT, 'assets/img/');
  assert.deepEqual(imageAttrs(manifest, 'scenes/art'), {
    src: 'assets/img/scenes/art-400.webp?v=ab12',
    srcset: 'assets/img/scenes/art-400.webp?v=ab12 400w, assets/img/scenes/art-800.webp?v=ab12 800w',
    width: 1600, height: 900, color: undefined, lqip: undefined,
  });
  assert.equal(imageAttrsFromCore, imageAttrs);
  assert.equal(rootFromCore, IMAGE_ROOT);
});
