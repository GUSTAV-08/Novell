import test from 'node:test';
import assert from 'node:assert/strict';
import { shareUrl } from '../src/lib/share.js';

const APP = 'https://gustav-08.github.io/Novell/';

test('глава, персонаж, статья и арт делятся страницей-превью', () => {
  assert.equal(shareUrl(APP, '#/read/1/12'), `${APP}s/read/1/12.html`);
  assert.equal(shareUrl(APP, '#/characters/kaern'), `${APP}s/characters/kaern.html`);
  assert.equal(shareUrl(APP, '#/codex/bestiary/lyutovolk'), `${APP}s/codex/bestiary/lyutovolk.html`);
  assert.equal(shareUrl(`${APP}index.html?utm=x`, '#/gallery/first-sea'), `${APP}s/gallery/first-sea.html`);
});

test('остальные страницы делятся обычной ссылкой', () => {
  assert.equal(shareUrl(APP, '#/map/political'), `${APP}#/map/political`);
  assert.equal(shareUrl(APP, '#/read/1/12?p=40'), `${APP}s/read/1/12.html`);
  assert.equal(shareUrl(APP, ''), APP);
  assert.equal(shareUrl(APP, '#/codex/bestiary'), `${APP}#/codex/bestiary`);
});
