// Wind noise and vario tones.
import { clamp, lerp } from './util.js';
import { S } from './physics.js';

let ctx, windGain, band, wait = 0;
export const sound = { muted: false };

// Browsers only allow audio after a touch or key press.
export function wake() {
  try {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
      band = ctx.createBiquadFilter(); band.type = 'bandpass'; band.Q.value = 0.6;
      windGain = ctx.createGain(); windGain.gain.value = 0;
      src.connect(band).connect(windGain).connect(ctx.destination); src.start();
    }
    if (ctx.state === 'suspended') ctx.resume();
  } catch {}
}
export const sleep = () => ctx?.suspend();

function beep(freq, len, vol) {
  if (!ctx || sound.muted) return;
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.008);
  g.gain.setValueAtTime(vol, t + len - 0.02); g.gain.linearRampToValueAtTime(0, t + len);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + len);
}
export const thud = hard => beep(hard ? 70 : 110, hard ? 0.35 : 0.15, 0.3);

export function updateSound(dt, running) {
  if (!ctx) return;
  const on = running && S.state === 'fly' && !sound.muted;
  // A folded wing flutters audibly.
  const flap = 0.12 * Math.max(S.front, S.bst * 0.6, S.canopy * 0.8, S.col ? S.col.a : 0, (S.pull.ear[0] + S.pull.ear[1]) * 0.3) * (0.6 + 0.4 * Math.sin(S.time * 55));
  windGain.gain.setTargetAtTime(on ? clamp((S.v - 4) / 60, 0.02, 0.32) + flap : 0, ctx.currentTime, flap ? 0.02 : 0.15);
  band.frequency.setTargetAtTime(260 + S.v * 48, ctx.currentTime, 0.2);
  if (!on || (wait -= dt) > 0) return;
  if (S.vario > 0.15) {
    const len = lerp(0.32, 0.09, clamp(S.vario / 5, 0, 1)); beep(560 + S.vario * 150, len * 0.75, 0.1); wait = len * 1.6;
  } else if (S.vario < -3) { beep(230, 0.35, 0.07); wait = 0.5; }
  else wait = 0.05;
}
