// fx.js — screen shake, goal confetti and floating callouts.
//
// Effects are purely visual: they read match events (goal, post, save,
// tackle) and decay on their own. The renderer asks for the current
// shake offset and draws the confetti; nothing here touches the match.

import { createRng } from './util.js';

const CONFETTI_COLORS = ['#ffd84a', '#e8412c', '#2f74ff', '#ffffff', '#7be495', '#ff8fd1'];

export function createFx(seed = 1) {
  return {
    rng: createRng(seed * 7919 + 13),
    shake: 0, // current shake magnitude in canvas pixels
    confetti: [], // { x, y, vx, vy, rot, vr, color, size, life }
    callouts: [], // { x, y, text, t, color } floating labels
  };
}

function addShake(fx, amount) {
  fx.shake = Math.min(14, fx.shake + amount);
}

function burstConfetti(fx, x, y, n) {
  for (let i = 0; i < n; i++) {
    const a = fx.rng.next() * Math.PI * 2;
    const sp = 120 + fx.rng.next() * 420;
    fx.confetti.push({
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - 260,
      rot: fx.rng.next() * Math.PI * 2,
      vr: (fx.rng.next() - 0.5) * 14,
      color: CONFETTI_COLORS[Math.floor(fx.rng.next() * CONFETTI_COLORS.length)],
      size: 4 + fx.rng.next() * 5,
      life: 1.6 + fx.rng.next() * 1.2,
    });
  }
}

/** Turn one match event into a visual effect. */
export function fxForEvent(fx, world, e) {
  switch (e.type) {
    case 'goalScored': {
      // Confetti rains from the top of the screen over the goal that was scored in.
      const gx = e.team === 0 ? 1160 : 120;
      burstConfetti(fx, gx, 120, 130);
      burstConfetti(fx, 640, 90, 60);
      addShake(fx, 9);
      break;
    }
    case 'post':
      addShake(fx, 5);
      break;
    case 'save':
      addShake(fx, 3);
      break;
    case 'tackle':
      addShake(fx, 2);
      break;
    case 'shot':
      // A shot gets a small callout near the top of the screen for a beat.
      // The exact shooter is not needed: the banner is about the moment.
      fx.callouts.push({ x: 640, y: 130, text: 'SHOT!', t: 0.8, color: '#ffd84a' });
      break;
    default:
      break;
  }
}

/** Advance confetti and shake by dt seconds. */
export function updateFx(fx, dt) {
  fx.shake = Math.max(0, fx.shake - dt * 26);
  for (const c of fx.confetti) {
    c.vy += 520 * dt; // confetti flutters down
    c.vx *= 1 - 0.6 * dt;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.rot += c.vr * dt;
    c.life -= dt;
  }
  fx.confetti = fx.confetti.filter((c) => c.life > 0 && c.y < 820);
  for (const c of fx.callouts) c.t -= dt;
  fx.callouts = fx.callouts.filter((c) => c.t > 0);
}

/** Current random shake offset, applied by the renderer. */
export function shakeOffset(fx) {
  if (fx.shake <= 0.2) return { x: 0, y: 0 };
  const s = fx.shake;
  return {
    x: (Math.random() * 2 - 1) * s * 0.5,
    y: (Math.random() * 2 - 1) * s * 0.5,
  };
}
