// main.js — boots the game: canvas, the fixed-step game loop, screens
// (title / play / paused / full-time), routing input to menus or to the
// match, and turning match events into sound and effects.
//
// Screens:
//   title    — an all-AI match plays behind the title panel (attract mode)
//   help     — controls overlay over the title
//   play     — you (Ember City) against the AI (Tide Rovers)
//   paused   — controls overlay over a frozen match
//   fulltime — result and stats, PLAY AGAIN

import { VIEW } from './config.js';
import { createWorld, stepWorld, PHASE } from './world.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createHumanState, applyHumanControl, canvasToPitch } from './human.js';
import { createPitchLayer } from './pitch.js';
import { createCrowd } from './crowd.js';
import { drawScene } from './render.js';
import { createFx, fxForEvent, updateFx } from './fx.js';
import {
  createUi,
  buttonAt,
  drawScoreboard,
  drawControlsStrip,
  drawBanner,
  drawTitleScreen,
  drawHelpScreen,
  drawFullTimeScreen,
} from './hud.js';
import { stageShot } from './staging.js';

const STEP = 1 / 60; // fixed simulation step
const canvas = document.getElementById('game');
canvas.width = VIEW.w;
canvas.height = VIEW.h;
const ctx = canvas.getContext('2d');

const pitchLayer = createPitchLayer();
const crowd = createCrowd();
const ui = createUi();

const app = {
  screen: 'title',
  world: createWorld({ seed: 11, humanTeam: null }), // attract-mode match
  human: createHumanState(),
  fx: createFx(3),
  audio: createAudio(),
  fullTimeDelay: 0,
};

// ---------------------------------------------------------------------------
// Screenshot mode: ?shot=<name>&seed=<n> renders one staged frame and stops.
// ---------------------------------------------------------------------------

const params = new URLSearchParams(location.search);
if (params.has('shot')) {
  const staged = stageShot(params.get('shot'), Number(params.get('seed') || 1));
  Object.assign(app, staged);
  render();
  window.__shotReady = true;
} else {
  startLoop();
}
// ?debug=1 exposes the game state for automated play-tests.
if (params.has('debug')) window.__game = app;

// ---------------------------------------------------------------------------
// Match control
// ---------------------------------------------------------------------------

function startMatch() {
  app.audio.unlock();
  app.world = createWorld({ seed: (Date.now() % 100000) + 1, humanTeam: 0 });
  app.human = createHumanState();
  app.fx = createFx(5);
  app.screen = 'play';
  app.fullTimeDelay = 1.8;
}

function backToDemo() {
  app.world = createWorld({ seed: 11, humanTeam: null });
  app.fx = createFx(3);
  app.screen = 'title';
}

function doAction(action) {
  switch (action) {
    case 'start':
    case 'restart':
      startMatch();
      break;
    case 'help':
      app.screen = app.screen === 'play' ? 'paused' : 'help';
      break;
    case 'resume':
      app.screen = app.screen === 'help' ? 'title' : 'play';
      break;
    case 'mute':
      app.audio.toggleMute();
      break;
  }
}

/** Keys and clicks that drive menus rather than the footballer. */
function handleMenuInput(input) {
  const pitchClicks = [];
  for (const click of input.takeClicks()) {
    const btn = buttonAt(ui, click.x, click.y);
    if (btn) doAction(btn.action);
    else if (app.screen === 'play') pitchClicks.push(canvasToPitch(click.x, click.y));
    else if (app.screen === 'title') doAction('start');
  }
  if (input.wasPressed('mute')) app.audio.toggleMute();
  switch (app.screen) {
    case 'title':
      if (input.wasPressed('confirm')) doAction('start');
      if (input.wasPressed('help')) doAction('help');
      break;
    case 'help':
      if (input.wasPressed('pause') || input.wasPressed('help') || input.wasPressed('confirm')) doAction('resume');
      break;
    case 'play':
      if (input.wasPressed('pause') || input.wasPressed('help')) app.screen = 'paused';
      break;
    case 'paused':
      if (input.wasPressed('pause') || input.wasPressed('help') || input.wasPressed('confirm')) app.screen = 'play';
      break;
    case 'fulltime':
      if (input.wasPressed('confirm')) doAction('restart');
      break;
  }
  return pitchClicks;
}

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------

function startLoop() {
  const input = createInput(canvas);
  input.onAnyInput(() => app.audio.unlock());
  let last = performance.now();
  let acc = 0;
  let pendingClicks = [];

  function frame(now) {
    acc += Math.min(0.1, (now - last) / 1000);
    last = now;
    pendingClicks.push(...handleMenuInput(input));
    let ticked = false;
    while (acc >= STEP) {
      acc -= STEP;
      tick(input, pendingClicks);
      pendingClicks = [];
      if (!ticked) input.endFrame(); // one-frame edges are used by the first tick only
      ticked = true;
    }
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

function tick(input, clicks) {
  const { world } = app;
  const running = app.screen === 'title' || app.screen === 'play' || app.screen === 'fulltime';
  if (!running) return;
  if (app.screen === 'play') applyHumanControl(world, app.human, input, clicks, STEP);
  stepWorld(world, STEP);
  const sound = app.screen === 'play';
  for (const e of world.events) {
    fxForEvent(app.fx, world, e);
    if (sound) playSound(e);
  }
  world.events.length = 0;
  updateFx(app.fx, STEP);
  if (sound) app.audio.setExcitement(world.excitement);

  // Title demo: restart the background match when it ends, so the
  // attract mode never sits on a frozen full-time frame.
  if (app.screen === 'title' && world.phase === PHASE.FULLTIME) backToDemo();
  // Real match: show the full-time screen shortly after the final whistle.
  if (app.screen === 'play' && world.phase === PHASE.FULLTIME) {
    app.fullTimeDelay -= STEP;
    if (app.fullTimeDelay <= 0) app.screen = 'fulltime';
  }
}

function playSound(e) {
  const a = app.audio;
  switch (e.type) {
    case 'kick':
      a.kick(e.power);
      break;
    case 'tackle':
      a.kick(0.25);
      break;
    case 'whistle':
      a.whistle(e.long, e.short);
      break;
    case 'goalScored':
      a.horn();
      a.cheer(1.2, 4.5);
      break;
    case 'post':
      a.clang();
      a.groan();
      break;
    case 'save':
      a.groan();
      break;
    case 'fullTime':
      a.cheer(0.8, 3);
      break;
  }
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

function render() {
  const { world } = app;
  ui.buttons.length = 0;
  drawScene(ctx, world, { pitchLayer, crowd, fx: app.fx, human: app.human, time: world.time });
  drawScoreboard(ctx, world);
  drawControlsStrip(ctx);
  if (app.screen === 'play') drawBanner(ctx, world);
  if (app.screen === 'title') drawTitleScreen(ctx, ui, world.time);
  if (app.screen === 'help' || app.screen === 'paused') drawHelpScreen(ctx, ui, app.audio.isMuted(), app.screen === 'paused');
  if (app.screen === 'fulltime') drawFullTimeScreen(ctx, ui, world);
}
