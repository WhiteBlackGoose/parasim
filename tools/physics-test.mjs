// Numbers for the special manoeuvres, printed as average speeds over the last seconds.
// Run with: node tools/physics-test.mjs
import { S, reset, step } from '../src/physics.js';
let seed = 1; Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const hand = (line, b) => ({ line, b });
function fly(name, L, R, { bar = 0, shift = 0, secs = 12, after = 6 } = {}) {
  reset('land'); S.p.set(3500, 1500, 1500); S.barT = bar;
  const run = (t, l, r, from) => {
    let vs = 0, hs = 0, n = 0, low = 0, bank = 0; const psi = S.psi;
    for (let i = 0; i < t * 120; i++) {
      step(1 / 120, [l, r], shift);
      const v = Math.sin(S.g) * S.v; low = Math.min(low, v);
      if (i > from * 120) { vs += v; hs += Math.cos(S.g) * S.v; bank += S.phi; n++; }
    }
    return { sink: +(vs / n).toFixed(2), speed: +((hs / n) * 3.6).toFixed(1), bank: +(bank / n).toFixed(2), turn: +(((S.psi - psi) * 57.3) / t).toFixed(0), worst: +low.toFixed(1) };
  };
  const held = run(secs, L, R, secs - 4), flags = `${S.stall ? 'STALL ' : ''}${S.spin ? 'SPIN ' : ''}${S.col ? 'COL ' : ''}`;
  const free = run(after, hand('brake', 0), hand('brake', 0), after - 2);
  console.log(name.padEnd(16), JSON.stringify(held), flags, '| released', JSON.stringify(free));
}
const both = (l, b) => [hand(l, b), hand(l, b)];
fly('trim', ...both('brake', 0));
fly('bar', ...both('brake', 0), { bar: 1 });
fly('ears', ...both('ear', 1));
fly('ears+bar', ...both('ear', 1), { bar: 1 });
fly('ears+shift', ...both('ear', 1), { shift: 1 });
fly('ear right', hand('brake', 0), hand('ear', 1));
fly('B-stall', ...both('b', 1));
fly('B right', hand('brake', 0), hand('b', 1));
fly('A both', ...both('a', 1), { secs: 5 });
fly('A right', hand('brake', 0), hand('a', 1), { secs: 5 });
fly('C both .8', ...both('c', 0.8));
fly('C both 1', ...both('c', 1));
fly('C right .6', hand('brake', 0), hand('c', 0.6));
