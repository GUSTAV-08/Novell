import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVerification, parseTelegramChannel, telegramUrl } from '../src/lib/social.js';

test('код подтверждения поисковика: код, целый тег, пусто, мусор', () => {
  const table = [
    ['<meta name="google-site-verification" content="AbC_123-xyz" />', 'AbC_123-xyz'],
    ["<meta name='yandex-verification' content='0123456789abcdef'>", '0123456789abcdef'],
    ['  yCxbZ6Lq-Wv_9aRtUu1qWeRtYuIoPaSdFgHjKl0zXcV  ', 'yCxbZ6Lq-Wv_9aRtUu1qWeRtYuIoPaSdFgHjKl0zXcV'],
    ['', ''],
    ['   ', ''],
    [undefined, ''],
    ['abc', null],
    ['<meta name="google-site-verification" content="">', null],
    ['код с пробелами внутри', null],
    ['"><script>alert(1)</script>', null],
    ['x'.repeat(101), null],
  ];
  for (const [input, expected] of table) assert.equal(parseVerification(input), expected, String(input));
});

test('канал Telegram: @имя, t.me/имя, полная ссылка; закрытые приглашения и мусор — нет', () => {
  const table = [
    ['@freydr_chronicles', 'freydr_chronicles'],
    ['t.me/freydr_chronicles', 'freydr_chronicles'],
    ['https://t.me/freydr_chronicles', 'freydr_chronicles'],
    ['https://t.me/freydr_chronicles/', 'freydr_chronicles'],
    ['https://t.me/s/freydr_chronicles', 'freydr_chronicles'],
    ['http://telegram.me/Freydr_2026?start=1', 'Freydr_2026'],
    ['freydr_chronicles', 'freydr_chronicles'],
    ['', ''],
    [null, ''],
    ['https://t.me/+AbCdEf123', null],
    ['https://t.me/joinchat/AbCdEf123', null],
    ['@abc', null],
    ['@1freydr', null],
    ['https://example.com/freydr', null],
    ['@' + 'a'.repeat(33), null],
  ];
  for (const [input, expected] of table) assert.equal(parseTelegramChannel(input), expected, String(input));
  assert.equal(telegramUrl('freydr_chronicles'), 'https://t.me/freydr_chronicles');
});
