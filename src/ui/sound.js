/**
 * Ленивый доступ к фоновому звуку: модуль ambient-sound.js загружается только по первому
 * нажатию «Звук» (в шапке или в панели «Аа» читалки) — один на весь сайт.
 */
let module = null;
let pending = null;

/** Уже загруженный модуль звука или null (ничего не загружает). */
export const loadedSound = () => module;

export async function loadSound() {
  pending ??= import('./ambient-sound.js');
  module = await pending;
  return module;
}
