// human.js — turns the player's keyboard and mouse into actions for the
// footballer they control: run, sprint, pass, charge-and-shoot, tackle
// and switch player. Also handles automatic switching (to the receiver of
// a pass, or to the nearest player when the other team wins the ball).

import { PITCH, BALL, VIEW } from './config.js';
import { dist } from './util.js';
import { PHASE } from './world.js';
import { findPassTarget, kickPass, kickShot, shotAimPoint, startTackle, targetGoalX } from './players.js';

/** Per-match human state kept between frames. */
export function createHumanState() {
  return { charge: 0, charging: false, lastOwner: null };
}

/** Canvas pixel -> pitch coordinates. */
export function canvasToPitch(x, y) {
  return { x: x - VIEW.ox, y: y - VIEW.oy };
}

/** Switch to the outfield teammate nearest a point (never the keeper). */
export function switchToNearest(world, point, exclude = null) {
  let best = null;
  let bestD = Infinity;
  for (const p of world.players) {
    if (p.team !== world.humanTeam || p.isKeeper || p === exclude) continue;
    const d = dist(p, point);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  if (best) {
    world.controlled = best;
    world.events.push({ type: 'switch' });
  }
}

/**
 * Apply one frame of input. `clicks` are pitch-coordinate mouse clicks
 * that were not on a menu button.
 */
export function applyHumanControl(world, human, input, clicks, dt) {
  if (world.humanTeam === null) return;
  const ball = world.ball;
  followBall(world, human);

  const c = world.controlled;
  const active = world.phase === PHASE.PLAY || world.phase === PHASE.RESTART;
  if (!c || !active) {
    human.charging = false;
    human.charge = 0;
    return;
  }

  const restart = world.restart;
  const isTaker = restart && restart.taker === c;
  const canAct = !restart || (isTaker ? restart.ready : true);

  // --- switch player -------------------------------------------------------
  if (input.wasPressed('switch') && !isTaker) {
    switchToNearest(world, ball, c);
  }

  // --- movement -------------------------------------------------------------
  const mv = input.moveVector();
  const steer = world.controlled;
  steer.moveX = isTaker ? 0 : mv.x;
  steer.moveY = isTaker ? 0 : mv.y;
  steer.sprint = input.isDown('sprint');
  const aimX = mv.x || mv.y ? mv.x : Math.cos(steer.face);
  const aimY = mv.x || mv.y ? mv.y : Math.sin(steer.face);

  const hasBall = ball.owner === steer;

  // --- with the ball: pass and shoot -----------------------------------------
  if (hasBall && canAct) {
    if (input.wasPressed('pass')) {
      passTowards(world, steer, aimX, aimY, 0.35);
      human.charging = false;
      return;
    }
    if (input.isDown('shoot')) {
      if (!human.charging) {
        human.charging = true;
        human.charge = 0;
      }
      human.charge = Math.min(1, human.charge + dt / BALL.chargeSecs);
    }
    if (human.charging && !input.isDown('shoot')) {
      const power = Math.max(0.15, human.charge);
      human.charging = false;
      human.charge = 0;
      if (isTaker && restart.type !== 'CORNER') {
        passTowards(world, steer, aimX, aimY, 0.2); // throw-ins and goal kicks are passes
      } else {
        const aim = shotAimPoint(world, steer, mv.y);
        kickShot(world, steer, power, aim.x, aim.y);
      }
      return;
    }
    for (const click of clicks) {
      clickWithBall(world, steer, click);
      return;
    }
    return;
  }

  // --- without the ball: tackle, click to switch -----------------------------
  human.charging = false;
  human.charge = 0;
  if (!restart && (input.wasPressed('pass') || input.wasPressed('shoot'))) {
    const closeToBall = dist(steer, ball) < 75;
    const dx = closeToBall ? ball.x + ball.vx * 0.08 - steer.x : aimX;
    const dy = closeToBall ? ball.y + ball.vy * 0.08 - steer.y : aimY;
    startTackle(world, steer, dx, dy);
  }
  if (clicks.length && !isTaker) switchToNearest(world, clicks[clicks.length - 1]);
}

/** Pass to the best teammate in a direction, or into space if nobody fits. */
function passTowards(world, p, dx, dy, minCos) {
  const target = findPassTarget(world, p, dx, dy, minCos);
  if (target) {
    kickPass(world, p, target.x, target.y, target.player);
  } else {
    const l = Math.hypot(dx, dy) || 1;
    kickPass(world, p, p.x + (dx / l) * 170, p.y + (dy / l) * 170, null);
  }
}

/** Mouse with the ball: click near goal to shoot there, else pass that way. */
function clickWithBall(world, p, click) {
  const gx = targetGoalX(p.team);
  const nearGoal = Math.abs(click.x - gx) < 90 && Math.abs(click.y - PITCH.wid / 2) < PITCH.goalHalf + 40;
  if (nearGoal) {
    const y = Math.max(PITCH.wid / 2 - PITCH.goalHalf + 6, Math.min(PITCH.wid / 2 + PITCH.goalHalf - 6, click.y));
    kickShot(world, p, 0.7, gx, y);
    return;
  }
  const target = findPassTarget(world, p, click.x - p.x, click.y - p.y, 0.85);
  if (target) kickPass(world, p, target.x, target.y, target.player);
  else kickPass(world, p, click.x, click.y, null);
}

/** Automatic switching so the human is always near the action. */
function followBall(world, human) {
  const ball = world.ball;
  const owner = ball.owner;
  if (owner && owner !== human.lastOwner) {
    if (owner.team === world.humanTeam && !owner.isKeeper) {
      world.controlled = owner; // we received it: control the receiver
    } else if (owner.team !== world.humanTeam) {
      switchToNearest(world, ball); // they won it: control our nearest
    }
  }
  human.lastOwner = owner;

  // A loose ball much closer to another teammate: hand over control.
  // The 140 gap avoids flickering control between two nearby players.
  if (!owner && world.controlled && world.phase === PHASE.PLAY) {
    const c = world.controlled;
    const dc = dist(c, ball);
    for (const p of world.players) {
      if (p.team !== world.humanTeam || p.isKeeper || p === c) continue;
      if (dist(p, ball) < dc - 140 && dist(p, ball) < 120) {
        world.controlled = p;
        break;
      }
    }
  }
}
