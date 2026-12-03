import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBlocks, renderInline, renderBlocks, typography } from '../src/lib/markdown.js';

/* ---------- parseBlocks ---------- */

test('каждая непустая строка — отдельный абзац, пустые строки не важны', () => {
  const blocks = parseBlocks('Первый.\nВторой.\n\n\nТретий.');
  assert.deepEqual(blocks, [
    { type: 'paragraph', text: 'Первый.' },
    { type: 'paragraph', text: 'Второй.' },
    { type: 'paragraph', text: 'Третий.' },
  ]);
});

test('пробелы по краям строки обрезаются', () => {
  assert.deepEqual(parseBlocks('   Где герой.  '), [{ type: 'paragraph', text: 'Где герой.' }]);
});

test('заголовки разных уровней', () => {
  assert.deepEqual(parseBlocks('# Глава 1. Кадр\n## Часть\n### Деталь'), [
    { type: 'heading', level: 1, text: 'Глава 1. Кадр' },
    { type: 'heading', level: 2, text: 'Часть' },
    { type: 'heading', level: 3, text: 'Деталь' },
  ]);
});

test('разрывы сцены: ---, длинные тире, *** и * * *', () => {
  const blocks = parseBlocks('А\n---\nБ\n---------------------------\nВ\n***\nГ\n* * *\nД');
  assert.deepEqual(blocks.map((b) => b.type), [
    'paragraph', 'break', 'paragraph', 'break', 'paragraph', 'break', 'paragraph', 'break', 'paragraph',
  ]);
});

test('реплика с дефисом в книжном режиме остаётся абзацем, а не списком', () => {
  assert.deepEqual(parseBlocks('- Крепкий.\n- Хороший мальчик.'), [
    { type: 'paragraph', text: '- Крепкий.' },
    { type: 'paragraph', text: '- Хороший мальчик.' },
  ]);
});

test('в режиме статьи строки с дефисом собираются в список', () => {
  assert.deepEqual(parseBlocks('Вступление\n- один\n- два\nИтог', { mode: 'article' }), [
    { type: 'paragraph', text: 'Вступление' },
    { type: 'list', items: ['один', 'два'] },
    { type: 'paragraph', text: 'Итог' },
  ]);
});

test('подряд идущие строки цитаты объединяются в одну цитату', () => {
  assert.deepEqual(parseBlocks('> Первая строка\n> Вторая строка\nПосле'), [
    { type: 'quote', lines: ['Первая строка', 'Вторая строка'] },
    { type: 'paragraph', text: 'После' },
  ]);
});

test('иллюстрация по id из галереи, с подписью и без', () => {
  assert.deepEqual(parseBlocks('![[birth-of-legend]]\n![[first-sea|Закат над морем]]'), [
    { type: 'figure', ref: 'birth-of-legend', caption: '' },
    { type: 'figure', ref: 'first-sea', caption: 'Закат над морем' },
  ]);
});

test('иллюстрация обычным markdown-синтаксисом', () => {
  assert.deepEqual(parseBlocks('![Иллюстрация](assets/img/x.webp)'), [
    { type: 'figure', src: 'assets/img/x.webp', alt: 'Иллюстрация' },
  ]);
});

/* ---------- typography ---------- */

test('дефис в начале реплики становится длинным тире', () => {
  assert.equal(typography('- Крепкий.'), '— Крепкий.');
});

test('дефис между словами с пробелами становится тире с неразрывным пробелом', () => {
  assert.equal(typography('Настоящий бой - это поиск'), 'Настоящий бой — это поиск');
  assert.equal(typography('- Тогда простудишься, - ответил он.'), '— Тогда простудишься, — ответил он.');
});

test('дефисы внутри слов и чисел не трогаются', () => {
  assert.equal(typography('что-то на -990m, 18-20 лет'), 'что-то на -990m, 18-20 лет');
});

test('три точки становятся многоточием', () => {
  assert.equal(typography('Значит...'), 'Значит…');
});

test('прямые кавычки становятся ёлочками', () => {
  assert.equal(typography('Что значит "уже"?'), 'Что значит «уже»?');
  assert.equal(typography('"...Я младенец."'), '«…Я младенец.»');
  assert.equal(typography('*"Требуются авантюристы."*'), '*«Требуются авантюристы.»*');
});

test('вложенные кавычки становятся „лапками“ внутри «ёлочек»', () => {
  assert.equal(typography('"Он сказал: "нет""'), '«Он сказал: „нет“»');
});

test('кавычки внутри уже открытой внешней цитаты (depth: 1) — сразу „лапки“', () => {
  assert.equal(typography('Спроси себя: "А чем заплатить?"', { depth: 1 }), 'Спроси себя: „А чем заплатить?“');
});

/* ---------- renderInline ---------- */

test('HTML экранируется', () => {
  assert.equal(renderInline('<img src=x onerror=alert(1)> & co', { typography: false }), '&lt;img src=x onerror=alert(1)&gt; &amp; co');
});

test('жирный и курсив', () => {
  assert.equal(renderInline('**Первый этап** оказался *скучным*', { typography: false }), '<strong>Первый этап</strong> оказался <em>скучным</em>');
});

test('непарная звёздочка остаётся как есть', () => {
  assert.equal(renderInline('5 * 3 = 15', { typography: false }), '5 * 3 = 15');
});

test('ссылки [[...]] разрешаются через resolveLink', () => {
  const resolveLink = (target) => (target === 'Лютоволк' ? '#/codex/bestiary/lyutovolk' : null);
  assert.equal(
    renderInline('См. [[Лютоволк]] и [[Лютоволк|волков]].', { resolveLink, typography: false }),
    'См. <a class="md-link" href="#/codex/bestiary/lyutovolk">Лютоволк</a> и <a class="md-link" href="#/codex/bestiary/lyutovolk">волков</a>.',
  );
});

test('неразрешённая ссылка выводится как текст с пометкой', () => {
  assert.equal(renderInline('[[Неизвестно]]', { typography: false }), '<span class="md-link is-missing">Неизвестно</span>');
});

test('спойлер ||...|| оборачивается в скрытый элемент', () => {
  assert.equal(
    renderInline('Он станет ||Императором||.', { typography: false }),
    'Он станет <span class="spoiler" tabindex="0" role="button" aria-label="Спойлер — нажмите, чтобы показать">Императором</span>.',
  );
});

test('типографика применяется по умолчанию и не ломает экранирование', () => {
  assert.equal(renderInline('- "Да" <нет>'), '— «Да» &lt;нет&gt;');
});

/* ---------- renderBlocks ---------- */

test('абзацы получают порядковые индексы для закладок', () => {
  const html = renderBlocks(parseBlocks('Один\nДва'), { typography: false });
  assert.equal(html, '<p data-i="0">Один</p>\n<p data-i="1">Два</p>');
});

test('строка целиком жирным оформляется как подзаголовок сцены', () => {
  const html = renderBlocks(parseBlocks('**1. Ворота Элендриса**'), { typography: false });
  assert.equal(html, '<p class="md-scene-title" data-i="0"><strong>1. Ворота Элендриса</strong></p>');
});

test('разрыв сцены, цитата и заголовок', () => {
  const html = renderBlocks(parseBlocks('## Часть\n---\n> Строка 1\n> Строка 2'), { typography: false });
  assert.equal(
    html,
    '<h3 data-i="0">Часть</h3>\n<hr class="md-break" data-i="1">\n<blockquote class="md-quote" data-i="2"><p>Строка 1</p><p>Строка 2</p></blockquote>',
  );
});

test('иллюстрация из галереи рендерится через resolveFigure', () => {
  const resolveFigure = (ref, caption) => `<figure data-ref="${ref}">${caption}</figure>`;
  const html = renderBlocks(parseBlocks('![[first-sea|Закат]]'), { resolveFigure });
  assert.equal(html, '<figure data-ref="first-sea">Закат</figure>');
});

test('иллюстрация без резолвера не ломает вывод', () => {
  assert.equal(renderBlocks(parseBlocks('![[nope]]')), '<!-- figure: nope -->');
});

test('обычная картинка экранирует атрибуты', () => {
  const html = renderBlocks(parseBlocks('![Под "дождём"](a.webp)'), { typography: false });
  assert.equal(
    html,
    '<figure class="md-figure" data-i="0"><img src="a.webp" alt="Под &quot;дождём&quot;" loading="lazy" decoding="async"><figcaption>Под &quot;дождём&quot;</figcaption></figure>',
  );
});

test('заголовок первого уровня можно пропустить', () => {
  const html = renderBlocks(parseBlocks('# Глава 1\nТекст'), { skipH1: true, typography: false });
  assert.equal(html, '<p data-i="0">Текст</p>');
});

test('список в режиме статьи', () => {
  const html = renderBlocks(parseBlocks('- раз\n- *два*', { mode: 'article' }), { typography: false });
  assert.equal(html, '<ul class="md-list" data-i="0"><li>раз</li><li><em>два</em></li></ul>');
});

/* ---------- Спойлеры на статических страницах (s/**) ---------- */

test('статика: любой спойлер — только плашка без текста (поисковики не покажут его в сниппете)', () => {
  const html = renderInline('А ||sp:69|тайна|| и ||шутка||', { spoilers: 'static', spoilerLabel: () => 'Скрыто до Главы 69' });
  assert.doesNotMatch(html, /тайна|шутка/);
  assert.match(html, /<span class="sp-locked">Скрыто до Главы 69<\/span>/);
  assert.match(html, /<span class="sp-locked">Спойлер<\/span>/);
});

test('статика: подпись плашки получает ссылку на главу и экранируется; без подписи — «Скрыто»', () => {
  assert.match(renderInline('||sp:2/15|x||', { spoilers: 'static', spoilerLabel: (ref) => `<до ${ref}>` }), /<span class="sp-locked">&lt;до 2\/15&gt;<\/span>/);
  assert.equal(renderInline('||sp:future|Бальмунг||', { spoilers: 'static' }), '<span class="sp-locked">Скрыто</span>');
});

test('статика: renderBlocks передаёт режим спойлеров во все блоки', () => {
  const html = renderBlocks(parseBlocks('Меч ||sp:future|Бальмунг||.\n> Цитата ||sp:5|секира||.'), { spoilers: 'static', spoilerLabel: () => 'Скрыто' });
  assert.doesNotMatch(html, /Бальмунг|секира/);
  assert.equal(html.match(/sp-locked/g).length, 2);
});
