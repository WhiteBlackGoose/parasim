// Flight model: a point mass with lift, drag and a bank angle that follows the controls,
// plus the canopy states a pilot can cause (stall, spin, collapses, big ears, B-stall).
import { Vector3 } from 'three';
import { sin, cos, abs, min, max, exp, PI, hypot, atan2, clamp, lerp, smooth } from './util.js';
import { height, slope, air, wind, target, CLOUD_BASE } from './world.js';

const G = 9.81, MASS = 95, RHO = 1.1, AREA = 25;
const K = (0.5 * RHO * AREA) / MASS;

// Everything a hand can pull. 'ear' is the outermost A line, a/b/c are the whole risers.
export const LINES = ['brake', 'ear', 'a', 'b', 'c'];

export const S = {};
export const events = { buzz() {}, touchdown() {} };
export const gust = { roll: 0, wait: 0, next: 0, swing: 0 };

export function reset(mode) {
  Object.assign(S, {
    mode, state: 'fly', p: new Vector3(), v: 10.5, g: -0.11, psi: PI, phi: 0, om: 0, bL: 0, bR: 0, ws: 0, bar: 0, barT: 0,
    // Smoothed pull 0..1 per line, [left, right].
    pull: { ear: [0, 0], a: [0, 0], b: [0, 0], c: [0, 0] },
    front: 0, bst: 0,
    stall: 0, spin: 0, slow: 0, col: null, turn: 0, vario: 0, vs: 0, time: 0, top: 0, dist: 0, warn: '', warnT: 0,
    pitch: 0, gs: new Vector3(), load: 1, end: null, endT: 0, shake: 0, canopy: 0,
  });
  if (mode === 'land') { S.p.set(target.x, target.y + 62, target.z - 430); S.psi = PI; }
  else { S.p.set(0, 0, -60); S.p.y = height(0, -60) + 16; }
  S.start = S.p.clone(); S.top = S.p.y;
}

export function warn(text, seconds = 2.2) { S.warn = text; S.warnT = seconds; }

const sideName = s => (s < 0 ? 'links' : 'rechts');
const hint = text => { if (S.warnT <= 0) warn(text, 0.5); };

// One step of dt seconds. hands = [{line, b}, {line, b}] (left, right), shift = weight shift -1..1.
export function step(dt, hands, shift) {
  const oldL = S.bL, oldR = S.bR, quick = 1 - exp(-dt * 9);
  const want = (i, line) => (hands[i].line === line ? hands[i].b : 0);
  S.bL += (want(0, 'brake') - S.bL) * quick;
  S.bR += (want(1, 'brake') - S.bR) * quick;
  for (const line in S.pull) for (let i = 0; i < 2; i++) {
    const p = S.pull[line], w = want(i, line);
    // Ears come in quickly but take a moment to refill; pumping the brake speeds that up.
    const pump = abs((i ? S.bR - oldR : S.bL - oldL)) * 3;
    p[i] += (w - p[i]) * (line === 'ear' && w < p[i] ? min(1, 1 - exp(-dt * 1.5) + pump) : quick);
    if (p[i] < 1e-5) p[i] = 0;
  }
  S.ws += (shift - S.ws) * (1 - exp(-dt * 5));
  S.bar += (S.barT - S.bar) * (1 - exp(-dt * 2.5));

  const brake = (S.bL + S.bR) / 2, diff = S.bR - S.bL, most = max(S.bL, S.bR);
  const { ear, a: A, b: B, c: C } = S.pull;
  const ears = (ear[0] + ear[1]) / 2, rear = (C[0] + C[1]) / 2;
  const here = air(S.p.x, S.p.y, S.p.z);

  if ((gust.wait -= dt) <= 0) {
    gust.wait = 0.25 + Math.random() * 0.6; gust.next = Math.random() * 2 - 1; gust.swing = Math.random() * 2 - 1;
  }
  gust.roll += (gust.next * here.tb - gust.roll) * (1 - exp(-dt * 3));

  // The C risers bend the profile like the brakes do, with less effect.
  const trim = 10.5 - 4.2 * (brake + 0.45 * rear) + 3.9 * S.bar;
  let lift = 67.8 / (trim * trim);
  let drag = 0.068 + 0.045 * brake + 0.28 * brake ** 2.2 - 0.022 * S.bar + 0.02 * abs(diff) + 0.05 * rear * rear;
  lift *= 1 - 0.2 * ears; drag += 0.05 * ears;

  if (!S.stall && !S.spin) {
    if ((brake > 0.9 && S.v < 7.2) || (rear > 0.94 && S.v < 9)) {
      S.slow += dt;
      if (S.slow > 0.5 && S.warnT <= 0) warn(rear > 0.94 ? 'Zu langsam! C-Gurte lösen' : 'Zu langsam! Bremsen lösen', 0.6);
      if (S.slow > 2.4) { S.stall = 1; warn('Strömungsabriss! Beide Hände hoch', 3); }
    } else if (most > 0.93 && abs(diff) > 0.45 && S.v < 8.3) {
      S.slow += dt;
      if (S.slow > 1.8) { S.spin = Math.sign(diff); warn('Trudeln! Bremsen lösen', 3); }
    } else S.slow = max(0, S.slow - dt * 2);
  }
  if (S.stall) {
    lift = 0.16; drag = 0.85;
    if (brake < 0.4 && rear < 0.4) { S.stall = 0; S.slow = 0; S.g = min(S.g, -0.9); warn('Schirm fliegt wieder an', 1.5); }
  }
  if (S.spin) {
    lift = 0.34; drag = 0.5;
    if (most < 0.4) { S.spin = 0; S.slow = 0; S.g = min(S.g, -0.6); }
  }

  // Turbulence can fold one side; ears raise the wing loading and make that less likely.
  if (!S.col && S.mode !== 'land' && here.agl > 40
    && Math.random() < dt * max(0, here.tb - 0.3) * (S.bar > 0.5 ? 0.14 : 0.022) * (most < 0.12 ? 1.6 : 0.35) * (1 - 0.7 * ears)) {
    const s = Math.random() < 0.5 ? -1 : 1;
    S.col = { s, a: 0.6 + Math.random() * 0.4 };
    warn(`Klapper ${sideName(s)}! Gegenbremsen ${sideName(-s)}, dann ${sideName(s)} pumpen`, 3.5);
    events.buzz([60, 40, 60]);
  }
  // Pulling the A risers folds the leading edge: both sides a frontal, one side a collapse there.
  const both = smooth(0.4, 0.85, min(A[0], A[1]));
  if (both > 0.3 && S.front < 0.1) { warn('Frontklapper! A-Gurte loslassen', 2.5); events.buzz([60, 40, 60]); }
  S.front += (both - S.front) * (1 - exp(-dt * (both > S.front ? 6 : 1.8)));
  if (S.front < 1e-4) S.front = 0;
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1, fold = smooth(0.4, 0.85, A[i]) * (1 - both);
    if (fold > 0.1 && (!S.col || S.col.s === s)) {
      if (!S.col) { S.col = { s, a: 0 }; warn(`Klapper ${sideName(s)}! A loslassen, gegenbremsen`, 2.5); events.buzz([60, 40, 60]); }
      S.col.a = max(S.col.a, min(fold, S.col.a + dt * 5));
    }
  }
  if (S.col) {
    const pumped = S.col.s < 0 ? abs(S.bL - oldL) : abs(S.bR - oldR);
    S.col.a -= dt * 0.17 + pumped * 0.45;
    lift *= 1 - 0.25 * S.col.a; drag += 0.05 * S.col.a;
    if (S.col.a <= 0.02) S.col = null;
  }
  lift *= 1 - 0.8 * S.front; drag += 0.3 * S.front;

  // Both B risers down: the flow separates along the B line and the wing parachutes.
  const bTarget = smooth(0.45, 0.9, min(B[0], B[1]));
  S.bst += (bTarget - S.bst) * (1 - exp(-dt * (bTarget > S.bst ? 5 : 3)));
  if (S.bst < 1e-4) S.bst = 0;
  lift = lerp(lift, 0.12, S.bst); drag = lerp(drag, 1.15, S.bst) + 0.06 * abs(B[1] - B[0]);

  if (S.bst > 0.6) hint('B-Stall: zum Ausleiten beide B zügig loslassen');
  else if (ears > 0.6) hint('Ohren angelegt: mit Gewicht steuern');

  S.turn += ((abs(diff) > 0.45 ? 1 : 0) - S.turn) * dt * (abs(diff) > 0.45 ? 0.16 : 0.8);
  let bank = diff * (0.72 + 0.62 * S.turn) + S.ws * 0.24 + gust.roll * 0.16 + (S.col ? S.col.s * S.col.a * 0.55 : 0);
  bank += (1 - S.bst) * (0.42 * (C[1] - C[0]) + 0.5 * (B[1] - B[0]) + 0.16 * (ear[1] - ear[0]) + 0.08 * ears * S.ws);
  if (S.stall) bank = gust.swing * 0.3;
  if (S.spin) bank = S.spin * 0.35;
  S.om += ((bank - S.phi) * 3.2 - S.om * 2.5) * dt;
  S.phi = clamp(S.phi + S.om * dt, -1.25, 1.25);

  const n = min((K * S.v * S.v * lift) / G, 1.5 / max(0.35, cos(S.phi)));
  S.load += (n - S.load) * dt * 5;
  const accel = -G * sin(S.g) - K * S.v * S.v * drag;
  const glide = -atan2(drag, lift);
  const damp = lerp(S.stall ? 1.5 : 0.42, 1.5, S.bst);
  const pitchRate = (G * (n * cos(S.phi) - cos(S.g))) / S.v - (S.g - glide) * damp;
  S.v = clamp(S.v + accel * dt, 3, 32);
  S.g = clamp(S.g + pitchRate * dt, -1.42, 0.9);
  S.psi += ((G * n * sin(S.phi)) / (S.v * max(0.3, cos(S.g))) + S.spin * 2.4) * dt;
  S.pitch += (clamp((S.g - glide) * 0.55 - accel * 0.05, -0.75, 0.75) - S.pitch) * (1 - exp(-dt * 3.5));

  const h = cos(S.g) * S.v, w = smooth(0, 25, here.agl + 8);
  S.gs.set(sin(S.psi) * h + wind.x * w, sin(S.g) * S.v + here.w + gust.roll * 0.5, -cos(S.psi) * h + wind.z * w);
  S.p.addScaledVector(S.gs, dt);
  S.vs = S.gs.y; S.vario += (S.vs - S.vario) * (1 - exp(-dt * 2.6));
  S.time += dt; S.top = max(S.top, S.p.y); S.dist = max(S.dist, hypot(S.p.x - S.start.x, S.p.z - S.start.z)); S.agl = here.agl;

  if (S.p.y > CLOUD_BASE - 40 && S.warnT <= 0) warn('Wolkenbasis erreicht, bitte raus aus dem Steigen', 1);
  if (S.p.y > CLOUD_BASE + 150) S.p.y = CLOUD_BASE + 150;
  const edge = 4700;
  if (abs(S.p.x) > edge || S.p.z < -3200 || S.p.z > 5200) {
    S.p.x = clamp(S.p.x, -edge, edge); S.p.z = clamp(S.p.z, -3200, 5200);
    warn('Ende des Fluggebiets, bitte umdrehen', 0.5);
  }
  if (S.p.y - 1 < height(S.p.x, S.p.z)) touchdown();
}

function touchdown() {
  const [gx, gz] = slope(S.p.x, S.p.z);
  const impact = -(S.gs.y - S.gs.x * gx - S.gs.z * gz) / hypot(gx, 1, gz), speed = hypot(S.gs.x, S.gs.z);
  S.p.y = height(S.p.x, S.p.z) + 1;
  const crash = impact > 4 || abs(S.phi) > 0.8 || !!S.stall || !!S.spin || speed > 14.5;
  S.end = { im: impact, hs: speed, d: hypot(S.p.x - target.x, S.p.z - target.z), crash };
  S.state = 'down'; S.endT = 0; S.shake = crash ? 1 : 0.25; S.gsEnd = S.gs.clone();
  events.buzz(crash ? 200 : 40); events.touchdown(crash);
}
