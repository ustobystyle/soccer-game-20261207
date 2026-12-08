# Tidewater Derby

[![Make the best soccer game](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/c/best-soccer-game-20261207-1600)
[![Rank](https://make.fun/badge/best-soccer-game-20261207-1600/ustobystyle/soccer-game-20261207/rank.svg)](https://make.fun/c/best-soccer-game-20261207-1600)
[![Reward](https://make.fun/badge/best-soccer-game-20261207-1600/ustobystyle/soccer-game-20261207/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)

A top-down six-a-side football match in the browser. You are **Ember City**
(red) against the AI's **Tide Rovers** (blue): two 90-second halves on a
marked pitch in front of a full stadium, with a countdown clock, kick-offs,
throw-ins, corners and goal kicks, and a full-time screen with match stats.

- **Passing** leads the receiver, so the ball travels into their run.
- **Shooting** charges while you hold the button: more power means a faster,
  rising shot that is harder to keep on target.
- **Stamina** drains while sprinting; an exhausted player crawls, so you
  choose when to press and when to hold your shape.
- **Tackling** is a lunge at the ball: mistime it and you are left rooted.
- Teammates make supporting runs; the AI presses, marks and shoots;
  keepers hold their line, dive, catch and parry.
- The crowd bobs, gets restless near goal, and erupts with flags and
  confetti on a goal. All art is drawn on a canvas and every sound is
  synthesised with WebAudio — no asset files, no libraries, no network.
- Screenshots are real renders of the game's own code: `?shot=<name>`
  plays a seeded match forward and renders one frame.

![Kick-off](screenshots/1-kickoff.jpg)

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080 in desktop Chrome.

## Controls

| Action | Keys |
| --- | --- |
| Move | WASD or arrow keys |
| Sprint | Shift (uses stamina) |
| Pass | X or J — to the best teammate in the direction you face |
| Shoot | hold C, K or Space to charge, release to strike (hold up/down to pick a corner) |
| Tackle | X or C without the ball |
| Switch player | Q or Tab |
| Mouse | click to pass that way, click the goal mouth to shoot, click a teammate to switch |
| Pause / help | P or Esc / H · M mutes |

## Layout

```
main.ts                  hand-in: copies game/ + screenshots/, writes dossier.json
serve.ts                 local static server
shots.json               the staged screenshot scenes (?shot=<name>&seed=<n>)
game/index.html          page and canvas
game/src/config.js       pitch size, kits, team names, tuning constants
game/src/util.js         2D vector helpers and the seeded RNG
game/src/input.js        keyboard + mouse mapped to actions
game/src/human.js        your controls: run, pass, charge shot, tackle, switch
game/src/players.js      footballers: running, stamina, dribbling, pass/shoot/tackle
game/src/ai.js           team AI: support runs, pressing, marking, goalkeepers
game/src/physics.js      ball flight, friction, posts, crossbar, nets, goals, outs
game/src/world.js        match rules: clock, score, kick-offs, restarts, stats
game/src/audio.js        synthesised whistle, kicks, crowd, cheer, horn
game/src/pitch.js        grass, markings and goals
game/src/crowd.js        stands, fans and their reactions
game/src/render.js       players, ball, shadows, trails, pass line
game/src/fx.js           shake, confetti, callouts
game/src/hud.js          scoreboard, clock, banners, title / help / full-time screens
game/src/staging.js      deterministic screenshot scenes
game/src/main.js         game loop and screens
tools/                   capture-shots.py, playtest.py, sim-matches.mjs (dev only)
```

## License

MIT — see [LICENSE](LICENSE).
