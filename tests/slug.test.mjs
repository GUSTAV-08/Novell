import test from 'node:test';
import assert from 'node:assert/strict';
import { slugify } from '../src/lib/slug.js';

test('транслитерирует кириллицу в латиницу', () => {
  assert.equal(slugify('Лютоволк'), 'lyutovolk');
  assert.equal(slugify('Шерстистый носорог'), 'sherstistyy-nosorog');
  assert.equal(slugify('Щит и меч'), 'shchit-i-mech');
  assert.equal(slugify('Цуругами'), 'tsurugami');
  assert.equal(slugify('Хроники'), 'khroniki');
});

test('ё, й, ь, ъ обрабатываются предсказуемо', () => {
  assert.equal(slugify('Ёж'), 'ezh');
  assert.equal(slugify('Тайный'), 'taynyy');
  assert.equal(slugify('Подъём, тень'), 'podem-ten');
});

test('пунктуация и скобки превращаются в одиночные дефисы', () => {
  assert.equal(slugify('Мимик (Север)'), 'mimik-sever');
  assert.equal(slugify("Тал'Элендрис"), 'talelendris');
  assert.equal(slugify('  Предание: Шаман и Драйнорд (о Севере)  '), 'predanie-shaman-i-draynord-o-severe');
});

test('латиница и цифры сохраняются, регистр понижается', () => {
  assert.equal(slugify('Seekers'), 'seekers');
  assert.equal(slugify('Глава 12'), 'glava-12');
});

test('пустая строка даёт пустой slug', () => {
  assert.equal(slugify(''), '');
  assert.equal(slugify('!!!'), '');
});
