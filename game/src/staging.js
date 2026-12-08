// staging.js — reproducible screenshot scenes, opened with
// index.html?shot=<name>&seed=<n>. Each scene is a real match run by the
// game's own simulation from a fixed seed (no drawing tricks): it plays
// the match forward at a fixed 60 Hz step until the moment the scene
// wants, then main.js renders that single frame.
//
//   kickoff  — both teams lined up, ball on the centre spot, 0–0
//   attack   — mid-play: a pass travelling to a runner, defenders pressing
//   goal     — just after a goal: ball in the net, GOAL! banner, crowd up
//   fulltime — the full-time screen with the score and match stats

import { createWorld, stepWorld, PHASE } from './world.js';
import { createFx, fxForEvent, updateFx } from './fx.js';
import { createHumanState } from './human.js';
import { ballSpeed } from './physics.js';
import { dist } from './util.js';
import { PITCH } from './config.js';

const DT = 1 / 60;
export const SHOT_NAMES = ['kickoff', 'attack', 'goal', 'fulltime'];

export function stageShot(name, seed) {
  const fx = createFx(seed);
  const human = createHumanState();
  let screen = 'play';
  let world;

  const step = () => {
    stepWorld(world, DT);
    for (const e of world.events) fxForEvent(fx, world, e);
    world.events.length = 0;
    updateFx(fx, DT);
  };
  const runUntil = (done, maxSeconds) => {
    for (let i = 0; i < maxSeconds * 60; i++) {
      step();
      if (done()) return true;
    }
    return false;
  };

  switch (name) {
    case 'kickoff': {
      world = createWorld({ seed, humanTeam: 0 });
      runUntil(() => false, 0.5); // banner up, whistle about to go
      break;
    }
    case 'attack': {
      // All-AI match, so both teams play at full strength and the pass
      // is a genuine AI decision, not a staged pose.
      world = createWorld({ seed, humanTeam: null });
      const passFlying = (strict) => {
        const pass = world.pendingPass;
        const ball = world.ball;
        if (world.phase !== PHASE.PLAY || world.time < 6 || ball.owner || !pass || !pass.to) return false;
        if (pass.from.team !== 0 || ballSpeed(ball) < 240 || ball.x < PITCH.len * 0.6 || pass.x < ball.x + 40) return false;
        if (dist(ball, pass) < 90) return false;
        if (!strict) return true;
        const pressing = world.players.some((p) => p.team === 1 && !p.isKeeper && dist(p, pass.to) < 80);
        return pressing && ball.z < 30;
      };
      if (!runUntil(() => passFlying(true), 170)) {
        world = createWorld({ seed, humanTeam: null });
        runUntil(() => passFlying(false), 170);
      }
      world.humanTeam = 0;
      world.controlled = world.pendingPass ? world.pendingPass.to : null;
      break;
    }
    case 'goal': {
      world = createWorld({ seed, humanTeam: null });
      runUntil(() => world.phase === PHASE.GOAL && world.lastGoal.team === 0 && !world.lastGoal.ownGoal, 180);
      runUntil(() => false, 0.55); // let the net ripple and the banner land
      world.humanTeam = 0;
      world.controlled = world.lastGoal ? world.lastGoal.scorer : null;
      break;
    }
    case 'fulltime': {
      world = createWorld({ seed, humanTeam: null });
      runUntil(() => world.phase === PHASE.FULLTIME, 400);
      runUntil(() => false, 4.5); // teams walk to the line-up
      world.humanTeam = 0;
      world.controlled = null;
      screen = 'fulltime';
      break;
    }
    default:
      throw new Error(`unknown shot "${name}"`);
  }
  return { world, fx, human, screen };
}
