import * as T from 'three';
import { sin, cos, abs, min, max, exp, PI, hypot, atan2, clamp, lerp, smooth, el, store, de, clock } from './util.js';
import { SEA, height, slope, air, wind, target, thermals } from './world.js';
import { S, gust, events, reset, step, warn, LINES } from './physics.js';
import { createScenery } from './scenery.js';
import { createWing, createLines, view } from './wing.js';
import { createPilot } from './pilot.js';
import { PRINTS } from './prints.js';
import { hands, ears, setEars, take, letGo, listen, updateHands, measure } from './input.js';
import { sound, wake, sleep, thud, updateSound } from './sound.js';

const renderer = new T.WebGLRenderer({ canvas: el('c'), antialias: true, powerPreference: 'high-performance' });
const scene = new T.Scene(), camera = new T.PerspectiveCamera(90, 1, 0.09, 15000);
const scenery = createScenery({ scene, renderer });

// Reflections for helmet, visor and metal: a plain sky over a green valley.
function environment() {
  const box = new T.Scene(), pm = new T.PMREMGenerator(renderer);
  box.add(new T.Mesh(new T.SphereGeometry(10, 24, 16), new T.ShaderMaterial({
    side: T.BackSide, vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 d;void main(){vec3 n=normalize(d);vec3 c=mix(vec3(.5,.67,.78),vec3(.03,.13,.45),pow(max(n.y,0.),.6));
      c=mix(c,vec3(.07,.12,.035),smoothstep(.02,-.06,n.y));c+=vec3(14.,12.,9.)*pow(max(dot(n,normalize(vec3(.55,.62,.42))),0.),260.);gl_FragColor=vec4(c,1.);}`,
  })));
  const t = pm.fromScene(box, 0, 0.1, 100).texture; pm.dispose(); return t;
}

const glider = new T.Group(), rig = new T.Group(); glider.rotation.order = 'YXZ'; glider.add(rig); scene.add(glider);
const pilot = createPilot(rig, environment()), wing = createWing(glider), lines = createLines(glider);

// Blob shadow of the wing on the ground
const shadow = new T.Group(), blob = new T.Mesh(new T.CircleGeometry(1, 28), new T.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.28, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
blob.rotation.x = -PI / 2; blob.scale.set(4.6, 1.3, 1); shadow.add(blob); scene.add(shadow);

let running = false, now = 0, width = 1, high = 1, quality = 1;
function resize() {
  width = innerWidth; high = innerHeight; measure();
  renderer.setPixelRatio(min(devicePixelRatio || 1, 2) * quality); renderer.setSize(width, high, false); camera.aspect = width / high;
}
addEventListener('resize', resize);

const cam = { yaw: PI, roll: 0, pitch: 0, pos: new T.Vector3(), look: new T.Vector3() };
const V = () => new T.Vector3(), ray = V(), forward = V(), up = V(), Y = V().set(0, 1, 0), toBody = new T.Matrix4();
const handles = [el('hl'), el('hr')];

function render(dt) {
  glider.position.copy(S.p);
  const down = S.state === 'down' ? clamp(S.endT / 1.6, 0, 1) : 0;
  glider.rotation.set(S.pitch * (1 - down), -S.psi, -S.phi * (1 - down)); rig.rotation.z = -S.ws * 0.16;
  S.canopy += ((S.stall || S.spin ? 1 : S.state === 'down' ? down : 0) - S.canopy) * (1 - exp(-dt * 4));
  if (S.canopy < 1e-3) S.canopy = 0;
  cam.yaw += atan2(sin(S.psi - cam.yaw), cos(S.psi - cam.yaw)) * (1 - exp(-dt * (view.on ? 7 : 3)));
  S.shake = max(0, S.shake - dt * 2);

  const aspect = width / high, tall = aspect < 1;
  if (view.on) {
    camera.fov = tall ? 103 : 84; view.k = tall ? 0.66 : 0.6; view.z = tall ? -4.5 : -4.9; view.y = tall ? -0.3 : -0.95;
    cam.roll += (-S.phi * 0.8 * (1 - down) - cam.roll) * (1 - exp(-dt * 8));
    cam.pitch += ((tall ? 0.05 : 0.03) + S.pitch * 0.45 * (1 - down) - cam.pitch) * (1 - exp(-dt * 6));
    glider.updateMatrixWorld();
    camera.position.set(0, 0.56, 0.1).applyMatrix4(glider.matrixWorld);
    camera.rotation.set(cam.pitch + S.shake * 0.06 * sin(now * 60), -cam.yaw, cam.roll, 'YXZ');
  } else {
    const back = clamp(5.6 / (Math.tan((66 * PI) / 360) * aspect), 10.5, 17);
    camera.fov = 66;
    cam.pos.set(S.p.x - sin(cam.yaw) * back, S.p.y + 4.6, S.p.z + cos(cam.yaw) * back);
    cam.pos.y = max(cam.pos.y, height(cam.pos.x, cam.pos.z) + 2);
    camera.position.copy(cam.pos); camera.up.set(0, 1, 0); camera.lookAt(cam.look.set(S.p.x, S.p.y + 2.3, S.p.z));
  }
  camera.updateProjectionMatrix(); camera.updateMatrixWorld(); rig.updateMatrixWorld(); toBody.copy(rig.matrixWorld).invert();

  pilot.sides.forEach((o, i) => {
    const h = hands[i]; o.line = h.line;
    if (view.on) {
      // The 3D hand sits under the thumb.
      ray.set((h.x / width) * 2 - 1, 1 - (h.y / high) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
      camera.getWorldDirection(forward);
      o.hand.copy(ray.multiplyScalar(0.5 / ray.dot(forward)).add(camera.position).applyMatrix4(toBody));
    } else {
      o.hand.set(o.s * (0.33 + 0.05 * h.b), lerp(0.36, -0.16, h.b), lerp(-0.1, 0.02, h.b));
      if (h.line !== 'brake') o.hand.copy(o.risers[h.line]).add(up.set(o.s * 0.035, -0.03, -0.02));
    }
    handles[i].style.transform = `translate(${h.x}px,${h.y}px)`; handles[i].classList.toggle('on', h.id !== null); handles[i].dataset.line = h.line;
  });
  document.body.classList.toggle('fp', view.on); document.body.classList.toggle('menu', !el('panel').hidden);
  pilot.update(view.on); wing.update(); lines.update(pilot.sides);

  const ground = height(S.p.x, S.p.z), above = S.p.y - ground, [gx, gz] = slope(S.p.x, S.p.z);
  shadow.position.set(S.p.x, ground + 0.15, S.p.z); shadow.quaternion.setFromUnitVectors(Y, up.set(-gx, 1, -gz).normalize());
  blob.rotation.z = -S.psi; shadow.visible = above < 220; blob.material.opacity = 0.3 * (1 - above / 220);
  blob.scale.x = 4.6 * (1 - 0.17 * (S.pull.ear[0] + S.pull.ear[1]));
  scenery.update(dt, now, camera, now);
  hud(); renderer.render(scene, camera);
}

const text = (id, v) => { const n = el(id); if (n.textContent !== v) n.textContent = v; };
function hud() {
  text('va', (S.vario >= 0 ? '+' : '−') + de(abs(S.vario))); el('va').style.color = S.vario > 0.15 ? '#a8f08a' : S.vario < -2.5 ? '#ffb09a' : '#fff';
  text('al', '' + Math.round(S.p.y + SEA)); text('ag', '' + Math.round(max(0, (S.agl || 0) - 1)));
  text('sp', '' + Math.round(hypot(S.gs.x, S.gs.z) * 3.6)); text('ti', clock(S.time));
  const dx = target.x - S.p.x, dz = target.z - S.p.z, d = hypot(dx, dz);
  text('ld', d > 1000 ? de(d / 1000) + ' km' : Math.round(d) + ' m');
  el('ar').style.transform = `rotate(${atan2(dx, -dz) - cam.yaw}rad)`; el('wa').style.transform = `rotate(${atan2(wind.x, -wind.z) - cam.yaw}rad)`;
  text('warn', S.warnT > 0 ? S.warn : '');
}

let rest = 0;
function tick(dt) {
  now += dt;
  const shift = updateHands(dt);
  if (running) {
    S.warnT -= dt;
    if (S.state === 'fly') for (rest += dt; rest >= 1 / 120 && S.state === 'fly'; rest -= 1 / 120) step(1 / 120, hands, shift);
    else {
      S.endT += dt;
      const k = max(0, 1 - S.endT / 0.8);
      S.p.x += S.gsEnd.x * k * dt * 0.6; S.p.z += S.gsEnd.z * k * dt * 0.6; S.p.y = height(S.p.x, S.p.z) + 1;
      if (S.endT > 2) result();
    }
  } else if (S.idle) {
    // Behind the start menu the glider hovers quietly.
    S.time += dt; S.psi = PI - 0.35 + sin(now * 0.2) * 0.12; S.phi = sin(now * 0.2 + 1) * 0.06;
    hands[0].b = S.bL = 0.14 + 0.1 * sin(now * 0.9); hands[1].b = S.bR = 0.14 + 0.1 * sin(now * 0.9 + 1.4);
  }
  updateSound(dt, running);
}

// ---- Menu ----
function panel(title, html, resume) {
  text('ttl', title); el('txt').innerHTML = html;
  el('go').textContent = resume ? 'Weiterfliegen' : 'Vom Berg starten'; el('go').dataset.a = resume ? 1 : '';
  el('panel').hidden = false; running = false; letGo();
}
function result() {
  const e = S.end; let title, t;
  if (e.crash) {
    title = 'Bruchlandung';
    t = e.im > 4 ? `Aufprall mit ${de(e.im)} m/s. Kurz vor dem Boden beide Bremsen durchziehen.` : 'Vor dem Aufsetzen den Schirm ausrichten und geradeaus fliegen.';
  } else {
    title = e.hs > 8 ? 'Zu schnell aufgesetzt' : e.im < 1.5 && e.hs < 6 ? 'Butterweich gelandet' : e.im < 2.5 ? 'Sauber gelandet' : 'Etwas hart, aber heil';
    t = `Aufgesetzt mit ${de(max(0, e.im))} m/s Sinken und ${Math.round(e.hs * 3.6)} km/h.${e.hs > 8 ? ' Kurz vor dem Boden beide Bremsen durchziehen.' : ''}`;
    if (e.d < 400) {
      t += ` ${e.d < 4 ? 'Volltreffer im Zielkreis!' : Math.round(e.d) + ' m neben dem Ziel.'}`;
      const best = store.num('ziel'); if (!best || e.d < best) store.set('ziel', max(0.1, e.d));
    }
  }
  if (S.mode !== 'land') {
    t += `<br>Flugzeit ${clock(S.time)}, höchster Punkt ${Math.round(S.top + SEA)} m, Strecke ${de(S.dist / 1000)} km.`;
    const best = store.num('zeit');
    if (!e.crash && S.time > best) { store.set('zeit', S.time); if (best) t += '<br>Dein bisher längster Flug!'; }
    else if (best) t += `<br>Längster Flug: ${clock(best)}`;
  }
  panel(title, t);
}
function begin(mode) {
  wake(); reset(mode); setEars(false); hands.forEach((h, i) => { take(i, 'brake'); h.b = 0; }); showLines(); S.idle = 0;
  cam.yaw = S.psi; el('bar').classList.remove('on'); el('panel').hidden = true; running = true;
  warn(mode === 'land' ? 'Gegen den Wind zum Kreis, knapp über dem Boden durchbremsen' : 'Halte dich am Hang, dort trägt der Wind', 5);
}
const pause = () => { if (running && S.state === 'fly') panel('Pause', helpText, 1); };
const resume = () => { el('panel').hidden = true; running = true; wake(); };
const helpText = el('txt').innerHTML;
el('go').onclick = () => (el('go').dataset.a ? resume() : begin('frei'));
el('tr').onclick = () => begin('land');
el('pau').onclick = () => pause(); // on click, so the same touch cannot hit the menu below it
document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); sleep(); } });

const speedbar = () => { S.barT = S.barT ? 0 : 1; el('bar').classList.toggle('on', !!S.barT); };
const camera2 = () => { view.on = !view.on; };
const mute = () => { sound.muted = !sound.muted; el('snd').classList.toggle('off', sound.muted); };
const bigEars = () => { setEars(!ears.on); showLines(); };
// Buttons used in flight react on touch-down: while one thumb is holding a line, browsers send no
// click for a second finger. The click event is only used for the keyboard (detail 0).
function press(button, action) {
  button.addEventListener('pointerdown', e => { if (e.button === 0) action(); });
  button.addEventListener('click', e => { if (e.detail === 0) action(); });
}
press(el('cam'), camera2); press(el('snd'), mute); press(el('bar'), speedbar); press(el('ohr'), bigEars);

// ---- Line buttons, one set per hand ----
const NAMES = { brake: 'Bremse', ear: 'Ohr', a: 'A', b: 'B', c: 'C' };
const TITLES = { brake: 'Bremse', ear: 'äußere A-Leine (Ohr)', a: 'A-Gurt', b: 'B-Gurt', c: 'C-Gurt' };
const groups = [el('ll'), el('lr')];
function hold(i, line) {
  // Taking anything else ends the latched ears for both hands.
  if (ears.on && line !== 'ear') setEars(false);
  take(i, line); showLines();
}
groups.forEach((g, i) => LINES.forEach(line => {
  const b = document.createElement('button');
  b.textContent = NAMES[line]; b.dataset.line = line; b.setAttribute('aria-label', `${i ? 'Rechte' : 'Linke'} Hand: ${TITLES[line]}`);
  press(b, () => hold(i, line)); g.append(b);
}));
function showLines() {
  groups.forEach((g, i) => { for (const b of g.children) { const on = b.dataset.line === hands[i].line; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); } });
  el('ohr').classList.toggle('on', ears.on);
}
const lineButtons = on => { document.body.classList.toggle('nolines', !on); el('lei').classList.toggle('on', on); store.set('leinen_aus', on ? 0 : 1); };
press(el('lei'), () => lineButtons(document.body.classList.contains('nolines')));
lineButtons(!store.num('leinen_aus')); showLines();

// ---- Canopy print ----
function choosePrint(i) {
  wing.print = i; store.set('design', i);
  [...el('prints').children].forEach((b, k) => b.setAttribute('aria-pressed', k === i));
  text('printname', PRINTS[i].name);
}
PRINTS.forEach((p, i) => {
  const b = document.createElement('button'); b.style.background = p.css; b.setAttribute('aria-label', 'Schirmdesign ' + p.name);
  b.onclick = () => choosePrint(i); el('prints').append(b);
});
choosePrint(clamp(store.num('design'), 0, PRINTS.length - 1));

listen({
  onTouch: wake,
  onKey(code) {
    if (code === 'KeyP' || code === 'Escape') { if (running) pause(); else if (el('go').dataset.a) resume(); return; }
    if (code === 'KeyC') camera2();
    if (code === 'KeyM') mute();
    if (!running) return;
    const n = +code.replace('Digit', '');
    if (n >= 1 && n <= LINES.length) { setEars(false); hold(0, LINES[n - 1]); hold(1, LINES[n - 1]); }
    if (code === 'KeyO') bigEars();
    if (code === 'KeyW' || code === 'ArrowUp') speedbar();
  },
});
events.buzz = p => { try { navigator.vibrate?.(p); } catch {} };
events.touchdown = thud;

// ---- Main loop; lowers the resolution if the device cannot keep up ----
let last = 0, frames = 0, slow = 0;
function loop(t) {
  requestAnimationFrame(loop);
  const gap = (t - last) / 1000 || 0, dt = min(gap, 0.05); last = t;
  tick(dt); render(dt);
  if (++frames > 40 && gap < 0.2) {
    slow = max(0, slow + (gap > 0.026 ? 1 : -0.5));
    if (slow > 50 && quality > 0.55) { quality -= 0.15; slow = 0; resize(); }
  }
}
resize(); reset('frei'); S.idle = 1; S.p.set(-250, 1150, 250);
window.SIM = {
  S, reset, render, tick, begin, hands, hold, bigEars, choosePrint, H: height, air, thermals, gust, renderer, scene, camera, scenery,
  phys: (dt, l, r, shift) => step(dt, [{ line: 'brake', b: l }, { line: 'brake', b: r }], shift),
  set fp(v) { view.on = v; }, set run(v) { running = v; },
};
if (!window.NOLOOP) requestAnimationFrame(loop);
