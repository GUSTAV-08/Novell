/**
 * Режимы сайта: «Стандарт» (атмосфера, полные иллюстрации) и «Лайт» (быстро и экономно).
 * Начальный режим выставляет крошечный скрипт в <head> до загрузки стилей — без мигания.
 */
import { store } from '../core/store.js';

let ambient = null;
let scene = 'off';

const SCENES = {
  home: 'home',
  chapter: 'off',
  map: 'off',
  'map-layer': 'off',
};

export const sceneFor = (routeName) => SCENES[routeName] ?? 'quiet';

export const getMode = () => (document.documentElement.dataset.mode === 'lite' ? 'lite' : 'standard');

async function apply(mode) {
  document.documentElement.dataset.mode = mode;
  if (mode === 'standard') {
    ambient ??= await import('./ambient.js');
    await ambient.enable(scene);
  } else {
    ambient?.disable();
  }
}

export function startMode() {
  return apply(getMode());
}

export function setMode(mode) {
  store().set('mode', mode);
  store().flush();
  return apply(mode);
}

export function setScene(name) {
  scene = name;
  ambient?.setScene(name);
}
