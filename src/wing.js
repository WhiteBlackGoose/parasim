// The canopy and its lines. Open cells, ribs and cascaded lines follow the motor paraglider of the
// Würzburg flyover (https://wuerzburg.wbg.gg); size and arc are those of this simulator.
// wingPoint() is the single source for the deformed shape: skin, ribs and line ends all use it.
import * as T from 'three';
import { sin, cos, abs, sqrt, exp, max, hypot, PI, lerp, clamp, smooth } from './util.js';
import { S, gust } from './physics.js';
import { PRINT_GLSL } from './prints.js';

const CELLS = 38, SUB = 3, STATIONS = CELLS * SUB + 1;
const UPPER = [0, 0.004, 0.014, 0.035, 0.07, 0.12, 0.19, 0.28, 0.36, 0.45, 0.55, 0.65, 0.75, 0.84, 0.92, 1];
const LOWER = [0.045, 0.07, 0.12, 0.19, 0.28, 0.36, 0.45, 0.55, 0.65, 0.75, 0.84, 0.92, 1];
const ARC = 1.12, HINGE = 0.62;

// In first person the wing is drawn smaller and further ahead so it fits the field of view.
export const view = { on: true, k: 0.66, y: -0.3, z: -4.5 };

const st = { x: 0, y: 0, z: 0, nx: 0, ny: 1, chord: 1, puff: 1, brake: 0, b: 0, c: 0, fold: 0, slump: 0, ripple: 0 };
const span = t => { const r = t * ARC; return [(4.75 * sin(r)) / sin(ARC), 7.1 - (2.5 * (1 - cos(r))) / (1 - cos(ARC))]; };
const hinges = [span(-HINGE), span(HINGE)];

// State of the profile at span position t = -1 (left tip) .. 1 (right tip).
function station(t) {
  const a = abs(t), i = t < 0 ? 0 : 1, s = i ? 1 : -1, r = t * ARC;
  let [x, y] = span(t);
  let nx = sin(r) * 0.8, ny = cos(r); const nl = hypot(nx, ny); nx /= nl; ny /= nl;
  const mix = (l, rr) => lerp(l, rr, smooth(-0.22, 0.22, t));
  st.chord = 2.75 * sqrt(1 - 0.8 * t * t);
  st.brake = lerp((S.bL + S.bR) / 2, i ? S.bR : S.bL, smooth(0, 0.35, a)) * (0.55 + 0.45 * smooth(0, 0.4, a));
  st.b = mix(...S.pull.b); st.c = mix(...S.pull.c);
  st.puff = 1; st.z = 0; st.slump = 0; st.ripple = 0;
  st.fold = S.front * (1.5 + 1.1 * (1 - a)) + 0.25 * mix(...S.pull.a);
  y -= 0.5 * S.front * (1 - 0.5 * a);

  if (S.col && S.col.s === s) {
    const k = S.col.a * smooth(0.25, 0.6, a);
    y -= k * (2.1 * a + 0.35 * sin(S.time * 21 + t * 17)); x *= 1 - 0.42 * k;
    st.fold += k * 2.1; st.puff *= 1 - 0.5 * k; st.ripple += k * 0.05;
  }
  const ear = smooth(0.08, 0.9, S.pull.ear[i]) * smooth(HINGE - 0.02, HINGE + 0.1, a);
  if (ear > 0) {
    // The tip hangs from the hinge, folded under and flapping a little.
    const [hx, hy] = hinges[i], w = -s * ear * (1.32 + 0.07 * sin(S.time * 9 + s) * a), c = cos(w), q = sin(w);
    const dx = x - hx, dy = y - hy;
    x = hx + dx * c - dy * q; y = hy + dx * q + dy * c;
    [nx, ny] = [nx * c - ny * q, nx * q + ny * c];
    st.puff *= 1 - 0.55 * ear; st.z += 0.3 * ear * (a - HINGE); st.ripple += 0.035 * ear;
  }
  if (S.canopy > 0) { x *= 1 - 0.2 * S.canopy; st.slump = S.canopy; st.puff *= 1 - 0.4 * S.canopy; }
  y += 0.018 * gust.roll * sin(S.time * 9 + t * 7);
  st.x = x; st.y = y; st.nx = nx; st.ny = ny; st.t = t;
}

// Point on the skin at the current station: q = 0 nose .. 1 trailing edge, side 1 upper / -1 lower.
function profile(q, side, bulge, out, o) {
  const c = st.chord;
  const camber = 0.033 + 0.059 * sin(PI * q ** 0.74) + 0.031 * q;
  const depth = (0.2969 * sqrt(q) - 0.126 * q - 0.3516 * q * q + 0.2843 * q ** 3 - 0.1036 * q ** 4) * 0.69;
  let up = c * (camber + side * (depth * st.puff + 0.017 * bulge * sin(PI * q) ** 0.43));
  let along = c * (q - 0.32);
  const flap = max(0, (q - 0.55) / 0.45);
  up -= c * (st.brake * 0.3 * flap ** 1.6 + st.b * 0.27 * exp(-(((q - 0.36) / 0.13) ** 2)) + st.c * (0.1 * exp(-(((q - 0.64) / 0.15) ** 2)) + 0.05 * flap));
  along += c * st.b * 0.1 * (0.36 - q);
  if (st.ripple) up += c * st.ripple * sin(S.time * 24 + q * 9 + st.t * 40);
  if (st.fold > 0.001 && q < 0.42) {
    // Tuck the nose down and under around the 42 % line.
    const k = st.fold * (1 - q / 0.42) ** 0.35, da = along - c * 0.1, du = up - c * 0.09;
    along = c * 0.1 + da * cos(k) - du * sin(k); up = c * 0.09 + da * sin(k) + du * cos(k);
  }
  let x = st.x + st.nx * up, y = st.y + st.ny * up, z = st.z + along;
  if (st.slump) {
    z += st.slump * (0.5 * (1 - q) * c + 0.35 * sin(S.time * 17 + st.t * 9));
    y -= st.slump * (0.6 * abs(st.t) + 0.3 * sin(S.time * 23 + st.t * 13 + q * 4));
  }
  if (view.on) { x *= view.k; y = y * view.k + view.y; z = z * view.k + view.z; }
  out[o] = x; out[o + 1] = y; out[o + 2] = z;
}
const tmp = [0, 0, 0];
export function wingPoint(t, q, v) { station(t); profile(q, -1, 0, tmp, 0); return v.set(...tmp); }

class Sheet {
  // A grid of nu * nv points with its own normals; flip turns the outside around.
  constructor(nu, nv, flip) { Object.assign(this, { nu, nv, flip, pos: new Float32Array(nu * nv * 3) }); }
}

export function createWing(parent) {
  const upper = new Sheet(STATIONS, UPPER.length, false), lower = new Sheet(STATIONS, LOWER.length, true);
  const ribs = CELLS + 1, ribQ = LOWER.length;
  const total = STATIONS * (UPPER.length + LOWER.length) + ribs * ribQ * 2;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), uv = new Float32Array(total * 3), index = [];
  let base = 0;
  const ts = Array.from({ length: STATIONS }, (_, i) => (i / (STATIONS - 1)) * 2 - 1);
  const bulges = ts.map((_, i) => max(0, sin(((i % SUB) * PI) / SUB)) ** 0.68);
  for (const [sheet, qs, layer] of [[upper, UPPER, 1], [lower, LOWER, -1]]) {
    sheet.base = base; sheet.qs = qs;
    for (let i = 0; i < STATIONS; i++) for (let j = 0; j < qs.length; j++) {
      const k = base + i * qs.length + j;
      uv.set([ts[i], qs[j], layer], k * 3);
      if (i < STATIONS - 1 && j < qs.length - 1) {
        const a = k, b = k + 1, c = k + qs.length, d = c + 1;
        if (layer > 0) index.push(a, b, c, b, d, c); else index.push(a, c, b, b, c, d);
      }
    }
    base += STATIONS * qs.length;
  }
  const ribBase = base;
  for (let i = 0; i < ribs; i++) for (let j = 0; j < ribQ; j++) for (let e = 0; e < 2; e++) {
    const k = ribBase + (i * ribQ + j) * 2 + e;
    uv.set([ts[i * SUB], LOWER[j], 0], k * 3); nor.set([1, 0, 0], k * 3);
    if (e === 0 && j < ribQ - 1) index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage));
  g.setAttribute('normal', new T.BufferAttribute(nor, 3).setUsage(T.DynamicDrawUsage));
  g.setAttribute('cloth', new T.BufferAttribute(uv, 3));
  g.setIndex(index);

  const print = { value: 0 };
  const mat = new T.MeshLambertMaterial({ side: T.DoubleSide });
  mat.onBeforeCompile = s => {
    s.uniforms.print = print;
    s.vertexShader = 'attribute vec3 cloth;varying vec3 vCloth;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCloth=cloth;');
    s.fragmentShader = `varying vec3 vCloth;uniform int print;\n${PRINT_GLSL}\n` + s.fragmentShader
      .replace('#include <map_fragment>', `
        float t=vCloth.x,q=vCloth.y,layer=vCloth.z;
        vec3 dye=canopyPrint(print,t,q,layer);
        float cell=(t*.5+.5)*${CELLS}.,rib=abs(fract(cell+.5)-.5);
        float fine=fwidth(cell),seam=(1.-smoothstep(.012,.045+fine*.6,rib))*(1.-smoothstep(.25,.7,fine));
        float shade=1.-.10*pow(1.-2.*rib,2.)-.26*seam;
        shade*=1.-.14*(1.-smoothstep(.0,.004+fwidth(q)*.6,abs(q-.8)));
        vec2 ripstop=fract(vec2(t*520.,q*300.));
        shade*=1.-.05*step(.88,max(ripstop.x,ripstop.y))*(1.-smoothstep(.1,.5,fwidth(t)*520.));
        if(layer<-.5&&q<.062)shade*=.62;
        if(layer>.5&&q<.012)shade*=.75;
        bool inside=abs(layer)<.5||!gl_FrontFacing;
        if(inside)shade*=.42;
        dye*=shade;diffuseColor.rgb=dye;`)
      // Thin cloth: light from the far side shines through.
      .replace('#include <emissivemap_fragment>', `
        float back=max(0.,-dot(normal,directionalLights[0].direction));
        totalEmissiveRadiance+=dye*(inside?.08:.17+.62*back);`);
  };
  const mesh = new T.Mesh(g, mat); mesh.frustumCulled = false; parent.add(mesh);

  function normals(sheet) {
    const n = sheet.qs.length, b = sheet.base, f = sheet.flip ? -1 : 1;
    for (let i = 0; i < STATIONS; i++) for (let j = 0; j < n; j++) {
      const k = (b + i * n + j) * 3;
      const u0 = (b + max(0, i - 1) * n + j) * 3, u1 = (b + Math.min(STATIONS - 1, i + 1) * n + j) * 3;
      const v0 = (b + i * n + max(0, j - 1)) * 3, v1 = (b + i * n + Math.min(n - 1, j + 1)) * 3;
      const ux = pos[u1] - pos[u0], uy = pos[u1 + 1] - pos[u0 + 1], uz = pos[u1 + 2] - pos[u0 + 2];
      const vx = pos[v1] - pos[v0], vy = pos[v1 + 1] - pos[v0 + 1], vz = pos[v1 + 2] - pos[v0 + 2];
      const x = vy * uz - vz * uy, y = vz * ux - vx * uz, z = vx * uy - vy * ux, l = f / (hypot(x, y, z) || 1);
      nor[k] = x * l; nor[k + 1] = y * l; nor[k + 2] = z * l;
    }
  }
  return {
    set print(i) { print.value = i; },
    update() {
      for (let i = 0; i < STATIONS; i++) {
        station(ts[i]);
        for (const sheet of [upper, lower]) for (let j = 0, n = sheet.qs.length; j < n; j++)
          profile(sheet.qs[j], sheet === upper ? 1 : -1, bulges[i], pos, (sheet.base + i * n + j) * 3);
        if (i % SUB === 0) for (let j = 0; j < ribQ; j++) {
          const k = (ribBase + ((i / SUB) * ribQ + j) * 2) * 3;
          profile(LOWER[j], 1, 0, pos, k); profile(LOWER[j], -1, 0, pos, k + 3);
        }
      }
      normals(upper); normals(lower);
      g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = true;
    },
  };
}

// Lines are camera-facing ribbons with their real thickness, but never thinner than about a pixel.
class Ropes {
  constructor(parent, count) {
    this.count = count; this.n = 0;
    this.a = new Float32Array(count * 12); this.b = new Float32Array(count * 12); this.c = new Float32Array(count * 16);
    const g = new T.BufferGeometry(), index = [];
    for (let i = 0; i < count; i++) { const k = i * 4; index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    for (const [name, arr, n] of [['position', this.a, 3], ['endpoint', this.b, 3], ['wire', this.c, 4]])
      g.setAttribute(name, new T.BufferAttribute(arr, n).setUsage(T.DynamicDrawUsage));
    g.setIndex(index); this.g = g;
    const px = { value: 900 }, size = new T.Vector2(), mat = new T.MeshBasicMaterial({ side: T.DoubleSide });
    mat.onBeforeCompile = s => {
      s.uniforms.bufferHeight = px;
      s.vertexShader = 'attribute vec3 endpoint;attribute vec4 wire;uniform float bufferHeight;varying vec3 vWire;\n'
        + s.vertexShader.replace('#include <project_vertex>', `
          vec4 mvPosition=modelViewMatrix*vec4(position,1.),far=modelViewMatrix*vec4(endpoint,1.);
          vec2 dir=far.xy*mvPosition.z-mvPosition.xy*far.z;
          vec2 across=normalize(vec2(-dir.y,dir.x)+vec2(1e-7));
          float pixel=max(1e-5,-2.*mvPosition.z/(projectionMatrix[1][1]*bufferHeight));
          mvPosition.xy+=sign(wire.w)*across*max(abs(wire.w),pixel*.5);
          vWire=wire.rgb;gl_Position=projectionMatrix*mvPosition;`);
      s.fragmentShader = 'varying vec3 vWire;\n' + s.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.rgb=vWire;');
    };
    const mesh = new T.Mesh(g, mat); mesh.frustumCulled = false; parent.add(mesh);
    mesh.onBeforeRender = r => { px.value = r.getDrawingBufferSize(size).y; };
  }
  start() { this.n = 0; }
  line(p, q, color, r) {
    const { a, b, c } = this, i = this.n++, k = i * 12;
    for (let v = 0; v < 4; v++) {
      const from = v % 2 ? q : p, to = v % 2 ? p : q, o = k + v * 3, w = i * 16 + v * 4;
      a[o] = from.x; a[o + 1] = from.y; a[o + 2] = from.z; b[o] = to.x; b[o + 1] = to.y; b[o + 2] = to.z;
      c[w] = color[0]; c[w + 1] = color[1]; c[w + 2] = color[2]; c[w + 3] = v === 0 || v === 3 ? r : -r;
    }
  }
  end() { this.g.setDrawRange(0, this.n * 6); for (const k in this.g.attributes) this.g.attributes[k].needsUpdate = true; }
}

// Colours per line, linear RGB; the buttons on screen use the same ones.
export const LINE_COLORS = { brake: [0.9, 0.55, 0.05], ear: [0.85, 0.1, 0.42], a: [0.8, 0.07, 0.03], b: [0.12, 0.5, 0.16], c: [0.05, 0.22, 0.7] };
const ROWS = [['a', 0.1], ['b', 0.36], ['c', 0.64], ['brake', 1]];

export function createLines(parent) {
  const ropes = new Ropes(parent, 210), v = () => new T.Vector3();
  const tips = Array.from({ length: 4 }, v), mid = v(), forks = [v(), v()];
  return {
    // sides: [{ s, risers: { ear, a, b, c }, pulley, hand, grip, line }]
    update(sides) {
      ropes.start();
      for (const { s, risers, pulley, hand, grip, line } of sides) {
        for (const [row, q] of ROWS) for (let group = 0; group < 3; group++) {
          const name = row === 'a' && group === 2 ? 'ear' : row;
          const held = line === name || (line === 'a' && name === 'ear');
          const color = held && row !== 'brake' ? LINE_COLORS[name].map(c => Math.min(1, c * 1.5 + 0.12)) : LINE_COLORS[name];
          const from = row === 'brake' ? pulley : risers[name], fat = held && row !== 'brake' ? 1.8 : 1;
          mid.set(0, 0, 0);
          for (let k = 0; k < 4; k++) mid.add(wingPoint((s * (group * 8 + k * 2 + 1)) / 24, q, tips[k]));
          mid.multiplyScalar(0.25).lerp(from, 0.58);
          ropes.line(from, mid, color, 0.0017 * fat);
          for (let j = 0; j < 2; j++) {
            forks[j].addVectors(tips[j * 2], tips[j * 2 + 1]).multiplyScalar(0.5).lerp(mid, 0.53);
            ropes.line(mid, forks[j], color, 0.0013 * fat);
            for (let k = 0; k < 2; k++) ropes.line(forks[j], tips[j * 2 + k], color, 0.001 * fat);
          }
        }
        // From the hand to what it holds.
        ropes.line(line === 'brake' ? pulley : risers[line], line === 'brake' ? grip : hand, LINE_COLORS[line], line === 'brake' ? 0.0028 : 0.006);
      }
      ropes.end();
    },
  };
}
