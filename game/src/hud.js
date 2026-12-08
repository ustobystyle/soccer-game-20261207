// hud.js — everything drawn over the match: the scoreboard and clock,
// the controls strip, centre banners (KICK OFF / GOAL! / FULL TIME),
// and the three full screens (title, help, full-time).
//
// Buttons are registered on a shared `ui` object while drawing; main.js
// asks buttonAt() whether a click landed on one.

import { VIEW, TEAMS, COLORS, MATCH } from './config.js';
import { clockText, halfLabel, possessionPercent, winningTeam } from './world.js';

export function createUi() {
  return { buttons: [] };
}

/** A button hit-test: returns the action of the button under (x, y). */
export function buttonAt(ui, x, y) {
  for (const b of ui.buttons) {
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
  }
  return null;
}

function panel(ctx, x, y, w, h, r = 10) {
  ctx.fillStyle = COLORS.panel;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

function button(ctx, ui, x, y, w, h, label, action, accent = false) {
  ui.buttons.push({ x, y, w, h, action, label });
  ctx.fillStyle = accent ? COLORS.accent : 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
  ctx.fillStyle = accent ? '#1b2130' : '#ffffff';
  ctx.font = 'bold 17px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + w / 2, y + h / 2 + 1);
}

/** Scoreboard (top centre) and the clock. */
export function drawScoreboard(ctx, world) {
  const w = 420;
  const x = (VIEW.w - w) / 2;
  const y = 118;
  panel(ctx, x, y, w, 40);
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillStyle = TEAMS[0].shirt;
  ctx.fillText(TEAMS[0].short, x + 118, y + 21);
  ctx.textAlign = 'left';
  ctx.fillStyle = TEAMS[1].shirt;
  ctx.fillText(TEAMS[1].short, x + w - 118, y + 21);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillText(`${world.score[0]} – ${world.score[1]}`, x + w / 2, y + 21);
  // Clock chip on the right of the board.
  panel(ctx, x + w + 10, y, 118, 40);
  ctx.fillStyle = COLORS.accent;
  ctx.font = 'bold 19px system-ui, sans-serif';
  ctx.fillText(`${halfLabel(world)} ${clockText(world)}`, x + w + 69, y + 21);
}

/** The one-line controls reminder at the bottom of the screen. */
export function drawControlsStrip(ctx) {
  ctx.font = '14px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = 'rgba(255,255,255,0.62)';
  ctx.fillText('WASD move · Shift sprint · X pass · hold C shoot · Q switch · click to pass / shoot · P pause · H help · M mute', VIEW.w / 2, VIEW.h - 12);
}

/** Centre banner: big text with a sub-line, fading with world.banner.t. */
export function drawBanner(ctx, world) {
  const b = world.banner;
  if (!b) return;
  const alpha = Math.min(1, b.t * 1.5);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const size = b.big ? 84 : b.small ? 44 : 58;
  ctx.font = `900 ${size}px system-ui, sans-serif`;
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillText(b.text, VIEW.w / 2 + 3, 313);
  ctx.fillStyle = b.color || '#ffffff';
  ctx.fillText(b.text, VIEW.w / 2, 310);
  if (b.sub) {
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(b.sub, VIEW.w / 2, 310 + size * 0.62);
  }
  ctx.restore();
}

export function drawTitleScreen(ctx, ui, time) {
  ctx.fillStyle = 'rgba(8,10,18,0.55)';
  ctx.fillRect(0, 0, VIEW.w, VIEW.h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // A gentle pulse on the title so the screen feels alive.
  const pulse = 1 + Math.sin(time * 2.2) * 0.02;
  ctx.save();
  ctx.translate(VIEW.w / 2, 250);
  ctx.scale(pulse, pulse);
  ctx.font = '900 76px system-ui, sans-serif';
  ctx.fillStyle = COLORS.accent;
  ctx.fillText('TIDEWATER', 0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('DERBY', 0, 82);
  ctx.restore();
  ctx.font = 'bold 21px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fillText('Six-a-side street-final football — you are Ember City (red)', VIEW.w / 2, 380);
  ctx.font = '17px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.fillText('An AI match is already playing behind this screen. Two 90-second halves, first whistle on Enter.', VIEW.w / 2, 412);
  button(ctx, ui, VIEW.w / 2 - 110, 450, 220, 52, 'KICK OFF', 'start', true);
  button(ctx, ui, VIEW.w / 2 - 110, 516, 220, 44, 'HOW TO PLAY', 'help');
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.fillText('WASD move · X pass · hold C to shoot · Q switch · P pause · M mute', VIEW.w / 2, 592);
}

export function drawHelpScreen(ctx, ui, muted, paused) {
  ctx.fillStyle = 'rgba(8,10,18,0.72)';
  ctx.fillRect(0, 0, VIEW.w, VIEW.h);
  panel(ctx, VIEW.w / 2 - 330, 130, 660, 520);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 34px system-ui, sans-serif';
  ctx.fillText(paused ? 'PAUSED' : 'HOW TO PLAY', VIEW.w / 2, 172);
  const rows = [
    ['Move', 'WASD or arrow keys'],
    ['Sprint', 'Shift — drains stamina, rest to recover'],
    ['Pass', 'X or J — to the best teammate in your direction'],
    ['Shoot', 'Hold C, K or Space to charge, release to strike'],
    ['Aim a shot', 'Hold Up / Down while releasing to pick a corner'],
    ['Tackle', 'X or C without the ball — mistime it and you are rooted'],
    ['Switch player', 'Q or Tab'],
    ['Mouse', 'Click to pass that way · click the goal mouth to shoot'],
    ['Pause / help', 'P or Esc / H'],
    ['Mute', `M — sound is currently ${muted ? 'OFF' : 'ON'}`],
  ];
  ctx.font = '17px system-ui, sans-serif';
  let y = 218;
  for (const [k, v] of rows) {
    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.accent;
    ctx.fillText(k, VIEW.w / 2 - 14, y);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillText(v, VIEW.w / 2 + 14, y);
    y += 34;
  }
  button(ctx, ui, VIEW.w / 2 - 110, 580, 220, 48, paused ? 'RESUME' : 'BACK', 'resume', true);
}

export function drawFullTimeScreen(ctx, ui, world) {
  ctx.fillStyle = 'rgba(8,10,18,0.6)';
  ctx.fillRect(0, 0, VIEW.w, VIEW.h);
  const w = 620;
  const x = (VIEW.w - w) / 2;
  const y = 150;
  panel(ctx, x, y, w, 470);
  const win = winningTeam(world);
  const title = win === -1 ? 'DRAW' : `${TEAMS[win].name} WIN`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 40px system-ui, sans-serif';
  ctx.fillStyle = win === -1 ? '#ffffff' : TEAMS[win].shirt;
  ctx.fillText(win === -1 ? 'FULL TIME — DRAW' : `FULL TIME — ${title}`, VIEW.w / 2, y + 52);
  ctx.font = 'bold 56px system-ui, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`${TEAMS[0].short} ${world.score[0]} – ${world.score[1]} ${TEAMS[1].short}`, VIEW.w / 2, y + 122);
  ctx.font = '17px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  const goals = world.goalLog.map((g) => `${g.half === 1 ? '1ST' : '2ND'} ${g.team === 0 ? TEAMS[0].short : TEAMS[1].short} #${g.scorer ? g.scorer.number : ''}${g.ownGoal ? ' (OG)' : ''}`);
  ctx.fillText(goals.length ? goals.join('   ·   ') : 'No goals — a goalless derby', VIEW.w / 2, y + 168);

  // Stats table.
  const [poss0, poss1] = possessionPercent(world);
  const rows = [
    ['Shots', world.stats[0].shots, world.stats[1].shots],
    ['Passes', `${world.stats[0].passesCompleted}/${world.stats[0].passes}`, `${world.stats[1].passesCompleted}/${world.stats[1].passes}`],
    ['Tackles', world.stats[0].tackles, world.stats[1].tackles],
    ['Saves', world.stats[0].saves, world.stats[1].saves],
    ['Possession', `${poss0}%`, `${poss1}%`],
  ];
  ctx.font = 'bold 18px system-ui, sans-serif';
  let ry = y + 216;
  for (const [label, a, b] of rows) {
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.fillText(label, VIEW.w / 2, ry);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'right';
    ctx.fillText(String(a), VIEW.w / 2 - 130, ry);
    ctx.textAlign = 'left';
    ctx.fillText(String(b), VIEW.w / 2 + 130, ry);
    ry += 36;
  }
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.textAlign = 'center';
  ctx.fillText(`Match length: ${MATCH.halfSeconds * MATCH.halves} seconds of football`, VIEW.w / 2, y + 420);
  button(ctx, ui, VIEW.w / 2 - 110, y + 440, 220, 52, 'PLAY AGAIN', 'restart', true);
}
