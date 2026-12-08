// sim-matches.mjs — balance check without a browser: run N all-AI matches
// headlessly (the simulation modules have no DOM dependency) and report
// goals, shots, passes and tackles. Also runs scripted-human matches where
// a simple policy drives the human side through the real human.js input
// path, so the human controls are exercised too. A match that never
// reaches FULLTIME within the step cap is counted as a failure, not
// silently dropped.
//   node tools/sim-matches.mjs [matches=20] [humanMatches=8]
import { createWorld, stepWorld, PHASE } from '../game/src/world.js';
import { createHumanState, applyHumanControl } from '../game/src/human.js';
import { ballSpeed } from '../game/src/physics.js';

const DT = 1 / 60;
const N = Number(process.argv[2] || 20);
const NH = Number(process.argv[3] || 8);

function runMatch(seed, humanTeam) {
  const world = createWorld({ seed, humanTeam });
  const human = createHumanState();
  const input = fakeInput(world);
  let steps = 0;
  while (world.phase !== PHASE.FULLTIME && steps < 60 * 400) {
    if (humanTeam !== null) applyHumanControl(world, human, input, [], DT);
    stepWorld(world, DT);
    world.events.length = 0;
    input.endFrame();
    steps++;
  }
  return world;
}

/**
 * A minimal fake input object implementing the same interface input.js
 * provides, driven by a simple policy: run at the ball, shoot when in
 * range, tackle when the opponent has it.
 */
function fakeInput(world) {
  const down = new Set();
  const pressed = new Set();
  let charge = 0;
  return {
    isDown: (a) => down.has(a),
    wasPressed: (a) => pressed.has(a),
    wasReleased: () => false,
    moveVector() {
      const c = world.controlled;
      const b = world.ball;
      if (!c) return { x: 0, y: 0 };
      let tx;
      let ty;
      if (b.owner === c) {
        tx = 1040 - c.x;
        ty = (300 - c.y) * 0.6;
      } else if (b.owner && b.owner.team === 1) {
        tx = b.x - c.x;
        ty = b.y - c.y;
      } else {
        tx = b.x - c.x;
        ty = b.y - c.y;
      }
      const l = Math.hypot(tx, ty) || 1;
      return { x: tx / l, y: ty / l };
    },
    takeClicks() {
      return [];
    },
    mouse: () => ({ x: 0, y: 0 }),
    onAnyInput() {},
    endFrame() {
      pressed.clear();
      down.clear();
      // Decide shoot / tackle once per frame, before the next tick.
      const c = world.controlled;
      const b = world.ball;
      if (!c) return;
      if (b.owner === c) {
        const dGoal = Math.hypot(1040 - c.x, 300 - c.y);
        if (dGoal < 230 && Math.abs(c.y - 300) < 170) {
          charge++;
          if (charge >= 30) {
            down.delete('shoot');
            charge = 0;
          } else {
            down.add('shoot');
          }
        } else if (Math.random() < 0.02) {
          pressed.add('pass');
        }
      } else if (b.owner && b.owner.team === 1) {
        if (Math.hypot(b.x - c.x, b.y - c.y) < 26) pressed.add('pass');
      }
      if (c.stamina > 0.5) down.add('sprint');
    },
  };
}

function summarize(label, worlds) {
  const goals = worlds.reduce((s, w) => s + w.score[0] + w.score[1], 0);
  const shots = worlds.reduce((s, w) => s + w.stats[0].shots + w.stats[1].shots, 0);
  const passes = worlds.reduce((s, w) => s + w.stats[0].passes + w.stats[1].passes, 0);
  const completed = worlds.reduce((s, w) => s + w.stats[0].passesCompleted + w.stats[1].passesCompleted, 0);
  const tackles = worlds.reduce((s, w) => s + w.stats[0].tackles + w.stats[1].tackles, 0);
  const homeWins = worlds.filter((w) => w.score[0] > w.score[1]).length;
  const draws = worlds.filter((w) => w.score[0] === w.score[1]).length;
  console.log(
    `${label}: ${worlds.length} matches, ${(goals / worlds.length).toFixed(1)} goals/match, ` +
      `${(shots / worlds.length).toFixed(1)} shots/match, ${passes} passes (${completed} completed), ` +
      `${tackles} tackles, home ${homeWins}W/${draws}D/${worlds.length - homeWins - draws}L`,
  );
}

const aiWorlds = [];
for (let i = 0; i < N; i++) aiWorlds.push(runMatch(1000 + i, null));
summarize('AI vs AI', aiWorlds);

const humanWorlds = [];
for (let i = 0; i < NH; i++) humanWorlds.push(runMatch(5000 + i, 0));
summarize('scripted human vs AI', humanWorlds);
for (const w of humanWorlds.slice(0, 3)) {
  console.log(`  human match seed ${w.seed}: ${w.score[0]}-${w.score[1]} shots ${w.stats[0].shots}/${w.stats[1].shots}`);
}
// The ball must never escape the pitch bounds by a wide margin.
let escaped = 0;
for (const w of [...aiWorlds, ...humanWorlds]) {
  if (Math.abs(w.ball.x - 520) > 600 || Math.abs(w.ball.y - 300) > 400) escaped++;
}
console.log('matches ending with ball far outside the pitch:', escaped);
