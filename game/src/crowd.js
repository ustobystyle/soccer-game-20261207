// crowd.js — the stadium: stands around the pitch and the fans in them.
//
// Fans are precomputed seat dots with a home/away colour mix. They bob
// gently all match; when excitement is high (a goal, a shot, the ball
// near a goal) the home or away end jumps and waves. No images: every
// fan is a small circle, drawn from the same seeded layout each frame so
// the stands look identical between runs.

import { VIEW, PITCH, COLORS } from './config.js';
import { createRng } from './util.js';

const HOME_C = ['#e8412c', '#ffffff', '#ffd84a', '#ff9d8a'];
const AWAY_C = ['#2f74ff', '#ffffff', '#9dc2ff', '#ffd84a'];

function buildFans(seed, count, x0, x1, y0, y1, palette) {
  const rng = createRng(seed);
  const fans = [];
  for (let i = 0; i < count; i++) {
    fans.push({
      x: x0 + rng.next() * (x1 - x0),
      y: y0 + rng.next() * (y1 - y0),
      r: 2.4 + rng.next() * 2.2,
      color: palette[Math.floor(rng.next() * palette.length)],
      phase: rng.next() * Math.PI * 2,
      speed: 1.6 + rng.next() * 2.4,
    });
  }
  return fans;
}

export function createCrowd() {
  const ox = VIEW.ox;
  const oy = VIEW.oy;
  // Top and bottom stands, split into a home half and an away half.
  const mid = ox + PITCH.len / 2;
  return {
    topHome: buildFans(11, 620, ox + 30, mid - 10, 18, 108, HOME_C),
    topAway: buildFans(23, 620, mid + 10, ox + PITCH.len - 30, 18, 108, AWAY_C),
    botHome: buildFans(37, 620, ox + 30, mid - 10, oy + PITCH.wid + 42, oy + PITCH.wid + 132, HOME_C),
    botAway: buildFans(51, 620, mid + 10, ox + PITCH.len - 30, oy + PITCH.wid + 42, oy + PITCH.wid + 132, AWAY_C),
  };
}

function drawStand(c, x, y, w, h) {
  c.fillStyle = COLORS.standA;
  c.fillRect(x, y, w, h);
  c.fillStyle = COLORS.standB;
  c.fillRect(x, y, w, 10);
  // Gangways: darker vertical strips every so often.
  c.fillStyle = 'rgba(0,0,0,0.25)';
  for (let gx = x + 90; gx < x + w - 40; gx += 170) c.fillRect(gx, y, 16, h);
}

function drawFans(c, fans, time, excitement, jump) {
  for (const f of fans) {
    const bob = Math.sin(time * f.speed + f.phase) * (1.2 + excitement * 2.4);
    const lift = jump ? Math.max(0, Math.sin(time * 7 + f.phase)) * 9 * excitement : 0;
    c.fillStyle = f.color;
    c.beginPath();
    c.arc(f.x, f.y + bob - lift, f.r, 0, Math.PI * 2);
    c.fill();
  }
}

/**
 * Draw the stands and fans. `time` is the match clock for the bob phase;
 * `excitement` 0..1 drives how high they jump. The goal-scoring end
 * jumps hardest right after a goal.
 */
export function drawCrowd(c, crowd, world, time) {
  const ox = VIEW.ox;
  const oy = VIEW.oy;
  const L = PITCH.len;
  const W = PITCH.wid;
  drawStand(c, 60, 8, L + 120, 112);
  drawStand(c, 60, oy + W + 32, L + 120, 112);

  // (No team labels down here: the bottom stand is only a sliver above
  // the controls strip, and labels there would collide with it. The
  // scoreboard already names both teams.)
  const ex = world.excitement;
  const goalSide = world.lastGoal ? world.lastGoal.team : -1;
  const jumping = world.phase === 'goal' || ex > 0.75;
  drawFans(c, crowd.topHome, time, ex, jumping && goalSide === 0);
  drawFans(c, crowd.topAway, time, ex, jumping && goalSide === 1);
  drawFans(c, crowd.botHome, time, ex, jumping && goalSide === 0);
  drawFans(c, crowd.botAway, time, ex, jumping && goalSide === 1);
}
