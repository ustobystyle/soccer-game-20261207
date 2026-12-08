// physics.js — the ball: rolling friction, flight and bounce, goal
// posts, crossbar, nets, and detecting goals and balls going out of play.
//
// The ball is 2.5D: (x, y) on the pitch plus a height z. Rolling balls
// slow down exponentially; airborne balls fall under gravity and bounce.
// When a player owns the ball (dribbling) the ball is placed at their feet
// by players.js and this file only keeps the trail up to date.

import { PITCH, BALL } from './config.js';
import { len } from './util.js';

const TRAIL = 12;

export function createBall() {
  return {
    x: PITCH.len / 2,
    y: PITCH.wid / 2,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    owner: null, // player currently dribbling the ball
    lastTouch: null, // last player to touch it (decides restarts)
    spin: 0, // visual rotation of the patches
    inNet: null, // 'left' | 'right' once a goal has gone in
    trail: [], // recent positions, newest last, for the motion streak
  };
}

/** Put the ball dead still at (x, y). */
export function placeBall(ball, x, y) {
  ball.x = x;
  ball.y = y;
  ball.z = 0;
  ball.vx = ball.vy = ball.vz = 0;
  ball.owner = null;
  ball.inNet = null;
  ball.trail.length = 0;
}

export function ballSpeed(ball) {
  return len(ball.vx, ball.vy);
}

/** The four goal posts as points on the pitch. */
export function goalPosts() {
  const top = PITCH.wid / 2 - PITCH.goalHalf;
  const bottom = PITCH.wid / 2 + PITCH.goalHalf;
  return [
    { x: 0, y: top },
    { x: 0, y: bottom },
    { x: PITCH.len, y: top },
    { x: PITCH.len, y: bottom },
  ];
}

/**
 * Advance a loose ball by dt seconds. Calls world.emit() for 'post',
 * 'goal' and 'out' events; the match rules in world.js react to them.
 */
export function updateBall(world, dt) {
  const ball = world.ball;
  ball.trail.push({ x: ball.x, y: ball.y, z: ball.z });
  if (ball.trail.length > TRAIL) ball.trail.shift();

  if (ball.owner) return; // dribbled: players.js positions it

  const prevX = ball.x;

  // Height: gravity and bounce.
  if (ball.z > 0 || ball.vz !== 0) {
    ball.vz -= BALL.gravity * dt;
    ball.z += ball.vz * dt;
    if (ball.z <= 0) {
      ball.z = 0;
      if (ball.vz < -70) {
        ball.vz = -ball.vz * BALL.bounce;
        world.emit({ type: 'bounce' });
      } else {
        ball.vz = 0;
      }
    }
  }

  // Ground speed: air drag when flying, rolling friction on the grass.
  // A ball that has nearly stopped on the ground is put to rest so it
  // does not creep forever.
  const drag = ball.z > 0.5 ? BALL.airDrag : BALL.rollDrag;
  const k = Math.exp(-drag * dt);
  ball.vx *= k;
  ball.vy *= k;
  if (ball.z === 0 && ball.vz === 0 && ballSpeed(ball) < 5) {
    ball.vx = ball.vy = 0;
  }

  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.spin += ballSpeed(ball) * dt * 0.08;

  if (ball.inNet) {
    keepInNet(world, ball);
    return;
  }

  hitPosts(world, ball);
  checkGoalLines(world, ball, prevX);
  checkTouchlines(world, ball);
}

function hitPosts(world, ball) {
  if (ball.z > PITCH.barHeight) return;
  const r = BALL.postR + BALL.radius;
  for (const post of goalPosts()) {
    const dx = ball.x - post.x;
    const dy = ball.y - post.y;
    const d = Math.hypot(dx, dy);
    if (d < r && d > 0.001) {
      const nx = dx / d;
      const ny = dy / d;
      const vn = ball.vx * nx + ball.vy * ny;
      if (vn < 0) {
        // Reflect the normal component, keep most of the tangential.
        ball.vx -= 1.65 * vn * nx;
        ball.vy -= 1.65 * vn * ny;
        ball.x = post.x + nx * r;
        ball.y = post.y + ny * r;
        world.emit({ type: 'post', strength: Math.abs(vn) });
      }
    }
  }
}

function checkGoalLines(world, ball, prevX) {
  const inMouth = Math.abs(ball.y - PITCH.wid / 2) < PITCH.goalHalf - 2;
  const sides = [
    { side: 'left', crossed: prevX >= 0 && ball.x < 0, lineX: 0 },
    { side: 'right', crossed: prevX <= PITCH.len && ball.x > PITCH.len, lineX: PITCH.len },
  ];
  for (const s of sides) {
    if (!s.crossed) continue;
    const bar = PITCH.barHeight;
    if (inMouth && ball.z < bar - 3) {
      ball.inNet = s.side;
      world.emit({ type: 'goal', side: s.side });
      return;
    }
    if (inMouth && ball.z < bar + 6) {
      // Crossbar! Knock it back into play and downwards.
      ball.x = s.lineX + (s.side === 'left' ? 2 : -2);
      ball.vx = -ball.vx * 0.45;
      ball.vz = -Math.abs(ball.vz) * 0.4 - 40;
      world.emit({ type: 'post', strength: 400 });
      return;
    }
    world.emit({ type: 'out', kind: 'goalline', side: s.side, x: s.lineX, y: ball.y });
    return;
  }
}

function checkTouchlines(world, ball) {
  if (ball.y < -BALL.radius || ball.y > PITCH.wid + BALL.radius) {
    world.emit({
      type: 'out',
      kind: 'touch',
      x: Math.min(Math.max(ball.x, 6), PITCH.len - 6),
      y: ball.y < 0 ? 0 : PITCH.wid,
    });
  }
}

/** Once in the net the ball rattles around inside it and cannot escape. */
function keepInNet(world, ball) {
  const back = ball.inNet === 'left' ? -PITCH.netDepth + BALL.radius : PITCH.len + PITCH.netDepth - BALL.radius;
  const top = PITCH.wid / 2 - PITCH.goalHalf + BALL.radius;
  const bottom = PITCH.wid / 2 + PITCH.goalHalf - BALL.radius;
  if ((ball.inNet === 'left' && ball.x < back) || (ball.inNet === 'right' && ball.x > back)) {
    world.netBulge = { side: ball.inNet, y: ball.y, z: ball.z, t: 0.6, strength: Math.min(1, Math.abs(ball.vx) / 600) };
    ball.x = back;
    ball.vx = -ball.vx * 0.04;
    ball.vy *= 0.5;
  }
  // Nor back out through the mouth.
  if (ball.inNet === 'left' && ball.x > -BALL.radius) {
    ball.x = -BALL.radius;
    ball.vx = Math.min(0, ball.vx);
  }
  if (ball.inNet === 'right' && ball.x < PITCH.len + BALL.radius) {
    ball.x = PITCH.len + BALL.radius;
    ball.vx = Math.max(0, ball.vx);
  }
  if (ball.y < top) {
    ball.y = top;
    ball.vy = Math.abs(ball.vy) * 0.3;
  }
  if (ball.y > bottom) {
    ball.y = bottom;
    ball.vy = -Math.abs(ball.vy) * 0.3;
  }
  if (ball.z > PITCH.barHeight - 4) {
    ball.z = PITCH.barHeight - 4;
    ball.vz = -Math.abs(ball.vz) * 0.3;
  }
}
