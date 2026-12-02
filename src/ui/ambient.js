/**
 * Атмосфера режима «Стандарт»: горы, туман, снег и редкий пролёт дракона.
 * Модуль загружается только в «Стандарте» — в «Лайте» его код даже не скачивается.
 *
 * Сцены: 'home' — всё (снег только здесь); 'quiet' — приглушённый фон и редкий дракон;
 * 'off' — ничего (читалка и карта: там важна тишина и скорость).
 */
import { loadStyle } from '../core/dom.js';
import { imageAttrs, loadImageManifest } from '../core/images.js';

const DRAGON_BODY = 'M10 41 L19 35.5 L27 33.5 L46 22.5 L37.5 33 L50 29 L41 36.5 C51 40 59 49 68 57 C86 61.5 106 62 124 63.5 C148 66.5 172 77 198 79 C222 81 246 76 268 69.5 L294 62 L272 75.5 C250 84 224 90 198 89 C172 88 150 81 130 75 L121 86.5 L136 91.5 L143 95.5 L129 90.5 L114 81.5 C100 79 88 76.5 78 72.5 L73.5 82 L85 85.5 L88.5 89 L77 86.5 L68.5 72 C61 66 54 57 47 49.5 C41 45.5 33 45 25 46.5 L17 45 Z';
const DRAGON_WING = 'M80 59 L102 14 Q128 0 164 -2 Q150 16 180 22 Q156 36 176 52 Q148 54 126 66 L100 64.5 Z';
const DRAGON_SVG = `<svg class="dragon" viewBox="0 -24 300 134" aria-hidden="true" focusable="false">
  <g class="dragon-far" transform="translate(25 2.5) scale(.84)"><path class="dragon-wing" d="${DRAGON_WING}"/></g>
  <path d="${DRAGON_BODY}"/>
  <path class="dragon-wing" d="${DRAGON_WING}"/>
</svg>`;

// Анимации выключены системой или в настройках сайта (data-motion выставляют index.html и mode.js)
const motionReduced = () => document.documentElement.dataset.motion === 'reduced';

let root = null;
let scene = 'off';
let snow = null;
let dragonTimer = null;
let flight = null;

/* ---------------- Снег ---------------- */

function createSnow(canvas) {
  const ctx = canvas.getContext('2d', { alpha: true });
  const sprites = [1.2, 2, 3].map((radius) => {
    const size = Math.ceil(radius * 4);
    const sprite = document.createElement('canvas');
    sprite.width = size;
    sprite.height = size;
    const g = sprite.getContext('2d');
    const gradient = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(236,242,250,0.95)');
    gradient.addColorStop(0.45, 'rgba(236,242,250,0.55)');
    gradient.addColorStop(1, 'rgba(236,242,250,0)');
    g.fillStyle = gradient;
    g.fillRect(0, 0, size, size);
    return sprite;
  });
  let flakes = [];
  let width = 0;
  let height = 0;
  let raf = 0;
  let last = 0;

  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const count = Math.min(140, Math.round((width * height) / 11000));
    flakes = Array.from({ length: count }, () => spawn(true));
  }

  function spawn(anywhere) {
    const depth = Math.random();
    return {
      x: Math.random() * width,
      y: anywhere ? Math.random() * height : -10,
      sprite: sprites[depth < 0.55 ? 0 : depth < 0.88 ? 1 : 2],
      speed: 12 + depth * 38,
      drift: 6 + Math.random() * 14,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.35 + depth * 0.6,
    };
  }

  function frame(time) {
    const dt = Math.min(0.05, (time - (last || time)) / 1000);
    last = time;
    ctx.clearRect(0, 0, width, height);
    for (const flake of flakes) {
      flake.y += flake.speed * dt;
      flake.phase += dt * 0.8;
      const x = flake.x + Math.sin(flake.phase) * flake.drift;
      if (flake.y > height + 10) Object.assign(flake, spawn(false));
      ctx.globalAlpha = flake.alpha;
      ctx.drawImage(flake.sprite, x, flake.y);
    }
    raf = requestAnimationFrame(frame);
  }

  const onResize = () => resize();
  return {
    start() {
      if (raf) return;
      resize();
      window.addEventListener('resize', onResize);
      last = 0;
      raf = requestAnimationFrame(frame);
    },
    stop() {
      cancelAnimationFrame(raf);
      raf = 0;
      window.removeEventListener('resize', onResize);
      ctx.clearRect(0, 0, width, height);
    },
  };
}

/* ---------------- Дракон ---------------- */

const random = (min, max) => min + Math.random() * (max - min);

// Главная: первый пролёт через 3–5 с, дальше раз в 15–25 с. Остальные страницы — реже.
const TIMING = {
  home: { first: [3000, 5000], every: [15000, 25000] },
  quiet: { first: [8000, 15000], every: [45000, 80000] },
};

function planNext(delay) {
  clearTimeout(dragonTimer);
  dragonTimer = setTimeout(() => {
    dragonTimer = null;
    flyDragon();
  }, delay);
}

function flyDragon() {
  if (!root || scene === 'off' || motionReduced()) return;
  // Во скрытой вкладке не летаем: при возвращении onVisibility запланирует новый пролёт.
  if (document.hidden) return;
  const dragon = root.querySelector('.dragon');
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const size = Math.max(140, Math.min(300, vw * 0.2)) * (scene === 'quiet' ? 0.85 : 1);
  const leftToRight = Math.random() < 0.35;
  const startX = leftToRight ? -size * 1.4 : vw + size * 0.4;
  const endX = leftToRight ? vw + size * 0.4 : -size * 1.4;
  const startY = vh * random(0.06, 0.22);
  const endY = startY + vh * random(-0.06, 0.06);
  const flip = leftToRight ? -1 : 1;
  const duration = random(10000, 14000) * Math.max(0.75, Math.min(1.2, vw / 1280));
  const peak = 0.88;

  dragon.style.width = `${size}px`;
  flight?.cancel();
  flight = dragon.animate(
    [
      { transform: `translate(${startX}px, ${startY}px) scale(${flip * 0.92}, 0.92)`, opacity: 0 },
      { opacity: peak, offset: 0.1 },
      { transform: `translate(${(startX + endX) / 2}px, ${(startY + endY) / 2 - vh * 0.03}px) scale(${flip}, 1)`, opacity: peak, offset: 0.5 },
      { opacity: peak, offset: 0.88 },
      { transform: `translate(${endX}px, ${endY}px) scale(${flip * 0.96}, 0.96)`, opacity: 0 },
    ],
    { duration, easing: 'linear', fill: 'forwards' },
  );

  const timing = TIMING[scene] ?? TIMING.quiet;
  const gap = random(...timing.every);
  // Отсчёт от начала пролёта, но не раньше, чем закончится текущий.
  planNext(scene === 'home' ? Math.max(duration + 2500, gap) : duration + gap);
}

function scheduleDragon() {
  clearTimeout(dragonTimer);
  dragonTimer = null;
  if (!root || scene === 'off' || motionReduced()) return;
  planNext(random(...(TIMING[scene] ?? TIMING.quiet).first));
}

/* ---------------- Сцены ---------------- */

function applyScene() {
  if (!root) return;
  root.dataset.scene = scene;
  const animate = !motionReduced() && !document.hidden;
  if (scene === 'home' && animate) snow.start();
  else snow.stop();
  if (scene === 'off') {
    clearTimeout(dragonTimer);
    flight?.cancel();
  } else if (!dragonTimer) {
    scheduleDragon();
  }
}

/** Анимации включили или выключили: дракон улетает сразу, без ожидания следующего пролёта. */
function onMotion() {
  if (motionReduced()) {
    clearTimeout(dragonTimer);
    dragonTimer = null;
    flight?.cancel();
  }
  applyScene();
}

function onVisibility() {
  if (document.hidden) {
    snow?.stop();
    flight?.pause();
  } else {
    if (flight?.playState === 'paused') flight.play();
    applyScene();
  }
}

export async function enable(initialScene = scene) {
  scene = initialScene;
  if (root) {
    applyScene();
    return;
  }
  await loadStyle('src/styles/ambient.css');
  const manifest = await loadImageManifest().catch(() => ({}));
  const backdrop = imageAttrs(manifest, 'ui/mountains');
  root = document.createElement('div');
  root.className = 'ambient';
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = `
    ${backdrop ? `<img class="ambient-mountains" src="${backdrop.src}" srcset="${backdrop.srcset}" sizes="100vw" alt="" decoding="async" style="background-color:${backdrop.color}">` : ''}
    <div class="ambient-shade"></div>
    ${DRAGON_SVG}
    <div class="ambient-fog ambient-fog-back"></div>
    <canvas class="ambient-snow"></canvas>
    <div class="ambient-fog ambient-fog-front"></div>`;
  document.body.prepend(root);
  snow = createSnow(root.querySelector('.ambient-snow'));
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('freydr:motion', onMotion);
  requestAnimationFrame(() => root?.classList.add('is-ready'));
  applyScene();
}

export function disable() {
  if (!root) return;
  snow.stop();
  clearTimeout(dragonTimer);
  dragonTimer = null;
  flight?.cancel();
  flight = null;
  document.removeEventListener('visibilitychange', onVisibility);
  window.removeEventListener('freydr:motion', onMotion);
  root.remove();
  root = null;
}

export function setScene(name) {
  const changed = name !== scene;
  scene = name;
  if (changed && dragonTimer) {
    clearTimeout(dragonTimer);
    dragonTimer = null;
  }
  applyScene();
}
