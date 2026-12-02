/**
 * Транслитерация русских названий в латинские идентификаторы для адресов:
 * «Шерстистый носорог» → "sherstistyy-nosorog".
 */
const MAP = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i',
  й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't',
  у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '',
  э: 'e', ю: 'yu', я: 'ya',
};

/** @param {string} text */
export function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/['’`ʼ]/g, '')
    .replace(/[а-яё]/g, (ch) => MAP[ch] ?? '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
