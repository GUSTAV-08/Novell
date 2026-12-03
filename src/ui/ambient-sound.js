/**
 * Фоновый звук для чтения (только «Стандарт», по умолчанию выключен).
 *
 * Звуки не скачиваются: их синтезирует Web Audio API прямо в браузере, поэтому трафика
 * нет вовсе, а модуль загружается только после первого нажатия «Звук».
 *   «Северный ветер» — шум, пропущенный через «дышащий» полосовой фильтр, и порывы;
 *   «Костёр»         — низкий гул пламени и случайные потрескивания;
 *   «Буря»           — ветер, шелест мокрого снега и далёкие раскаты.
 */
import { store } from '../core/store.js';

export const SOUNDS = [
  { id: 'wind', label: 'Северный ветер' },
  { id: 'fire', label: 'Костёр в лагере' },
  { id: 'storm', label: 'Буря над перевалом' },
];

let ctx = null;
let master = null;
let current = null; // { id, stop() }
const listeners = new Set();

function notify() {
  const now = state();
  for (const button of document.querySelectorAll('[data-sound-toggle]')) {
    button.setAttribute('aria-pressed', String(now.playing));
    button.title = now.playing ? 'Выключить фоновый звук' : 'Фоновый звук';
  }
  listeners.forEach((fn) => fn(now));
}

export function state() {
  return { playing: Boolean(current), sound: current?.id ?? store().get('ambient.sound'), volume: store().get('ambient.volume') };
}

export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function noiseBuffer(seconds, kind) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    let last = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      if (kind === 'brown') {
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.5;
      } else {
        data[i] = white;
      }
    }
  }
  return buffer;
}

function loopNoise(kind, seconds = 4) {
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer(seconds, kind);
  source.loop = true;
  return source;
}

/** Медленно «гуляющее» значение параметра (порывы, дыхание пламени). */
function wander(param, { base, depth, rate }) {
  const lfo = ctx.createOscillator();
  const gain = ctx.createGain();
  lfo.frequency.value = rate;
  gain.gain.value = depth;
  param.value = base;
  lfo.connect(gain).connect(param);
  lfo.start();
  return lfo;
}

function wind(out, { strength = 1 } = {}) {
  const nodes = [];
  for (const [freq, q, pan] of [[420, 0.8, -0.4], [900, 1.2, 0.35]]) {
    const source = loopNoise('white', 5);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    const gain = ctx.createGain();
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    nodes.push(wander(filter.frequency, { base: freq, depth: freq * 0.45, rate: 0.05 + Math.random() * 0.05 }));
    nodes.push(wander(gain.gain, { base: 0.22 * strength, depth: 0.14 * strength, rate: 0.07 + Math.random() * 0.06 }));
    source.connect(filter).connect(gain).connect(panner).connect(out);
    source.start();
    nodes.push(source);
  }
  return nodes;
}

function fire(out) {
  const nodes = [];
  const rumble = loopNoise('brown', 6);
  const low = ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.value = 520;
  const body = ctx.createGain();
  nodes.push(wander(body.gain, { base: 0.5, depth: 0.12, rate: 0.3 }));
  rumble.connect(low).connect(body).connect(out);
  rumble.start();
  nodes.push(rumble);
  // Потрескивания: короткие щелчки шума в случайные моменты
  const crackle = noiseBuffer(0.06, 'white');
  let timer = 0;
  const pop = () => {
    const source = ctx.createBufferSource();
    source.buffer = crackle;
    const high = ctx.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 1400 + Math.random() * 2600;
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    const peak = 0.12 + Math.random() * 0.35;
    gain.gain.setValueAtTime(peak, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.02 + Math.random() * 0.05);
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.random() * 1.2 - 0.6;
    source.connect(high).connect(gain).connect(panner).connect(out);
    source.start(now);
    timer = setTimeout(pop, 40 + Math.random() * (Math.random() < 0.2 ? 900 : 260));
  };
  pop();
  return [...nodes, { stop: () => clearTimeout(timer) }];
}

function storm(out) {
  const nodes = wind(out, { strength: 1.35 });
  const hiss = loopNoise('white', 3);
  const band = ctx.createBiquadFilter();
  band.type = 'highpass';
  band.frequency.value = 3200;
  const gain = ctx.createGain();
  nodes.push(wander(gain.gain, { base: 0.06, depth: 0.03, rate: 0.11 }));
  hiss.connect(band).connect(gain).connect(out);
  hiss.start();
  nodes.push(hiss);
  // Далёкие раскаты раз в 15–40 секунд
  const rumble = noiseBuffer(3, 'brown');
  let timer = 0;
  const thunder = () => {
    const source = ctx.createBufferSource();
    source.buffer = rumble;
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 160;
    const g = ctx.createGain();
    const now = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.9, now + 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 2.9);
    source.connect(low).connect(g).connect(out);
    source.start(now);
    timer = setTimeout(thunder, 15000 + Math.random() * 25000);
  };
  timer = setTimeout(thunder, 6000);
  return [...nodes, { stop: () => clearTimeout(timer) }];
}

const BUILDERS = { wind, fire, storm };

function stopNodes(nodes) {
  for (const node of nodes) {
    try {
      node.stop?.();
    } catch {
      // уже остановлен
    }
  }
}

/** Включить звук (нужен жест пользователя — нажатие кнопки). */
export async function play(id = store().get('ambient.sound')) {
  const sound = BUILDERS[id] ? id : 'wind';
  ctx ??= new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') await ctx.resume();
  master ??= ctx.createGain();
  master.connect(ctx.destination);
  if (current) {
    const previous = current;
    previous.fade.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
    setTimeout(() => stopNodes(previous.nodes), 1200);
  }
  const fade = ctx.createGain();
  fade.gain.value = 0;
  fade.connect(master);
  master.gain.value = store().get('ambient.volume');
  const nodes = BUILDERS[sound](fade);
  fade.gain.setTargetAtTime(1, ctx.currentTime, 0.6); // плавное появление
  current = { id: sound, nodes, fade };
  store().set('ambient.sound', sound);
  notify();
}

export function stop() {
  if (!current) return;
  const { nodes, fade } = current;
  fade.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
  setTimeout(() => stopNodes(nodes), 1500);
  current = null;
  notify();
}

export function setVolume(value) {
  const volume = Math.min(1, Math.max(0, Number(value)));
  store().set('ambient.volume', volume);
  if (master) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.1);
  notify();
}

export const toggle = () => (current ? stop() : play());

// «Лайт» — без фонового звука
window.addEventListener('freydr:mode', (event) => {
  if (event.detail === 'lite') stop();
});
