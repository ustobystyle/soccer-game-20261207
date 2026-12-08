// ai.js — team brains. Every player the human is not steering is driven
// here, for both teams:
//
//   * ball carrier   — shoot when in range, pass under pressure or into a
//                      runner, otherwise dribble at goal around defenders;
//   * in possession  — off-ball players make supporting runs to open space;
//   * out of possession — the nearest player presses and tackles, the next
//                      covers goal-side, the rest mark attackers;
//   * loose ball     — the player who can reach it first chases it;
//   * goalkeepers    — hold a line between ball and goal, dive at shots,
//                      catch or parry, then distribute.
//
// AI only ever sets moveX/moveY/sprint and calls the shared actions in
// players.js, so it plays by exactly the same rules as the human.

import { PITCH, FORMATION, AI, KEEPER, BALL, OPPONENT_SKILL } from './config.js';
import { clamp, dist, norm, distToSegment } from './util.js';
import { ballSpeed } from './physics.js';
import {
  attackDir,
  ownGoalX,
  targetGoalX,
  formationToPitch,
  findPassTarget,
  kickPass,
  kickShot,
  shotAimPoint,
  startTackle,
  giveBall,
  opponents,
} from './players.js';

/** Is this the AI side of a human-vs-AI match (which plays a bit softer)? */
function isSoftSide(world, team) {
  return world.humanTeam !== null && team !== world.humanTeam;
}

// ---------------------------------------------------------------------------
// Small steering helpers
// ---------------------------------------------------------------------------

/** Steer p towards (tx, ty), easing off as it arrives. */
function runTo(p, tx, ty, sprintOk = false) {
  const dx = tx - p.x;
  const dy = ty - p.y;
  const d = Math.hypot(dx, dy);
  if (d < 5) {
    p.moveX = p.moveY = 0;
    p.sprint = false;
    return;
  }
  const strength = Math.min(1, d / 40);
  p.moveX = (dx / d) * strength;
  p.moveY = (dy / d) * strength;
  p.sprint = sprintOk && d > 80 && !p.exhausted && p.stamina > AI.pressStamina;
}

/** Where the ball will be in t seconds if nobody touches it (rolling). */
function ballLater(ball, t) {
  if (ball.owner) return { x: ball.x + ball.vx * t, y: ball.y + ball.vy * t };
  const k = ball.z > 0.5 ? BALL.airDrag : BALL.rollDrag;
  const f = (1 - Math.exp(-k * t)) / k;
  return {
    x: clamp(ball.x + ball.vx * f, -10, PITCH.len + 10),
    y: clamp(ball.y + ball.vy * f, -10, PITCH.wid + 10),
  };
}

/** A point to run to that meets a moving ball. */
function meetBall(p, ball) {
  let t = 0;
  let spot = { x: ball.x, y: ball.y };
  for (let i = 0; i < 4; i++) {
    t = dist(p, spot) / 160;
    spot = ballLater(ball, Math.min(t, 1.6));
  }
  return spot;
}

/**
 * The player's current place in the team shape. The whole block slides
 * with the ball, pushes up when attacking and drops when defending.
 */
export function shapeSpot(world, p) {
  const slot = FORMATION[p.index];
  const ball = world.ball;
  const ballF = p.team === 0 ? ball.x / PITCH.len : 1 - ball.x / PITCH.len;
  const ballFy = ball.y / PITCH.wid;
  const attacking = world.possessionTeam === p.team;
  let fx = slot.fx * 0.8 + ballF * 0.45 - 0.12 + (attacking ? 0.1 : -0.04);
  fx = clamp(fx, 0.07, 0.9);
  const fy = slot.fy * 0.72 + ballFy * 0.28;
  return formationToPitch(p.team, fx, fy);
}

// ---------------------------------------------------------------------------
// Team update
// ---------------------------------------------------------------------------

/**
 * Drive every AI-controlled player on `team`. `controlled` is the player
 * the human steers (null for an all-AI team), which the AI leaves alone.
 */
export function updateTeamAI(world, team, controlled, dt) {
  const ball = world.ball;
  const players = world.players.filter((p) => p.team === team);
  const outfield = players.filter((p) => !p.isKeeper);
  const owner = ball.owner;

  for (const p of players) p.expectPass = Math.max(0, (p.expectPass || 0) - dt);

  // Pick special jobs for this frame.
  let chaser = null;
  let presser = null;
  let cover = null;
  if (!owner) {
    // Loose ball: the outfielder who can reach its near-future spot first.
    const chaseSpot = ballLater(ball, 0.5);
    chaser = nearestTo(outfield, chaseSpot, controlled);
    // If the human is already closer, the AI does not double up.
    if (controlled && chaser && dist(controlled, ball) < dist(chaser, ball) + 10) chaser = null;
  } else if (owner.team !== team) {
    const ranked = outfield
      .filter((p) => p !== controlled)
      .sort((a, b) => dist(a, owner) - dist(b, owner));
    presser = ranked[0] || null;
    cover = ranked[1] || null;
    if (controlled && presser && dist(controlled, owner) < 140) {
      // The human presses; the nearest AI teammate covers instead.
      cover = presser;
      presser = null;
    }
  }

  const marks = owner && owner.team !== team ? assignMarks(world, team, [presser, cover, controlled]) : new Map();

  for (const p of players) {
    if (p === controlled) continue;
    if (world.restart && world.restart.taker === p) continue; // world.js runs restarts
    if (p.isKeeper) {
      updateKeeper(world, p, dt);
      continue;
    }
    if (owner === p) {
      updateCarrier(world, p, dt);
    } else if (p.expectPass > 0 && !owner) {
      const spot = meetBall(p, ball);
      runTo(p, spot.x, spot.y, true);
    } else if (p === chaser) {
      const spot = meetBall(p, ball);
      runTo(p, spot.x, spot.y, true);
    } else if (p === presser) {
      pressCarrier(world, p, owner, dt);
    } else if (p === cover) {
      coverGoalSide(world, p, owner);
    } else if (marks.has(p)) {
      markOpponent(world, p, marks.get(p));
    } else if (owner && owner.team === team) {
      supportRun(world, p, dt);
    } else {
      const spot = shapeSpot(world, p);
      runTo(p, spot.x, spot.y, false);
    }
  }
}

function nearestTo(list, point, exclude) {
  let best = null;
  let bestD = Infinity;
  for (const p of list) {
    if (p === exclude) continue;
    const d = dist(p, point);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Out of possession
// ---------------------------------------------------------------------------

/** Close down the ball carrier and lunge in when close. */
function pressCarrier(world, p, owner, dt) {
  // Aim slightly goal-side of the carrier so we cut off the route to goal.
  const toGoal = norm(ownGoalX(p.team) - owner.x, PITCH.wid / 2 - owner.y);
  const tx = owner.x + toGoal.x * 10 + owner.vx * 0.15;
  const ty = owner.y + toGoal.y * 10 + owner.vy * 0.15;
  runTo(p, tx, ty, true);
  if (owner.isKeeper) return;
  const d = dist(p, world.ball);
  const rate = AI.tacklePerSec * (isSoftSide(world, p.team) ? OPPONENT_SKILL.tackleRate : 1);
  if (d < AI.tackleDist && world.rng.chance(rate * dt)) {
    const lead = { x: world.ball.x + owner.vx * 0.08, y: world.ball.y + owner.vy * 0.08 };
    startTackle(world, p, lead.x - p.x, lead.y - p.y);
  }
}

/** Sit between the carrier and our goal, a few metres off. */
function coverGoalSide(world, p, owner) {
  const gx = ownGoalX(p.team);
  const toGoal = norm(gx - owner.x, PITCH.wid / 2 - owner.y);
  runTo(p, owner.x + toGoal.x * 85, owner.y + toGoal.y * 85, false);
}

/** Greedy man-marking: the most dangerous attackers get the nearest defenders. */
function assignMarks(world, team, busy) {
  const jobs = new Map();
  const defenders = world.players.filter((p) => p.team === team && !p.isKeeper && !busy.includes(p));
  const gx = ownGoalX(team);
  const attackers = world.players
    .filter((p) => p.team !== team && !p.isKeeper && p !== world.ball.owner)
    .sort((a, b) => Math.abs(a.x - gx) - Math.abs(b.x - gx));
  const free = new Set(defenders);
  for (const a of attackers) {
    let best = null;
    let bestD = Infinity;
    for (const d of free) {
      const dd = dist(d, a);
      if (dd < bestD) {
        bestD = dd;
        best = d;
      }
    }
    if (!best) break;
    free.delete(best);
    jobs.set(best, a);
  }
  return jobs;
}

function markOpponent(world, p, target) {
  const gx = ownGoalX(p.team);
  const toGoal = norm(gx - target.x, PITCH.wid / 2 - target.y);
  const markX = target.x + toGoal.x * AI.markGap;
  const markY = target.y + toGoal.y * AI.markGap;
  // Stay roughly in zone: drift towards the mark but not across the pitch.
  const home = shapeSpot(world, p);
  const far = Math.hypot(markX - home.x, markY - home.y) > 240;
  const tx = far ? home.x * 0.65 + markX * 0.35 : markX;
  const ty = far ? home.y * 0.65 + markY * 0.35 : markY;
  runTo(p, tx, ty, !far && dist(p, target) > 90);
}

// ---------------------------------------------------------------------------
// In possession
// ---------------------------------------------------------------------------

/** Off-ball runner: every so often pick the most open useful spot nearby. */
function supportRun(world, p, dt) {
  p.supportTimer -= dt;
  if (!p.supportSpot || p.supportTimer <= 0) {
    p.supportTimer = AI.supportEvery + world.rng.next() * 0.3;
    p.supportSpot = pickSupportSpot(world, p);
  }
  const far = dist(p, p.supportSpot) > 70;
  runTo(p, p.supportSpot.x, p.supportSpot.y, far && p.role !== 'DEF');
}

function pickSupportSpot(world, p) {
  const home = shapeSpot(world, p);
  const dir = attackDir(p.team);
  const carrier = world.ball.owner;
  const opps = opponents(world, p);
  const mates = world.players.filter((q) => q.team === p.team && q !== p);
  const offsets = [
    [0, 0],
    [70, 0],
    [130, -70],
    [130, 70],
    [40, -90],
    [40, 90],
    [-40, -50],
    [-40, 50],
  ];
  if (p.role === 'FWD') offsets.push([200, 0], [190, -40], [190, 40]); // runs in behind
  let best = home;
  let bestScore = -Infinity;
  for (const [ox, oy] of offsets) {
    const spot = {
      x: clamp(home.x + ox * dir, 30, PITCH.len - 30),
      y: clamp(home.y + oy, 30, PITCH.wid - 30),
    };
    let open = 130;
    let lane = 999;
    for (const o of opps) {
      open = Math.min(open, dist(o, spot));
      if (carrier) lane = Math.min(lane, distToSegment(o, carrier, spot));
    }
    let crowd = 0;
    for (const m of mates) if (dist(m, spot) < 75) crowd += 1;
    const progress = ((spot.x - (carrier ? carrier.x : p.x)) * dir) / 400;
    let score = open / 130 + progress * 0.5 - crowd * 0.5 - Math.hypot(ox, oy) / 600;
    if (lane < 22) score -= 0.6;
    if (carrier && dist(carrier, spot) < 70) score -= 0.8;
    score += world.rng.next() * 0.15; // a little variety in the runs
    if (score > bestScore) {
      bestScore = score;
      best = spot;
    }
  }
  return best;
}

/** AI ball carrier: shoot, pass or dribble. */
function updateCarrier(world, p, dt) {
  const dir = attackDir(p.team);
  const gx = targetGoalX(p.team);
  const goal = { x: gx, y: PITCH.wid / 2 };
  const dGoal = dist(p, goal);
  const opps = opponents(world, p);
  let pressure = 999;
  for (const o of opps) if (!o.isKeeper) pressure = Math.min(pressure, dist(o, p));

  p.thinkTimer -= dt;
  if (p.thinkTimer <= 0) {
    p.thinkTimer = AI.thinkEvery + world.rng.next() * 0.08;
    const facingGoal = (gx - p.x) * dir > 0;

    // 1. Shoot when in range and the lane to goal is not blocked.
    const goodAngle = Math.abs(p.y - PITCH.wid / 2) < 170 || dGoal < 120;
    if (facingGoal && goodAngle && dGoal < AI.longDist) {
      const aim = shotAimPoint(world, p);
      let blocked = false;
      for (const o of opps) if (!o.isKeeper && distToSegment(o, p, aim) < 14) blocked = true;
      const inRange = dGoal < AI.shootDist * (isSoftSide(world, p.team) ? OPPONENT_SKILL.shootDist : 1);
      const forceShot = isSoftSide(world, p.team) ? OPPONENT_SKILL.wildShots : 1;
      if ((inRange && !blocked) || (inRange && world.rng.chance(0.08 * forceShot)) || (!blocked && world.rng.chance(0.03 * forceShot))) {
        const power = clamp(0.3 + dGoal / 520, 0.35, 0.95);
        kickShot(world, p, power, aim.x, aim.y);
        return;
      }
    }

    // 2. Pass: under pressure take the safest option, otherwise look for a
    //    penetrating ball to a runner.
    const forward = findPassTarget(world, p, dir, 0, 0.2);
    const anyPass = findPassTarget(world, p, dir, 0, -0.7);
    if (pressure < 44 && anyPass && anyPass.score > 0.3) {
      kickPass(world, p, anyPass.x, anyPass.y, anyPass.player);
      return;
    }
    const vision = isSoftSide(world, p.team) ? OPPONENT_SKILL.passSight : 1;
    if (forward && forward.score > 1.45 && world.rng.chance(0.3 * vision)) {
      kickPass(world, p, forward.x, forward.y, forward.player);
      return;
    }
    if (forward && forward.score > 1.0 && world.rng.chance(0.07)) {
      kickPass(world, p, forward.x, forward.y, forward.player);
      return;
    }
  }

  // 3. Dribble at goal, steering around defenders and away from the lines.
  let wantX = (gx - p.x) * 0.6;
  let wantY = (goal.y - p.y) * 0.5;
  const w = norm(wantX, wantY);
  wantX = w.x;
  wantY = w.y;
  let ahead = false;
  for (const o of opps) {
    const dx = p.x - o.x;
    const dy = p.y - o.y;
    const d = Math.hypot(dx, dy);
    if (d < 110 && d > 0.1) {
      const inFront = (o.x - p.x) * dir > -10;
      if (inFront) ahead = ahead || d < 75;
      const push = (110 - d) / 110;
      // Sidestep: mostly sideways, a little backwards.
      wantY += (dy / d) * push * 1.6;
      wantX += (dx / d) * push * (inFront ? 0.5 : 0.2);
    }
  }
  if (p.y < 50) wantY += (50 - p.y) / 40;
  if (p.y > PITCH.wid - 50) wantY -= (p.y - (PITCH.wid - 50)) / 40;
  const m = norm(wantX, wantY);
  p.moveX = m.x;
  p.moveY = m.y;
  p.sprint = !ahead && p.stamina > (isSoftSide(world, p.team) ? OPPONENT_SKILL.carrierStamina : 0.45);
}

// ---------------------------------------------------------------------------
// Goalkeepers
// ---------------------------------------------------------------------------

function updateKeeper(world, p, dt) {
  const ball = world.ball;
  const dir = attackDir(p.team);
  const gx = ownGoalX(p.team);
  const cy = PITCH.wid / 2;

  // Holding the ball: wait a moment, then distribute.
  if (ball.owner === p) {
    p.moveX = p.moveY = 0;
    p.holdTimer += dt;
    if (p.holdTimer > KEEPER.holdFor) {
      p.holdTimer = 0;
      const pass = findPassTarget(world, p, dir, 0, -0.1);
      if (pass) kickPass(world, p, pass.x, pass.y, pass.player);
      else kickPass(world, p, gx + dir * 420, cy + (world.rng.next() - 0.5) * 300, null);
    }
    return;
  }
  p.holdTimer = 0;
  if (p.dive || p.recover > 0) return;

  // Is a shot coming at our goal?
  const lineX = gx + dir * KEEPER.lineOff;
  const toward = ball.vx * -dir; // positive when moving towards our goal
  if (!ball.owner && toward > 160) {
    const t = (lineX - ball.x) / ball.vx;
    const predY = ball.y + ball.vy * t;
    if (t > 0 && t < 1.3 && Math.abs(predY - cy) < PITCH.goalHalf + 30) {
      if (p.reaction <= 0) {
        p.reaction = KEEPER.reactMin + world.rng.next() * KEEPER.reactVar;
        if (isSoftSide(world, p.team)) p.reaction += OPPONENT_SKILL.keeperDelay;
      }
      p.reaction -= dt;
      if (p.reaction <= 0.0001) {
        const dy = predY - p.y;
        const dx = lineX - p.x;
        if (Math.abs(dy) > 14) {
          const d = norm(dx * 0.3, dy);
          p.dive = { t: Math.min(0.34, Math.max(0.08, (Math.abs(dy) - 6) / (KEEPER.diveSpeed * Math.abs(d.y)))), dx: d.x, dy: d.y };
          p.face = Math.atan2(d.y, d.x);
          world.emit({ type: 'dive', team: p.team });
        } else {
          runTo(p, lineX, predY, true);
        }
      } else {
        runTo(p, lineX, clamp(predY, cy - PITCH.goalHalf, cy + PITCH.goalHalf), true);
      }
      return;
    }
  }
  p.reaction = 0;

  // A loose ball in our box that we can reach first: rush out and claim it.
  const inBox = Math.abs(ball.x - gx) < 125 && Math.abs(ball.y - cy) < PITCH.boxHalf - 40;
  if (!ball.owner && inBox && ballSpeed(ball) < 260) {
    let nearest = true;
    for (const q of world.players) if (q !== p && dist(q, ball) < dist(p, ball) + 30) nearest = false;
    if (nearest) {
      runTo(p, ball.x, ball.y, true);
      return;
    }
  }

  // Otherwise: on the line between the ball and the goal centre.
  const dBall = Math.abs(ball.x - gx);
  const advance = clamp(((360 - dBall) / 360) * KEEPER.maxOut, 0, KEEPER.maxOut);
  const ty = cy + clamp((ball.y - cy) * 0.2, -PITCH.goalHalf * 0.55, PITCH.goalHalf * 0.55);
  const homeX = gx + dir * (KEEPER.lineOff + advance);
  runTo(p, homeX, ty, Math.hypot(homeX - p.x, ty - p.y) > 40);
}

/**
 * After the ball moves: did a keeper get a hand to it? Uses the swept
 * segment the ball travelled this step so fast shots cannot tunnel through.
 */
export function keeperSaves(world) {
  const ball = world.ball;
  if (ball.owner || ball.inNet || ball.z > PITCH.barHeight + 8) return;
  const prev = ball.trail[ball.trail.length - 1];
  if (!prev) return;
  for (const p of world.players) {
    if (!p.isKeeper || p.touchCooldown > 0) continue;
    // Keepers only handle in their own box.
    const gx = ownGoalX(p.team);
    if (Math.abs(p.x - gx) > PITCH.boxDepth || Math.abs(p.y - PITCH.wid / 2) > PITCH.boxHalf) continue;
    const reach = KEEPER.handR + (p.dive ? KEEPER.diveBonus : 0) - ball.z * 0.15;
    const d = distToSegment(p, prev, ball);
    if (d > reach) continue;
    const speed = ballSpeed(ball);
    const wasShot = world.lastShot && world.lastShot.team !== p.team && world.time - world.lastShot.t < 2;
    if (speed < KEEPER.catchUnder) {
      giveBall(world, p);
      if (wasShot && speed > 250) {
        world.stats[p.team].saves++;
        world.emit({ type: 'save', team: p.team, caught: true, x: p.x, y: p.y });
      }
    } else {
      // Parry: back out and wide, popped up in the air.
      const dir = attackDir(p.team);
      ball.vx = Math.abs(ball.vx) * 0.32 * dir;
      ball.vy = ball.vy * 0.3 + (world.rng.next() < 0.5 ? -1 : 1) * (150 + world.rng.next() * 140);
      ball.vz = 120 + world.rng.next() * 80;
      ball.z = Math.max(ball.z, 2);
      ball.lastTouch = p;
      p.touchCooldown = 0.45;
      world.pendingPass = null;
      world.stats[p.team].saves++;
      world.emit({ type: 'save', team: p.team, caught: false, x: p.x, y: p.y });
    }
    return;
  }
}

/** AI restart taker (throw-in, corner, goal kick, kick-off). */
export function takeRestartAI(world, taker) {
  const dir = attackDir(taker.team);
  const pass = findPassTarget(world, taker, dir, 0, -0.9);
  if (pass) kickPass(world, taker, pass.x, pass.y, pass.player);
  else kickPass(world, taker, taker.x + dir * 200, PITCH.wid / 2, null);
}
