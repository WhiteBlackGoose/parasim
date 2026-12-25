// Pilot in a pod harness, arms, hands, risers and the vario on the cockpit.
import * as T from 'three';
import { sin, cos, max, min, sqrt, PI, de } from './util.js';
import { S } from './physics.js';
import { SEA } from './world.js';
import { LINE_COLORS } from './wing.js';

const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const UP = v(0, 1, 0);

// Woven fabric with soft wrinkles, as a bump map.
function fabric() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), d = g.createImageData(256, 256), w = (2 * PI) / 256;
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const fold = sin(y * w * 5 + 1.6 * sin(x * w * 2)) * sin(x * w * 3 + 1.2 * sin(y * w * 4)) + 0.5 * sin(y * w * 11 + 2 * sin(x * w * 3));
    const h = 128 + 46 * fold + 14 * (((x >> 1) + (y >> 1)) & 1);
    d.data.set([h, h, h, 255], (y * 256 + x) * 4);
  }
  g.putImageData(d, 0, 0);
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 4; return t;
}

export function createPilot(parent, envMap) {
  const bump = fabric();
  const mat = (color, roughness = 0.85, more = {}) => new T.MeshStandardMaterial({ color, roughness, envMap, envMapIntensity: roughness < 0.5 ? 1 : 0.35, ...more });
  const cloth = color => mat(color, 0.9, { bumpMap: bump, bumpScale: 1.6 });
  const navy = cloth('#26354a'), orange = cloth('#e8642c'), blue = cloth('#2f6d8f'), black = mat('#17181d', 0.8), web = mat('#20242b', 0.9);
  const metal = mat('#c3c9cf', 0.28, { metalness: 0.9 }), shell = mat('#f4f1ea', 0.22), visor = mat('#16262e', 0.06, { metalness: 0.75 });
  const yellow = mat('#f2b632', 0.6);
  const add = (to, geo, m, x = 0, y = 0, z = 0) => { const o = new T.Mesh(geo, m); o.position.set(x, y, z); to.add(o); return o; };
  const lathe = (pts, n = 28) => { const g = new T.LatheGeometry(pts.map(p => new T.Vector2(...p)), n); return g; };
  const tube = (pts, r, n = 20) => new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(p => v(...p))), n, r, 8);

  const body = new T.Group(); parent.add(body);

  // Pod
  const outline = [[0.02, -1.62], [0.075, -1.6], [0.12, -1.55], [0.155, -1.42], [0.168, -1.25], [0.178, -1.1], [0.21, -0.7], [0.26, -0.3], [0.292, -0.1], [0.3, 0], [0.29, 0.25], [0.255, 0.36], [0.2, 0.42], [0.02, 0.5]];
  const pod = new T.Group(); pod.position.y = -0.26; pod.rotation.x = 0.09; body.add(pod);
  const podPart = (pts, m) => { const g = lathe(pts); g.rotateX(PI / 2); g.scale(1, 0.92, 1); return add(pod, g, m); };
  podPart(outline, navy);
  podPart([[0.182, -1.12], [0.205, -0.86]], orange);
  podPart([[0.2085, -0.83], [0.2125, -0.79]], shell);
  podPart([[0.128, -1.545], [0.16, -1.43]], black);
  add(pod, tube([[0, 0.175, -1.05], [0, 0.205, -0.7], [0, 0.243, -0.36]], 0.005), black);
  for (const s of [-1, 1]) {
    add(body, new T.CapsuleGeometry(0.052, 0.17, 6, 14), black, s * 0.08, -0.03, -1.5).rotation.x = 0.25;
    add(body, new T.BoxGeometry(0.085, 0.02, 0.24), mat('#3a3f47', 0.95), s * 0.08, -0.135, -1.53).rotation.x = 0.3;
    add(body, tube([[s * 0.2, -0.02, -0.02], [s * 0.225, -0.14, -0.1], [s * 0.19, -0.3, -0.3], [s * 0.13, -0.34, -0.7]], 0.014), web);
  }

  // Torso and head are hidden in first person.
  const outer = new T.Group(); body.add(outer);
  const torso = add(outer, new T.CapsuleGeometry(0.19, 0.34, 10, 22), blue, 0, 0.08, 0.17); torso.rotation.x = 0.45; torso.scale.set(1.15, 1, 0.8);
  for (const s of [-1, 1]) add(outer, tube([[s * 0.13, 0.36, 0.2], [s * 0.15, 0.27, 0.02], [s * 0.17, 0.08, -0.03], [s * 0.2, -0.02, -0.02]], 0.02), web);
  add(outer, tube([[-0.16, 0.16, -0.02], [0, 0.15, -0.05], [0.16, 0.16, -0.02]], 0.014), web);
  const head = new T.Group(); head.position.set(0, 0.49, 0.2); outer.add(head);
  const ball = (m, x, y, z, a, b, c) => { const o = add(head, new T.SphereGeometry(1, 28, 20), m, x, y, z); o.scale.set(a, b, c); return o; };
  ball(black, 0, -0.03, 0, 0.118, 0.135, 0.125);
  ball(shell, 0, 0.03, 0.006, 0.144, 0.15, 0.164);
  ball(visor, 0, 0.0, -0.084, 0.134, 0.1, 0.112);
  add(head, tube(Array.from({ length: 9 }, (_, i) => [0.143 * cos((PI * i) / 8), 0.05 + 0.04 * sin((PI * i) / 8), -0.012 - 0.163 * sin((PI * i) / 8)]), 0.009, 24), black);
  add(head, tube(Array.from({ length: 9 }, (_, i) => [0.125 * cos((PI * i) / 8), -0.062 - 0.036 * sin((PI * i) / 8), -0.047 - 0.13 * sin((PI * i) / 8)]), 0.017, 24), shell);
  add(head, tube([[0, 0.182, -0.03], [0, 0.183, 0.05], [0, 0.13, 0.14], [0, 0.03, 0.172]], 0.013), orange);
  for (const s of [-1, 1]) {
    const ear = add(head, new T.CylinderGeometry(0.052, 0.058, 0.03, 20), orange, s * 0.137, -0.03, 0.02); ear.rotation.z = PI / 2;
  }

  // Cockpit with vario
  const cockpit = add(body, new T.BoxGeometry(0.27, 0.035, 0.19), web, 0, 0.072, -0.42); cockpit.rotation.x = 0.45;
  add(cockpit, new T.BoxGeometry(0.2, 0.014, 0.135), black, 0, 0.022, 0);
  const canvas = document.createElement('canvas'); canvas.width = 384; canvas.height = 240;
  const screen = new T.CanvasTexture(canvas); screen.colorSpace = T.SRGBColorSpace; screen.anisotropy = 4;
  const face = add(cockpit, new T.PlaneGeometry(0.17, 0.106), new T.MeshBasicMaterial({ map: screen }), 0, 0.0295, 0); face.rotation.x = -PI / 2;
  const trace = new Float32Array(48); let drawn = -1;
  function vario() {
    const tick = Math.floor(S.time * 5);
    if (tick === drawn) return;
    drawn = tick; trace.copyWithin(0, 1); trace[47] = S.vario || 0;
    const g = canvas.getContext('2d'), up = S.vario >= 0;
    g.fillStyle = '#dfe8d2'; g.fillRect(0, 0, 384, 240); g.fillStyle = '#16201a';
    g.font = '800 92px system-ui'; g.fillText((up ? '+' : '−') + de(Math.abs(S.vario)), 14, 88);
    g.font = '700 46px system-ui'; g.fillText(Math.round(S.p.y + SEA) + ' m', 14, 146);
    g.textAlign = 'right'; g.fillText(Math.round(Math.hypot(S.gs.x, S.gs.z) * 3.6) + '', 370, 146); g.textAlign = 'left';
    g.fillRect(14, 200, 356, 2);
    trace.forEach((y, i) => { const h = max(-34, min(34, y * 9)); g.fillRect(14 + i * 7.45, 201 - max(0, h), 5.5, Math.abs(h)); });
    screen.needsUpdate = true;
  }

  // Limb segments: unit length along +y, scaled between two joints.
  const keys = [[0, 0.71], [0.075, 0.96], [0.245, 1.04], [0.43, 0.963], [0.49, 1.033], [0.535, 0.964], [0.76, 1.014], [0.89, 0.978], [0.957, 1.02], [1, 0.81]];
  const segment = (r0, r1, m) => add(body, lathe(keys.map(([y, k]) => [(r0 + (r1 - r0) * y) * k, y]), 18), m);
  const d = v(), side = v(), mid = v();
  function between(o, a, b) {
    d.subVectors(b, a); const l = d.length();
    o.position.copy(a); o.quaternion.setFromUnitVectors(UP, d.divideScalar(l || 1)); o.scale.y = l;
  }
  const strapGeo = new T.BoxGeometry(0.026, 1, 0.006); strapGeo.translate(0, 0.5, 0);
  const tagGeo = new T.BoxGeometry(0.0275, 0.13, 0.0085); tagGeo.translate(0, 0.86, 0);
  const sideWing = [-1, 1].map(s => {
    const o = {
      s, hand: v(s * 0.36, 0.42, -0.2), grip: v(), pulley: v(), line: 'brake', b: 0,
      risers: { ear: v(), a: v(), b: v(), c: v() }, foot: v(s * 0.21, 0.02, -0.02), straps: {},
      up: segment(0.068, 0.058, blue), fore: segment(0.056, 0.041, blue), elbow: add(body, new T.SphereGeometry(0.0585, 16, 12), blue),
    };
    for (const k in o.risers) {
      const strap = new T.Group(), c = new T.Color(...LINE_COLORS[k]);
      add(strap, strapGeo, web); add(strap, tagGeo, mat(c, 0.8)); body.add(strap);
      const link = add(body, new T.TorusGeometry(0.0095, 0.0028, 8, 16), metal); link.scale.y = 1.7;
      o.straps[k] = { strap, link };
    }
    o.straps.ear.strap.scale.x = 0.55;
    const carabiner = add(body, new T.TorusGeometry(0.026, 0.0055, 10, 24), metal, s * 0.21, -0.005, -0.02); carabiner.scale.y = 1.6;
    o.ring = add(body, new T.TorusGeometry(0.014, 0.0045, 8, 18), metal);

    // Glove: palm, four curled fingers, thumb, cuff.
    const glove = (o.glove = new T.Group()); body.add(glove);
    const part = (geo, m, x, y, z, sx = 1, sy = 1, sz = 1) => { const q = add(glove, geo, m, x, y, z); q.scale.set(sx, sy, sz); return q; };
    const leather = mat('#1b1c21', 0.65), pad = mat('#30343b', 0.8);
    part(new T.SphereGeometry(0.05, 18, 14), leather, 0, 0, 0, 0.75, 1.05, 1.05);
    part(new T.SphereGeometry(0.036, 14, 10), pad, s * 0.018, 0.004, 0.008, 0.7, 1.1, 1);
    for (let i = 0; i < 4; i++) {
      const y = 0.031 - i * 0.021, f = part(new T.CapsuleGeometry(0.0122, 0.036, 5, 10), leather, -s * 0.004, y, -0.045);
      f.rotation.set(PI / 2, s * 0.5, 0);
      const tip = part(new T.CapsuleGeometry(0.0112, 0.02, 5, 10), leather, -s * 0.026, y, -0.057); tip.rotation.set(PI / 2, s * 1.9, 0);
      part(new T.SphereGeometry(0.0128, 10, 8), pad, s * 0.012, y, -0.06, 0.8, 0.9, 0.7);
    }
    part(new T.CapsuleGeometry(0.0135, 0.033, 5, 10), leather, -s * 0.034, 0.028, -0.012).rotation.z = s * 0.6;
    part(new T.CylinderGeometry(0.041, 0.047, 0.05, 18), leather, s * 0.004, -0.058, 0.02).rotation.x = -0.35;
    part(new T.CylinderGeometry(0.0425, 0.0445, 0.012, 18), orange, s * 0.004, -0.05, 0.017).rotation.x = -0.35;

    const tri = new T.Shape(); tri.moveTo(0, 0.16); tri.lineTo(0.052, 0.012); tri.lineTo(0.045, -0.012); tri.lineTo(-0.045, -0.012); tri.lineTo(-0.052, 0.012); tri.closePath();
    const hole = new T.Path(); hole.moveTo(0, 0.128); hole.lineTo(0.034, 0.016); hole.lineTo(-0.034, 0.016); hole.closePath(); tri.holes.push(hole);
    const handle = new T.ExtrudeGeometry(tri, { depth: 0.009, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 2 });
    o.held = add(glove, handle, yellow, 0, 0, -0.03);
    o.parked = add(body, handle, yellow);
    return o;
  });

  return {
    sides: sideWing,
    // hands: where each hand is in body space is set by the caller in side.hand.
    update(firstPerson) {
      outer.visible = !firstPerson;
      vario();
      const z = firstPerson ? -0.2 : -0.02;
      for (const o of sideWing) {
        const s = o.s, r = o.risers, i = s < 0 ? 0 : 1, pull = k => S.pull[k][i];
        // Speed bar shortens the front risers, a hand on a riser pulls it down.
        r.a.set(s * 0.25, 0.52 - S.bar * 0.12 - pull('a') * 0.24, z - 0.07);
        r.b.set(s * 0.254, 0.516 - S.bar * 0.07 - pull('b') * 0.24, z - 0.02);
        r.c.set(s * 0.258, 0.512 - pull('c') * 0.2, z + 0.03);
        r.ear.set(s * 0.285, 0.518 - S.bar * 0.12 - max(pull('ear') * 0.27, pull('a') * 0.24), z - 0.085);
        o.pulley.set(s * 0.262, 0.47, z + 0.05);
        for (const k in r) {
          between(o.straps[k].strap, o.foot, r[k]);
          o.straps[k].link.position.copy(r[k]); o.straps[k].link.quaternion.copy(o.straps[k].strap.quaternion);
        }
        o.ring.position.copy(o.pulley);

        const { hand, glove } = o, shoulder = mid.set(s * 0.2, 0.3, 0.17).clone();
        glove.position.copy(hand); glove.rotation.set(-0.1, s * 0.12, s * 0.12);
        o.held.visible = o.line === 'brake'; o.parked.visible = !o.held.visible;
        o.parked.position.copy(o.pulley).add(d.set(0, -0.17, 0.004)); o.parked.rotation.y = s * 0.5;
        o.grip.set(0, 0.155, -0.025).applyQuaternion(glove.quaternion).add(hand);
        const wrist = v(s * 0.008, -0.05, 0.02).add(hand), len = shoulder.distanceTo(wrist), arm = max(0.3, (len / 2) * 1.03);
        d.subVectors(wrist, shoulder);
        side.set(s * 0.75, -0.75, 0.25); side.addScaledVector(d, -side.dot(d) / (len * len)).normalize();
        const elbow = mid.addVectors(shoulder, wrist).multiplyScalar(0.5).addScaledVector(side, sqrt(max(0, arm * arm - (len * len) / 4)));
        between(o.up, shoulder, elbow); between(o.fore, elbow, wrist); o.elbow.position.copy(elbow);
      }
    },
  };
}
