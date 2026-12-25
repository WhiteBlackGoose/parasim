export const { sin, cos, abs, min, max, exp, sqrt, PI, hypot, atan2, floor } = Math;
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
// Smoothstep from a to b (a may be larger than b).
export const smooth = (a, b, v) => ((v = clamp((v - a) / (b - a), 0, 1)), v * v * (3 - 2 * v));
export const el = id => document.getElementById(id);

export const store = {
  num(key) { try { return +localStorage.getItem('gs_' + key) || 0; } catch { return 0; } },
  set(key, v) { try { localStorage.setItem('gs_' + key, v); } catch {} },
};

export const de = (v, digits = 1) => v.toFixed(digits).replace('.', ',');
export const clock = s => floor(s / 60) + ':' + String(floor(s % 60)).padStart(2, '0');

// Seeded generator, so the landscape is the same on every start.
export function random(seed) {
  return () => ((seed = (seed * 16807) % 2147483647), seed / 2147483647);
}

export function hash(i, j) {
  let e = Math.imul(i, 374761393) + Math.imul(j, 668265263);
  e = Math.imul(e ^ (e >>> 13), 1274126177);
  return ((e ^ (e >>> 16)) >>> 0) / 4294967296;
}

export function noise(x, y) {
  const i = floor(x), j = floor(y), u = x - i, v = y - j;
  const a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return lerp(lerp(hash(i, j), hash(i + 1, j), a), lerp(hash(i, j + 1), hash(i + 1, j + 1), a), b);
}

export function fbm(x, y, octaves = 4) {
  let sum = 0, amp = 0.5;
  for (let i = 0; i < octaves; i++) { sum += amp * noise(x, y); x = x * 2.03 + 17; y = y * 2.03 + 31; amp *= 0.5; }
  return sum;
}
