// Two thumbs (or keys) act as two hands. Each hand holds one line and pulls it by b = 0..1.
import { clamp, max, min } from './util.js';

export const hands = [-1, 1].map(s => ({ s, line: 'brake', id: null, b: 0, dx: 0, sx: 0, sy: 0, b0: 0, x: 0, y: 0 }));
export const ears = { on: false };
let width = 1, height = 1, travel = 200;
export function measure() { width = innerWidth; height = innerHeight; travel = min(height * 0.36, 260); }

export function take(i, line) {
  const h = hands[i];
  if (h.line === line) return;
  h.line = line; h.b = h.b0 = 0; h.sy = h.lastY ?? h.sy;
}
// Big ears: both hands take the outer A line and keep it down until switched off.
export function setEars(on) {
  if (on === ears.on) return;
  ears.on = on;
  for (const i of [0, 1]) take(i, on ? 'ear' : 'brake');
}
export function letGo() { for (const h of hands) { h.id = null; h.dx = 0; } for (const k in keys) keys[k] = 0; }

const keys = {};
export function listen({ onTouch, onKey }) {
  addEventListener('pointerdown', e => {
    if (e.target.closest('button,#panel')) return;
    onTouch();
    const h = hands[e.clientX < width / 2 ? 0 : 1];
    if (h.id !== null) return;
    h.id = e.pointerId; h.sx = e.clientX; h.sy = h.lastY = e.clientY; h.b0 = h.b; h.dx = 0;
  });
  addEventListener('pointermove', e => {
    for (const h of hands) if (h.id === e.pointerId) {
      h.lastY = e.clientY; h.b = clamp(h.b0 + (e.clientY - h.sy) / travel, 0, 1);
      if (h.b === 0 || h.b === 1) { h.b0 = h.b; h.sy = e.clientY; }
      h.dx = clamp((e.clientX - h.sx) / 80, -1, 1);
    }
  });
  const up = e => { for (const h of hands) if (h.id === e.pointerId) { h.id = null; h.dx = 0; } };
  addEventListener('pointerup', up); addEventListener('pointercancel', up);
  addEventListener('blur', letGo); addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code.startsWith('Arrow')) e.preventDefault();
    keys[e.code] = 1; if (!e.repeat) onKey(e.code);
  });
  addEventListener('keyup', e => { keys[e.code] = 0; });
}

const PULL = [['KeyA', 'KeyS', 'ArrowDown'], ['KeyD', 'KeyS', 'ArrowDown']];
// Moves the hands for one frame and returns the weight shift -1..1.
export function updateHands(dt) {
  hands.forEach((h, i) => {
    if (PULL[i].some(k => keys[k])) h.b = min(1, h.b + dt * 1.2);
    else if (h.id === null) h.b = ears.on && h.line === 'ear' ? min(1, h.b + dt * 1.5) : max(0, h.b - dt * 2.6);
    h.x = width / 2 + h.s * min(width * 0.33, height * 0.42) + h.dx * 20;
    h.y = height * (width > height ? 0.44 : 0.46) + h.b * travel;
  });
  const arrows = (keys.ArrowRight || keys.KeyE ? 1 : 0) - (keys.ArrowLeft || keys.KeyQ ? 1 : 0);
  return clamp((hands[0].dx + hands[1].dx) / (hands[0].id !== null && hands[1].id !== null ? 1.4 : 1) + arrows, -1, 1);
}
