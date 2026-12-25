// The shape of the valley and the air above it. No rendering in here.
// Units are metres; +x is east, -z is the flight direction from the launch towards the mountain,
// +z leads down into the valley. y = 0 is SEA metres above sea level.
import { sin, exp, abs, max, min, hypot, floor, clamp, smooth, fbm, noise } from './util.js';

export const SEA = 620;
export const CLOUD_BASE = 2050;
export const wind = { x: 0.4, y: 0, z: -2.6 };
export const target = { x: 150, y: 0, z: 1950 };

function rawHeight(x, z) {
  const ridge = sin(x / 520) * 170 + sin(x / 1300 + 1) * 230;
  const n = fbm(x / 900 + 5, z / 900 + 9, 5) - 0.47;
  const s = z - ridge * smooth(1500, 300, z);
  let h = 1080 * smooth(1450, -250, s) + 520 * smooth(-150, -1300, s) - 700 * smooth(-1500, -3400, s)
    + 1350 * smooth(2750, 4600, z + sin(x / 700) * 180);
  h += n * clamp(h / 300, 0, 1) * 620;
  h += (noise(x / 130, z / 130) - 0.5) * 30 * clamp(h / 200, 0, 1);
  return h + (fbm(x / 500, z / 500, 2) - 0.4) * 10 * clamp(hypot(x - target.x, z - target.z) / 400 - 0.6, 0, 1);
}

// Height field: (NX + 1) * (NZ + 1) samples, CELL metres apart, starting at X0 / Z0.
export const NX = 240, NZ = 220, CELL = 42, X0 = (-NX * CELL) / 2, Z0 = -3600;
export const field = new Float32Array((NX + 1) * (NZ + 1));
for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) field[j * (NX + 1) + i] = rawHeight(X0 + i * CELL, Z0 + j * CELL);

// Height of the terrain mesh, exact on its triangles.
export function height(x, z) {
  const u = clamp((x - X0) / CELL, 0, NX - 0.001), v = clamp((z - Z0) / CELL, 0, NZ - 0.001);
  const i = floor(u), j = floor(v), a = u - i, b = v - j, k = j * (NX + 1) + i;
  const p = field[k], q = field[k + 1], r = field[k + NX + 1], s = field[k + NX + 2];
  return a + b < 1 ? p + (q - p) * a + (r - p) * b : s + (r - s) * (1 - a) + (q - s) * (1 - b);
}
export const slope = (x, z) => [(height(x + 25, z) - height(x - 25, z)) / 50, (height(x, z + 25) - height(x, z - 25)) / 50];

target.y = height(target.x, target.z);

// Where forest grows; h is the height and s the steepness (rise over run) at the place.
export function isForest(x, z, h, s) {
  return h > 25 && h < 1250 && s < 1.1
    && fbm(x / 420 + 40, z / 420, 3) + (h > 1000 ? -0.18 : 0) + (h < 120 ? -0.1 : 0) > 0.4
    && !(abs(x) < 170 && z > -420 && z < 200);
}
// Centre lines (z as a function of x) of the river (half width 26 m) and the road (half width 6 m).
export const riverZ = x => 2330 + sin(x / 600) * 130 + sin(x / 230) * 35;
export const roadZ = x => 1690 + sin(x / 800 + 2) * 90;

export const thermals = [
  [-120, 330, 115, 3.4], [620, 520, 105, 2.8], [-900, 420, 130, 4], [1500, 250, 120, 3.6], [-1900, 600, 125, 3.2],
  [300, -420, 140, 4.4], [-520, 1560, 95, 2.2], [850, 1640, 100, 2.3], [2500, 500, 130, 3.8], [-300, 3350, 120, 3.2],
].map(([x, z, r, w]) => ({ x, z, r, w, h: height(x, z) }));

// Thermals lean with the wind: horizontal offset of the core at height y.
export function drift(thermal, y) {
  const t = (max(0, y - thermal.h) / 3) * 0.16;
  return [wind.x * t, wind.z * t];
}

// Air at a point: w vertical speed, tb turbulence 0..1, agl height above ground.
export function air(x, y, z) {
  const ground = height(x, z), agl = max(0, y - ground), [gx, gz] = slope(x, z);
  let w = clamp(wind.x * gx + wind.z * gz, -2.5, 2.7) * exp(-agl / 170);
  let tb = 0.12 + 0.1 * exp(-agl / 80);
  for (const t of thermals) {
    const [dx, dz] = drift(t, y), d = hypot(x - t.x - dx, z - t.z - dz) / t.r;
    if (d > 3) continue;
    const k = smooth(0, 70, agl) * (1 - smooth(CLOUD_BASE - 180, CLOUD_BASE + 30, y)) * (y > t.h - 60 ? 1 : 0);
    w += k * t.w * (exp(-d * d) - 0.24 * exp(-(((d - 1.8) / 0.5) ** 2)));
    tb += k * 0.5 * exp(-(((d - 1) / 0.4) ** 2));
  }
  return { w, tb: min(1, tb), agl, ground };
}
