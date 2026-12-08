// render.js — draws one frame of the match: the pre-rendered pitch, the
// crowd, the players and the ball (with shadows, motion trail, pass line
// and the control marker), the net bulge after a goal, and the confetti.
//
// Everything is canvas vector drawing — no image assets. Players are
// drawn as a shadow, a body circle in the shirt colour, shorts, a head,
// and the shirt number, with a simple two-frame run wobble.

import { PITCH, VIEW, TEAMS, COLORS, BALL, PLAYER } from './config.js';
import { clamp } from './util.js';
import { drawCrowd } from './crowd.js';
import { shakeOffset } from './fx.js';

function toCanvasX(x) {
  return VIEW.ox + x;
}
function toCanvasY(y) {
  return VIEW.oy + y;
}

/** Draw the whole scene, in layer order. */
export function drawScene(ctx, world, { pitchLayer, crowd, fx, human, time }) {
  const off = shakeOffset(fx);
  ctx.save();
  ctx.translate(off.x, off.y);

  ctx.drawImage(pitchLayer, 0, 0);
  drawCrowd(ctx, crowd, world, time);
  drawNetBulge(ctx, world);
  drawPassLine(ctx, world);
  drawBallTrail(ctx, world);
  drawPlayers(ctx, world, human);
  drawBall(ctx, world);
  drawCallouts(ctx, fx);

  ctx.restore();
  drawConfetti(ctx, fx);
}

function drawNetBulge(ctx, world) {
  const b = world.netBulge;
  if (!b) return;
  // A bright ripple where the ball hit the net, fading with b.t.
  const x = toCanvasX(b.side === 'left' ? -PITCH.netDepth / 2 : PITCH.len + PITCH.netDepth / 2);
  const y = toCanvasY(b.y) - b.z * VIEW.lift;
  ctx.fillStyle = `rgba(255,255,255,${0.25 * b.strength})`;
  ctx.beginPath();
  ctx.ellipse(x, y, 14 * b.strength + 6, 26 * b.strength + 10, 0, 0, Math.PI * 2);
  ctx.fill();
}

/** The intended pass: a dashed line from the ball to its target. */
function drawPassLine(ctx, world) {
  const pass = world.pendingPass;
  if (!pass || world.ball.owner) return;
  const ball = world.ball;
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 6]);
  ctx.beginPath();
  ctx.moveTo(toCanvasX(ball.x), toCanvasY(ball.y) - ball.z * VIEW.lift);
  ctx.lineTo(toCanvasX(pass.x), toCanvasY(pass.y));
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.arc(toCanvasX(pass.x), toCanvasY(pass.y), 12, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawBallTrail(ctx, world) {
  const ball = world.ball;
  if (ball.trail.length < 2 || ball.owner) return;
  ctx.save();
  for (let i = 1; i < ball.trail.length; i++) {
    const p = ball.trail[i];
    const a = (i / ball.trail.length) * 0.35;
    ctx.fillStyle = `rgba(255,255,255,${a})`;
    ctx.beginPath();
    ctx.arc(toCanvasX(p.x), toCanvasY(p.y) - p.z * VIEW.lift, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawPlayers(ctx, world, human) {
  // Draw in y order so nearer players overlap farther ones.
  const sorted = [...world.players].sort((a, b) => a.y - b.y);
  for (const p of sorted) drawPlayer(ctx, world, p, human);
  // The control ring goes on top of everything, under the ball.
  const c = world.controlled;
  if (c && world.humanTeam !== null && world.phase !== 'fulltime') {
    ctx.save();
    ctx.strokeStyle = COLORS.marker;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(toCanvasX(c.x), toCanvasY(c.y) + 13, 17, 7, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Stamina bar under the controlled player.
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(toCanvasX(c.x) - 16, toCanvasY(c.y) + 22, 32, 5);
    ctx.fillStyle = c.exhausted ? '#ff5a3c' : c.stamina < 0.35 ? '#ffd84a' : '#7be495';
    ctx.fillRect(toCanvasX(c.x) - 16, toCanvasY(c.y) + 22, 32 * clamp(c.stamina, 0, 1), 5);
    // Shot charge meter while charging.
    if (human && human.charging) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(toCanvasX(c.x) - 16, toCanvasY(c.y) + 29, 32, 5);
      ctx.fillStyle = '#ff8a3c';
      ctx.fillRect(toCanvasX(c.x) - 16, toCanvasY(c.y) + 29, 32 * clamp(human.charge, 0, 1), 5);
    }
    ctx.restore();
  }
}

function drawPlayer(ctx, world, p, human) {
  const team = TEAMS[p.team];
  const x = toCanvasX(p.x);
  const y = toCanvasY(p.y);
  const diving = !!p.dive;
  const lunging = !!p.tackle;
  const shirt = p.isKeeper ? team.gkShirt : team.shirt;
  const dark = p.isKeeper ? team.gkDark : team.dark;

  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(x, y + 12, 13, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(x, y);
  if (diving) ctx.rotate(p.face + Math.PI / 2);
  else if (lunging) ctx.rotate(p.face);

  // Legs: two small lines swinging with the run cycle.
  const run = Math.sin(p.anim * 2) * 4;
  ctx.strokeStyle = '#1c1c22';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(-3, 6);
  ctx.lineTo(-3 + run * 0.4, 12);
  ctx.moveTo(3, 6);
  ctx.lineTo(3 - run * 0.4, 12);
  ctx.stroke();

  // Body: shirt circle with a darker band, then the number.
  ctx.fillStyle = shirt;
  ctx.beginPath();
  ctx.arc(0, 0, PLAYER.radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = dark;
  ctx.beginPath();
  ctx.arc(0, 4, PLAYER.radius - 2, 0, Math.PI);
  ctx.fill();
  // Head.
  ctx.fillStyle = '#e8b98a';
  ctx.beginPath();
  ctx.arc(Math.cos(p.face) * 2, Math.sin(p.face) * 2 - 4, 5.5, 0, Math.PI * 2);
  ctx.fill();
  // Number on the shirt.
  ctx.fillStyle = team.num;
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(p.number), 0, 1);
  ctx.restore();
}

function drawBall(ctx, world) {
  const ball = world.ball;
  const x = toCanvasX(ball.x);
  const y = toCanvasY(ball.y) - ball.z * VIEW.lift;
  // Shadow shrinks as the ball rises.
  const sh = Math.max(0.3, 1 - ball.z / 220);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(toCanvasX(ball.x), toCanvasY(ball.y) + 4, 7 * sh, 3 * sh, 0, 0, Math.PI * 2);
  ctx.fill();
  // Ball: white with dark patches rotating as it rolls.
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(x, y, BALL.radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#1c1c22';
  ctx.beginPath();
  ctx.arc(x + Math.cos(ball.spin) * 2.5, y + Math.sin(ball.spin) * 2.5, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x - Math.cos(ball.spin + 1.2) * 2.5, y - Math.sin(ball.spin + 1.2) * 2.5, 1.6, 0, Math.PI * 2);
  ctx.fill();
}

function drawCallouts(ctx, fx) {
  for (const c of fx.callouts) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, c.t * 2);
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = c.color;
    ctx.fillText(c.text, c.x, c.y);
    ctx.restore();
  }
}

function drawConfetti(ctx, fx) {
  for (const c of fx.confetti) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.rot);
    ctx.globalAlpha = Math.min(1, c.life);
    ctx.fillStyle = c.color;
    ctx.fillRect(-c.size / 2, -c.size / 4, c.size, c.size / 2);
    ctx.restore();
  }
}
