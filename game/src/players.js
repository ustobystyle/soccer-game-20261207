// players.js — the twelve footballers: creation, running with stamina,
// collecting and dribbling the ball, and the three ball actions every
// player shares (pass, shoot, tackle). Human input and AI both drive
// players only by setting `moveX/moveY/sprint` and calling these action
// functions, so both sides play by exactly the same rules.

import { PITCH, PLAYER, BALL, FORMATION, KEEPER } from './config.js';
import { clamp, dist, norm, angleDiff, distToSegment, lerp } from './util.js';
import { ballSpeed } from './physics.js';

// ---------------------------------------------------------------------------
// Team geometry helpers
// ---------------------------------------------------------------------------

/** +1 if the team attacks towards x = length, -1 if towards x = 0. */
export function attackDir(team) {
  return team === 0 ? 1 : -1;
}

export function ownGoalX(team) {
  return team === 0 ? 0 : PITCH.len;
}

export function targetGoalX(team) {
  return team === 0 ? PITCH.len : 0;
}

/** Convert a formation fraction (from own goal) to pitch coordinates. */
export function formationToPitch(team, fx, fy) {
  const x = team === 0 ? fx * PITCH.len : PITCH.len - fx * PITCH.len;
  return { x, y: fy * PITCH.wid };
}

// ---------------------------------------------------------------------------
// Creation
// ---------------------------------------------------------------------------

export function createPlayers() {
  const players = [];
  for (let team = 0; team < 2; team++) {
    FORMATION.forEach((slot, index) => {
      const spot = formationToPitch(team, slot.kickoffFx, slot.fy);
      players.push({
        id: team * FORMATION.length + index,
        team,
        index,
        role: slot.role,
        number: slot.number,
        isKeeper: slot.role === 'GK',
        x: spot.x,
        y: spot.y,
        vx: 0,
        vy: 0,
        face: team === 0 ? 0 : Math.PI,
        moveX: 0, // desired direction, set each frame by input or AI
        moveY: 0,
        sprint: false,
        stamina: 1,
        exhausted: false,
        touchCooldown: 0,
        tackle: null, // { t, dx, dy } while lunging
        tackleCooldown: 0,
        recover: 0, // rooted after a missed tackle / being tackled
        dive: null, // keeper dive { t, dx, dy }
        anim: index * 0.7, // run-cycle phase
        supportSpot: null, // AI: where an off-ball runner is heading
        supportTimer: 0,
        thinkTimer: 0,
        holdTimer: 0, // keeper holding the ball
        reaction: 0, // keeper reaction countdown
        expectPass: 0,
      });
    });
  }
  return players;
}

export function teammates(world, p) {
  return world.players.filter((q) => q.team === p.team && q !== p);
}

export function opponents(world, p) {
  return world.players.filter((q) => q.team !== p.team);
}

// ---------------------------------------------------------------------------
// Movement and stamina
// ---------------------------------------------------------------------------

/** Top speed for a player right now, from stamina, sprint and the ball. */
export function topSpeed(world, p) {
  let speed = PLAYER.jog;
  if (p.stamina < 0.25) speed = lerp(PLAYER.tired, PLAYER.jog, p.stamina / 0.25);
  if (p.sprint && !p.exhausted) speed = PLAYER.sprint;
  if (world.ball.owner === p) speed *= PLAYER.dribble;
  if (p.isKeeper) speed = Math.max(speed, 140);
  return speed;
}

export function updatePlayerMotion(world, p, dt) {
  p.touchCooldown = Math.max(0, p.touchCooldown - dt);
  p.tackleCooldown = Math.max(0, p.tackleCooldown - dt);

  let targetVx = 0;
  let targetVy = 0;
  let accel = PLAYER.accel;

  if (p.recover > 0) {
    p.recover -= dt; // rooted: a mistimed tackle costs time
    accel = 4;
  } else if (p.tackle) {
    const t = p.tackle.t / PLAYER.lungeTime;
    targetVx = p.tackle.dx * PLAYER.lungeSpeed * (0.4 + 0.6 * t);
    targetVy = p.tackle.dy * PLAYER.lungeSpeed * (0.4 + 0.6 * t);
    accel = 30;
    p.tackle.t -= dt;
    if (p.tackle.t <= 0) {
      p.tackle = null;
      p.recover = PLAYER.missRoot; // it did not win the ball
    }
  } else if (p.dive) {
    targetVx = p.dive.dx * KEEPER.diveSpeed;
    targetVy = p.dive.dy * KEEPER.diveSpeed;
    accel = 25;
    p.dive.t -= dt;
    if (p.dive.t <= 0) {
      p.dive = null;
      p.recover = 0.35; // getting up
    }
  } else {
    const m = Math.min(1, Math.hypot(p.moveX, p.moveY));
    const dir = norm(p.moveX, p.moveY);
    const speed = topSpeed(world, p) * m;
    targetVx = dir.x * speed;
    targetVy = dir.y * speed;
  }

  const k = Math.min(1, accel * dt);
  p.vx += (targetVx - p.vx) * k;
  p.vy += (targetVy - p.vy) * k;

  updateStamina(p, dt);

  p.x += p.vx * dt;
  p.y += p.vy * dt;
  p.x = clamp(p.x, -PITCH.netDepth + 6, PITCH.len + PITCH.netDepth - 6);
  p.y = clamp(p.y, -14, PITCH.wid + 14);

  // Face where we are running (slowly, so turning with the ball costs time).
  const speedNow = Math.hypot(p.vx, p.vy);
  if (speedNow > 12 && !p.dive) {
    const want = Math.atan2(p.vy, p.vx);
    p.face += angleDiff(p.face, want) * Math.min(1, PLAYER.turn * dt);
  }
  p.anim += speedNow * dt * 0.075;
}

function updateStamina(p, dt) {
  const speedNow = Math.hypot(p.vx, p.vy);
  const sprinting = p.sprint && !p.exhausted && speedNow > PLAYER.jog * 1.05;
  if (sprinting) p.stamina -= PLAYER.sprintDrain * dt;
  else if (speedNow > 30) p.stamina += PLAYER.jogRegen * dt;
  else p.stamina += PLAYER.restRegen * dt;
  p.stamina = clamp(p.stamina, 0, 1);
  if (p.stamina < PLAYER.exhaustedAt) p.exhausted = true;
  if (p.exhausted && p.stamina > PLAYER.recoveredAt) p.exhausted = false;
}

/** Push overlapping players apart so they never stack on one spot. */
export function separatePlayers(world) {
  const minD = PLAYER.radius * 1.7;
  const ps = world.players;
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i];
      const b = ps[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d < minD && d > 0.01) {
        const push = (minD - d) / 2;
        a.x -= (dx / d) * push;
        a.y -= (dy / d) * push;
        b.x += (dx / d) * push;
        b.y += (dy / d) * push;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Ball contact: collecting, dribbling, blocking, tackles
// ---------------------------------------------------------------------------

/** Keep a dribbled ball at its owner's feet, nudged by the run cycle. */
export function dribbleBall(world) {
  const ball = world.ball;
  const p = ball.owner;
  if (!p) return;
  const moving = Math.hypot(p.vx, p.vy);
  const gap = PLAYER.dribbleGap + (moving > 40 ? Math.sin(p.anim * 2) * 3 : 0);
  ball.x = p.x + Math.cos(p.face) * gap;
  ball.y = p.y + Math.sin(p.face) * gap + 2;
  ball.z = 0;
  ball.vx = p.vx;
  ball.vy = p.vy;
  ball.vz = 0;
  ball.spin += moving * 0.002;
}

/**
 * Let the nearest free player collect a loose ball, block a fast one, and
 * resolve any tackles in progress. `canCollect(p)` lets world.js stop the
 * defending side from touching the ball during restarts.
 */
export function resolveBallContact(world, canCollect) {
  const ball = world.ball;
  if (ball.inNet) return;

  // Tackles: a lunge that reaches the ball knocks it off the owner.
  for (const p of world.players) {
    if (!p.tackle || !ball.owner || ball.owner.team === p.team || ball.owner.isKeeper) continue;
    if (dist(p, ball) < PLAYER.lungeReach) {
      const victim = ball.owner;
      ball.owner = null;
      ball.lastTouch = p;
      ball.vx = p.tackle.dx * 170 + victim.vx * 0.2;
      ball.vy = p.tackle.dy * 170 + victim.vy * 0.2;
      victim.recover = 0.45;
      victim.touchCooldown = 0.5;
      p.tackle = null; // a clean tackle: no recovery penalty
      p.tackleCooldown = 0.4;
      world.stats[p.team].tackles++;
      world.emit({ type: 'tackle', team: p.team, x: ball.x, y: ball.y });
    }
  }

  if (ball.owner || ball.z > 16) return;

  let best = null;
  let bestD = Infinity;
  const fast = ballSpeed(ball);
  for (const p of world.players) {
    if (p.touchCooldown > 0 || p.recover > 0.2 || !canCollect(p)) continue;
    if (p.isKeeper && fast > 300) continue; // keepers save in ai.js
    const d = dist(p, ball);
    const reach = PLAYER.collectR + (p.tackle ? 4 : 0);
    if (d < reach && d < bestD) {
      best = p;
      bestD = d;
    }
  }
  if (!best) return;

  if (fast > BALL.trapOver) {
    // Too hot to trap: it cannons off the player.
    ball.vx = -ball.vx * 0.3 + (world.rng.next() - 0.5) * 160;
    ball.vy = -ball.vy * 0.3 + (world.rng.next() - 0.5) * 160;
    ball.vz = 90;
    ball.lastTouch = best;
    best.touchCooldown = 0.35;
    world.emit({ type: 'block', x: ball.x, y: ball.y });
    return;
  }
  giveBall(world, best);
}

export function giveBall(world, p) {
  const ball = world.ball;
  const prev = ball.lastTouch;
  ball.owner = p;
  ball.lastTouch = p;
  p.tackle = null;
  if (world.pendingPass) {
    // A completed pass counts only when a teammate (not the passer)
    // collects it.
    if (world.pendingPass.from.team === p.team && world.pendingPass.from !== p) {
      world.stats[p.team].passesCompleted++;
    }
    world.pendingPass = null;
  }
  world.emit({ type: 'trap', player: p, turnover: !prev || prev.team !== p.team });
}

// ---------------------------------------------------------------------------
// Actions: pass, shoot, tackle
// ---------------------------------------------------------------------------

/** Release the ball from its owner with a velocity. */
function releaseBall(world, p, vx, vy, vz) {
  const ball = world.ball;
  ball.owner = null;
  ball.lastTouch = p;
  ball.vx = vx;
  ball.vy = vy;
  ball.vz = vz;
  ball.z = vz > 0 ? 1 : 0;
  p.touchCooldown = PLAYER.touchWait;
}

/**
 * Pick the best teammate to pass to roughly along (dirX, dirY).
 * Scores: on-target angle, how open the receiver is, forward progress, a
 * clear passing lane. Returns { player, x, y } with a led target point so
 * the ball travels ahead of a running receiver, or null.
 */
export function findPassTarget(world, p, dirX, dirY, minCos = 0.35) {
  const dir = norm(dirX, dirY);
  const hasDir = dir.x !== 0 || dir.y !== 0;
  const opps = opponents(world, p);
  let best = null;
  let bestScore = -Infinity;
  for (const mate of teammates(world, p)) {
    const d = dist(p, mate);
    if (d < 40 || d > 620) continue;
    // Lead the receiver: aim where they will be when the ball arrives.
    const travel = d / 420;
    const lead = {
      x: clamp(mate.x + mate.vx * travel * 0.9, 8, PITCH.len - 8),
      y: clamp(mate.y + mate.vy * travel * 0.9, 8, PITCH.wid - 8),
    };
    const to = norm(lead.x - p.x, lead.y - p.y);
    const cos = hasDir ? to.x * dir.x + to.y * dir.y : 0.6;
    if (cos < minCos) continue;
    let openness = 140;
    let lane = 999;
    for (const o of opps) {
      openness = Math.min(openness, dist(o, lead));
      lane = Math.min(lane, distToSegment(o, p, lead));
    }
    const progress = ((lead.x - p.x) * attackDir(p.team)) / 300;
    let score = cos * 1.2 + (openness / 140) * 0.9 + progress * 0.45 - Math.abs(d - 230) / 700;
    if (lane < 20) score -= 1.1;
    if (mate.isKeeper) score -= 0.9;
    if (score > bestScore) {
      bestScore = score;
      best = { player: mate, x: lead.x, y: lead.y, score };
    }
  }
  return best;
}

/** Strike a pass to a pitch point; long passes are lofted. */
export function kickPass(world, p, tx, ty, receiver = null) {
  const d = Math.hypot(tx - p.x, ty - p.y);
  const dir = norm(tx - p.x, ty - p.y);
  let speed;
  let lift = 0;
  if (d > BALL.loftOver) {
    lift = 150 + d * 0.12;
    speed = clamp(d * 1.05 + 40, BALL.passMin, BALL.passMax);
  } else {
    // Rolling ball with exponential friction: distance d, arriving at v_r
    // needs a launch speed of k*d + v_r.
    speed = clamp(BALL.rollDrag * d + BALL.passArrive, BALL.passMin, BALL.passMax);
  }
  p.face = Math.atan2(dir.y, dir.x);
  releaseBall(world, p, dir.x * speed, dir.y * speed, lift);
  world.stats[p.team].passes++;
  world.pendingPass = { from: p, to: receiver, x: tx, y: ty, t: 0 };
  if (receiver) receiver.expectPass = 1.2;
  world.emit({ type: 'kick', power: Math.min(1, speed / 700), kind: 'pass', team: p.team });
}

/**
 * Shoot at a point on the goal line. `power` 0..1 comes from how long the
 * shot button was held: more power = faster and higher, but less accurate.
 */
export function kickShot(world, p, power, aimX, aimY) {
  const base = Math.atan2(aimY - p.y, aimX - p.x);
  const spread = lerp(BALL.errMin, BALL.errMax, power * power);
  const angle = base + (world.rng.next() * 2 - 1) * spread;
  const speed = lerp(BALL.shotMin, BALL.shotMax, power);
  const lift = lerp(BALL.liftMin, BALL.liftMax, power) * (0.85 + world.rng.next() * 0.3);
  p.face = angle;
  releaseBall(world, p, Math.cos(angle) * speed, Math.sin(angle) * speed, lift);
  world.stats[p.team].shots++;
  world.pendingPass = null;
  world.lastShot = { team: p.team, player: p, power, t: world.time };
  world.emit({ type: 'kick', power: 0.5 + power * 0.5, kind: 'shot', team: p.team });
  world.emit({ type: 'shot', team: p.team, power });
}

/** Default aim point for a shot: the far side of the goal from the keeper. */
export function shotAimPoint(world, p, verticalBias = 0) {
  const gx = targetGoalX(p.team);
  const keeper = world.players.find((q) => q.isKeeper && q.team !== p.team);
  const cy = PITCH.wid / 2;
  let side = verticalBias !== 0 ? Math.sign(verticalBias) : keeper && keeper.y > cy ? -1 : 1;
  if (verticalBias === 0 && keeper && Math.abs(keeper.y - cy) < 6) side = p.y < cy ? 1 : -1;
  return { x: gx, y: cy + side * (PITCH.goalHalf - 16) };
}

export function startTackle(world, p, dirX, dirY) {
  if (p.tackle || p.recover > 0 || p.tackleCooldown > 0 || world.ball.owner === p) return false;
  const dir = norm(dirX, dirY);
  if (dir.x === 0 && dir.y === 0) return false;
  p.tackle = { t: PLAYER.lungeTime, dx: dir.x, dy: dir.y };
  p.tackleCooldown = PLAYER.lungeWait;
  p.face = Math.atan2(dir.y, dir.x);
  world.emit({ type: 'lunge', x: p.x, y: p.y });
  return true;
}
