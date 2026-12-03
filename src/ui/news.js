/**
 * Отметка «Новая» у глав (оглавление, главная): свежие по дате и появившиеся после прошлого визита.
 */
import { store } from '../core/store.js';
import { trackNewChapters, isNewChapter } from '../lib/news.js';
import { chapterKey } from '../lib/reader.js';

/** Ключи «1/12» новых для читателя глав; заодно запоминает, какие главы он уже видел. */
export function newChapterKeys(book, now = Date.now()) {
  const keys = book.volumes.flatMap((v) => v.chapters.filter((c) => !c.draft).map((c) => chapterKey(v.number, c.id)));
  const { state, unseen } = trackNewChapters(store().get('news'), keys, now);
  store().set('news', state);
  const progress = store().get('progress');
  const result = new Set();
  for (const volume of book.volumes) {
    for (const chapter of volume.chapters) {
      const key = chapterKey(volume.number, chapter.id);
      if (isNewChapter({ key, publishedAt: chapter.publishedAt, opened: Boolean(progress.chapters?.[key]), unseen, now })) result.add(key);
    }
  }
  return result;
}

export const NEW_BADGE = '<span class="badge-new">Новая</span>';
