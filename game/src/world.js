// world.js — the match itself: state machine (kick-off, play, restart,
// goal, half-time, full-time), the countdown clock, the score, restarts
// when the ball leaves play, statistics, and the fixed-step simulation
// order that ties players, AI and ball physics together.

import { PITCH, MATCH, HUMAN_TEAM, PLAYER, TEAMS, FORMATION } from './config.js';
import { createRng, dist, clamp } from './util.js';
import { createBall, placeBall, updateBall, ballSpeed } from './physics.js';
import {
  createPlayers,
  formationToPitch,
  updatePlayerMotion,
  separatePlayers,
  dribbleBall,
  resolveBallContact,
  attackDir,
  ownGoalX,
  targetGoalX,
} from './players.js';
import { updateTeamAI, keeperSaves, takeRestartAI } from './ai.js';

export const PHASE = {
  KICKOFF: 'kickoff',
  PLAY: 'play',
  RESTART: 'restart',
  GOAL: 'goal',
  HALFTIME: 'halftime',
  FULLTIME: 'fulltime',
};

function emptyStats() {
  return { shots: 0, passes: 0, passesCompleted: 0, tackles: 0, saves: 0, possession: 0 };
}

/**
 * Create a match. `humanTeam` is 0 for a human-vs-AI game, or null for an
 * all-AI demo (the title screen runs one in the background).
 */
export function createWorld({ seed = 1, humanTeam = HUMAN_TEAM } = {}) {
  const world = {
    seed,
    rng: createRng(seed),
    time: 0,
    players: createPlayers(),
    ball: createBall(),
    score: [0, 0],
    half: 1,
    clock: MATCH.halfSeconds,
    phase: PHASE.KICKOFF,
    phaseTimer: 0,
    kickoffTeam: 0,
    restart: null, // { type, team, x, y, taker, ready, wait }
    humanTeam,
    controlled: null, // the player the human steers
    stats: [emptyStats(), emptyStats()],
    events: [], // presentation events (sound, shake, banners) for main.js
    excitement: 0.2, // crowd energy 0..1
    banner: null, // { text, sub, t, color, big?, small? }
    lastGoal: null, // { team, scorer, ownGoal, half, clock }
    goalLog: [], // every goal, for the full-time screen
    pendingPass: null,
    lastShot: null,
    possessionTeam: null,
    netBulge: null,
    emit(event) {
      world.events.push(event);
      handleRuleEvent(world, event);
    },
  };
  setupKickoff(world, 0);
  return world;
}

// ---------------------------------------------------------------------------
// Kick-off and restarts
// ---------------------------------------------------------------------------

/** Everyone back to their half, ball on the centre spot. */
export function setupKickoff(world, team) {
  const cx = PITCH.len / 2;
  const cy = PITCH.wid / 2;
  world.kickoffTeam = team;
  world.phase = PHASE.KICKOFF;
  world.phaseTimer = MATCH.kickoffWait;
  world.restart = null;
  world.pendingPass = null;
  placeBall(world.ball, cx, cy);
  world.ball.lastTouch = null;

  for (const p of world.players) {
    const slot = FORMATION[p.index];
    const spot = formationToPitch(p.team, slot.kickoffFx, slot.fy);
    p.x = spot.x;
    p.y = spot.y;
    p.vx = p.vy = 0;
    p.moveX = p.moveY = 0;
    p.tackle = p.dive = null;
    p.recover = 0;
    p.touchCooldown = 0;
    p.supportSpot = null;
    p.face = p.team === 0 ? 0 : Math.PI;
    // The side not kicking off stays outside the centre circle.
    if (p.team !== team) {
      const d = Math.hypot(p.x - cx, p.y - cy);
      const minD = PITCH.centreR + 16;
      if (d < minD) {
        p.x = cx + ((p.x - cx) / d) * minD;
        p.y = cy + ((p.y - cy) / d) * minD;
      }
    }
  }
  // The kicking side's #8 stands over the ball, #9 alongside.
  const dir = attackDir(team);
  const taker = world.players.find((p) => p.team === team && p.number === 8);
  const partner = world.players.find((p) => p.team === team && p.number === 9);
  taker.x = cx - dir * 14;
  taker.y = cy;
  taker.face = dir > 0 ? 0 : Math.PI;
  partner.x = cx - dir * 6;
  partner.y = cy + 46;
  world.ball.owner = taker;
  world.ball.lastTouch = taker;
  dribbleBall(world);
  if (world.humanTeam === team) world.controlled = taker;
  else if (world.humanTeam !== null) world.controlled = world.players.find((p) => p.team === world.humanTeam && p.number === 8);
  world.banner = { text: 'KICK OFF', sub: world.half === 2 && world.clock === MATCH.halfSeconds ? `SECOND HALF · ${TEAMS[team].name}` : TEAMS[team].name, t: MATCH.kickoffWait + 0.4, color: TEAMS[team].shirt };
}

/**
 * The ball went out: decide throw-in / corner / goal kick, place the ball
 * and the taker, and pause briefly.
 */
function setupRestart(world, out) {
  const lastTeam = world.ball.lastTouch ? world.ball.lastTouch.team : 0;
  const cy = PITCH.wid / 2;
  let type;
  let team;
  let x;
  let y;
  if (out.kind === 'touch') {
    type = 'THROW-IN';
    team = 1 - lastTeam;
    x = out.x;
    y = out.y;
  } else {
    const defending = out.side === 'left' ? 0 : 1; // team whose goal line it is
    if (lastTeam === defending) {
      type = 'CORNER';
      team = 1 - defending;
      x = out.side === 'left' ? 2 : PITCH.len - 2;
      y = out.y < cy ? 2 : PITCH.wid - 2;
    } else {
      type = 'GOAL KICK';
      team = defending;
      x = ownGoalX(defending) + attackDir(defending) * 56;
      y = cy;
    }
  }

  const ball = world.ball;
  placeBall(ball, x, y);
  world.pendingPass = null;
  world.phase = PHASE.RESTART;
  world.phaseTimer = MATCH.restartWait;

  // Choose the taker: the keeper for goal kicks, else the nearest outfielder.
  const candidates = world.players.filter((p) => p.team === team && (type === 'GOAL KICK' ? p.isKeeper : !p.isKeeper));
  candidates.sort((a, b) => dist(a, ball) - dist(b, ball));
  const taker = candidates[0];
  // Face into the pitch, towards the middle.
  const face = Math.atan2(cy - y, PITCH.len / 2 - x);
  taker.face = type === 'THROW-IN' ? (y < cy ? Math.PI / 2 : -Math.PI / 2) : face;
  taker.x = x - Math.cos(taker.face) * PLAYER.dribbleGap;
  taker.y = y - Math.sin(taker.face) * PLAYER.dribbleGap;
  taker.vx = taker.vy = 0;
  taker.tackle = taker.dive = null;
  taker.recover = 0;
  ball.owner = taker;
  ball.lastTouch = taker;
  dribbleBall(world);
  ball.x = x;
  ball.y = y;
  world.restart = { type, team, x, y, taker, ready: false, wait: 0 };
  if (world.humanTeam === team && !taker.isKeeper) world.controlled = taker;
  world.banner = { text: type, sub: TEAMS[team].name, t: 1.4, color: TEAMS[team].shirt, small: true };
}

// ---------------------------------------------------------------------------
// Rule events coming out of the physics
// ---------------------------------------------------------------------------

function handleRuleEvent(world, e) {
  if (world.phase !== PHASE.PLAY && world.phase !== PHASE.RESTART) {
    return;
  }
  if (e.type === 'goal') {
    // The left goal belongs to team 0, so a ball in it is a goal for team 1.
    const team = e.side === 'left' ? 1 : 0;
    const scorer = world.ball.lastTouch;
    const ownGoal = !!scorer && scorer.team !== team;
    world.score[team]++;
    world.lastGoal = { team, scorer, ownGoal, half: world.half, clock: world.clock };
    world.goalLog.push(world.lastGoal);
    world.phase = PHASE.GOAL;
    world.phaseTimer = MATCH.goalCheer;
    world.restart = null;
    world.excitement = 1;
    world.banner = {
      text: 'GOAL!',
      sub: ownGoal ? `OWN GOAL · ${TEAMS[team].name}` : `${TEAMS[team].name} · #${scorer ? scorer.number : ''}`,
      t: MATCH.goalCheer,
      color: TEAMS[team].shirt,
      big: true,
    };
    world.events.push({ type: 'goalScored', team });
  } else if (e.type === 'out' && world.phase === PHASE.PLAY) {
    world.events.push({ type: 'whistle', short: true });
    setupRestart(world, e);
  } else if (e.type === 'shot') {
    world.excitement = Math.min(1, world.excitement + 0.35);
  }
}

// ---------------------------------------------------------------------------
// The fixed-step simulation
// ---------------------------------------------------------------------------

/**
 * Advance the whole match by dt seconds (main.js calls this at 60 Hz).
 * The human's input has already been applied to world.controlled.
 */
export function stepWorld(world, dt) {
  world.time += dt;
  if (world.banner) {
    world.banner.t -= dt;
    if (world.banner.t <= 0) world.banner = null;
  }
  if (world.netBulge) {
    world.netBulge.t -= dt;
    if (world.netBulge.t <= 0) world.netBulge = null;
  }
  world.excitement = Math.max(0.15, world.excitement - dt * 0.18);

  switch (world.phase) {
    case PHASE.KICKOFF:
      world.phaseTimer -= dt;
      if (world.phaseTimer <= 0) {
        world.phase = PHASE.PLAY;
        world.events.push({ type: 'whistle' });
      }
      return; // everyone frozen until the whistle
    case PHASE.HALFTIME:
      world.phaseTimer -= dt;
      if (world.phaseTimer <= 0) {
        world.half = 2;
        world.clock = MATCH.halfSeconds;
        setupKickoff(world, 1);
      }
      return;
    case PHASE.FULLTIME:
      celebrateOrRest(world, dt);
      return;
    case PHASE.GOAL:
      world.phaseTimer -= dt;
      celebrateOrRest(world, dt);
      if (world.phaseTimer <= 0) setupKickoff(world, 1 - world.lastGoal.team);
      return;
    case PHASE.RESTART:
      stepRestart(world, dt);
      simulate(world, dt);
      return;
    case PHASE.PLAY:
      simulate(world, dt);
      tickClock(world, dt);
      return;
  }
}

function stepRestart(world, dt) {
  const r = world.restart;
  if (!r) return;
  world.phaseTimer -= dt;
  // The taker stays planted on the spot until the ball is played.
  if (world.ball.owner === r.taker) {
    r.taker.vx = r.taker.vy = 0;
    r.taker.moveX = r.taker.moveY = 0;
    r.taker.x = r.x - Math.cos(r.taker.face) * PLAYER.dribbleGap;
    r.taker.y = r.y - Math.sin(r.taker.face) * PLAYER.dribbleGap;
  }
  if (!r.ready && world.phaseTimer <= 0) {
    r.ready = true;
    world.events.push({ type: 'whistle', short: true });
  }
  if (r.ready) {
    r.wait += dt;
    const humanTaker = world.humanTeam === r.team && world.controlled === r.taker;
    if (world.ball.owner === r.taker && (!humanTaker || r.wait > MATCH.autoTakeAfter)) {
      if (!humanTaker && r.wait < 0.35) return; // a short look up first
      takeRestartAI(world, r.taker);
    }
  }
  if (world.ball.owner !== r.taker) {
    world.phase = PHASE.PLAY;
    world.restart = null;
  }
}

/** The core per-step order: decide, move, kick, collide, collect. */
function simulate(world, dt) {
  const r = world.restart;
  for (let team = 0; team < 2; team++) {
    const controlled = world.humanTeam === team ? world.controlled : null;
    updateTeamAI(world, team, controlled, dt);
  }
  for (const p of world.players) {
    if (r && p === r.taker && world.ball.owner === p) continue;
    updatePlayerMotion(world, p, dt);
  }
  // During a restart the other side keeps its distance from the ball.
  if (r) {
    for (const p of world.players) {
      if (p.team === r.team) continue;
      const d = Math.hypot(p.x - r.x, p.y - r.y);
      if (d < 64 && d > 0.01) {
        p.x = r.x + ((p.x - r.x) / d) * 64;
        p.y = r.y + ((p.y - r.y) / d) * 64;
      }
    }
  }
  separatePlayers(world);
  dribbleBall(world);
  updateBall(world, dt);
  if (world.phase !== PHASE.PLAY && world.phase !== PHASE.RESTART) return; // a goal / out just happened
  keeperSaves(world);
  resolveBallContact(world, (p) => !r || p.team === r.team || r.ready);
  dribbleBall(world);

  // Possession and pass bookkeeping.
  if (world.ball.owner) world.possessionTeam = world.ball.owner.team;
  if (world.possessionTeam !== null) world.stats[world.possessionTeam].possession += dt;
  if (world.pendingPass) {
    world.pendingPass.t += dt;
    if (world.pendingPass.t > 3 || ballSpeed(world.ball) < 20) world.pendingPass = null;
  }
  // The crowd gets louder as the ball nears either goal — the last
  // third of the pitch is where the noise lives.
  const nearGoal = Math.min(world.ball.x, PITCH.len - world.ball.x);
  if (nearGoal < 260) world.excitement = Math.min(1, world.excitement + dt * 0.35);
}

function tickClock(world, dt) {
  world.clock -= dt;
  if (world.clock > 0) return;
  world.clock = 0;
  world.events.push({ type: 'whistle', long: true });
  if (world.half < MATCH.halves) {
    world.phase = PHASE.HALFTIME;
    world.phaseTimer = MATCH.halfTimeWait;
    world.banner = { text: 'HALF TIME', sub: `${world.score[0]} – ${world.score[1]}`, t: MATCH.halfTimeWait, color: '#ffd84a' };
  } else {
    world.phase = PHASE.FULLTIME;
    world.banner = { text: 'FULL TIME', sub: `${TEAMS[0].name} ${world.score[0]} – ${world.score[1]} ${TEAMS[1].name}`, t: 1.7, color: '#ffd84a' };
    world.events.push({ type: 'fullTime' });
    placeBall(world.ball, PITCH.len / 2, PITCH.wid / 2); // the referee collects the ball
  }
  world.ball.owner = null;
}

/** The winning side at full time, or -1 for a draw. */
export function winningTeam(world) {
  if (world.score[0] === world.score[1]) return -1;
  return world.score[0] > world.score[1] ? 0 : 1;
}

/**
 * After a goal: scorers run to the corner, everyone else slows to a jog.
 * At full time: both teams walk to a line either side of the halfway line.
 */
function celebrateOrRest(world, dt) {
  const goal = world.lastGoal;
  for (const p of world.players) {
    p.tackle = null;
    if (world.phase === PHASE.FULLTIME) {
      const slot = p.index;
      const tx = PITCH.len / 2 + (p.team === 0 ? -1 : 1) * (46 + slot * 38);
      const ty = PITCH.wid * 0.8;
      const d = Math.hypot(tx - p.x, ty - p.y);
      p.moveX = d > 4 ? (tx - p.x) / Math.max(d, 30) : 0;
      p.moveY = d > 4 ? (ty - p.y) / Math.max(d, 30) : 0;
      p.sprint = false;
      if (d <= 4) p.face = Math.PI / 2;
    } else if (goal && world.phase === PHASE.GOAL && p.team === goal.team && !p.isKeeper) {
      // Run towards the corner flag nearest the goal they scored in.
      const tx = targetGoalX(p.team) - attackDir(p.team) * 60;
      const ty = p.y < PITCH.wid / 2 ? 30 : PITCH.wid - 30;
      const d = Math.hypot(tx - p.x, ty - p.y);
      p.moveX = d > 30 ? (tx - p.x) / d : 0;
      p.moveY = d > 30 ? (ty - p.y) / d : 0;
      p.sprint = true;
    } else {
      p.moveX *= 0.9;
      p.moveY *= 0.9;
      p.sprint = false;
    }
    updatePlayerMotion(world, p, dt);
  }
  separatePlayers(world);
  updateBall(world, dt);
}

/** "1:30" style clock text, counting down. */
export function clockText(world) {
  const s = Math.ceil(clamp(world.clock, 0, 999));
  const m = Math.floor(s / 60);
  const sec = String(s % 60).padStart(2, '0');
  return `${m}:${sec}`;
}

export function halfLabel(world) {
  if (world.phase === PHASE.FULLTIME) return 'FT';
  if (world.phase === PHASE.HALFTIME) return 'HT';
  return world.half === 1 ? '1ST' : '2ND';
}

/** Possession split as whole percentages [home, away]. */
export function possessionPercent(world) {
  const a = world.stats[0].possession;
  const b = world.stats[1].possession;
  if (a + b < 0.01) return [50, 50];
  const home = Math.round((a / (a + b)) * 100);
  return [home, 100 - home];
}
