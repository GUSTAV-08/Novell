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
  window.dispatchEvent(new CustomEvent('freydr:mode', { detail: mode }));
  if (mode === 'standard') {
    ambient ??= await import('./ambient.js');
    await ambient.enable(scene);
  } else {
    ambient?.disable();
  }
}

export function startMode() {
  applyMotion();
  return apply(getMode());
}

export function setMode(mode) {
  store().set('mode', mode);
  store().flush();
  return apply(mode);
}

/* ---------------- Анимации ---------------- */

const systemReduced = matchMedia('(prefers-reduced-motion: reduce)');

export const getMotion = () => store().get('motion') ?? 'auto';
export const systemReducesMotion = () => systemReduced.matches;
export const motionReduced = () => document.documentElement.dataset.motion === 'reduced';

function applyMotion() {
  const motion = getMotion();
  const reduced = motion === 'off' || (motion !== 'on' && systemReduced.matches);
  const next = reduced ? 'reduced' : 'full';
  if (document.documentElement.dataset.motion === next) return;
  document.documentElement.dataset.motion = next;
  window.dispatchEvent(new Event('freydr:motion'));
}
systemReduced.addEventListener?.('change', applyMotion);

export function setMotion(motion) {
  store().set('motion', motion);
  store().flush();
  applyMotion();
}

export function setScene(name) {
  scene = name;
  ambient?.setScene(name);
}
