// pitch.js — the pitch itself, pre-rendered once to an offscreen canvas.
//
// Mown stripes, white markings (touchlines, halfway line, centre circle,
// boxes, penalty spots, corner arcs), the two goals with their nets, and
// the dark surround. The match draws this layer every frame and adds the
// moving pieces on top; the net bulge from a goal is drawn live in
// render.js, not here.

import { PITCH, VIEW, COLORS } from './config.js';

export function createPitchLayer() {
  const layer = document.createElement('canvas');
  layer.width = VIEW.w;
  layer.height = VIEW.h;
  const c = layer.getContext('2d');

  // Surround: dark apron around the grass.
  c.fillStyle = '#10151f';
  c.fillRect(0, 0, VIEW.w, VIEW.h);

  const ox = VIEW.ox;
  const oy = VIEW.oy;
  const L = PITCH.len;
  const W = PITCH.wid;

  // Grass: alternating mowing stripes along the length.
  const stripes = 13;
  for (let i = 0; i < stripes; i++) {
    c.fillStyle = i % 2 === 0 ? COLORS.grassA : COLORS.grassB;
    c.fillRect(ox + (i * L) / stripes, oy, L / stripes + 1, W);
  }
  // A darker edge just inside the touchlines, for depth.
  c.strokeStyle = COLORS.grassEdge;
  c.lineWidth = 10;
  c.strokeRect(ox + 5, oy + 5, L - 10, W - 10);

  // Goals sit behind the goal lines: draw their frames and nets now.
  drawGoal(c, ox - 6, oy, -1);
  drawGoal(c, ox + L + 6, oy, 1);

  // White markings.
  c.strokeStyle = COLORS.line;
  c.fillStyle = COLORS.line;
  c.lineWidth = 3;
  c.strokeRect(ox, oy, L, W);
  // Halfway line.
  c.beginPath();
  c.moveTo(ox + L / 2, oy);
  c.lineTo(ox + L / 2, oy + W);
  c.stroke();
  // Centre circle and spot.
  c.beginPath();
  c.arc(ox + L / 2, oy + W / 2, PITCH.centreR, 0, Math.PI * 2);
  c.stroke();
  c.beginPath();
  c.arc(ox + L / 2, oy + W / 2, 4, 0, Math.PI * 2);
  c.fill();

  for (const side of [0, 1]) {
    const gx = side === 0 ? ox : ox + L;
    const dir = side === 0 ? 1 : -1;
    const cy = oy + W / 2;
    // Penalty box and six-yard box.
    c.strokeRect(Math.min(gx, gx + dir * PITCH.boxDepth), cy - PITCH.boxHalf, PITCH.boxDepth, PITCH.boxHalf * 2);
    c.strokeRect(Math.min(gx, gx + dir * PITCH.sixDepth), cy - PITCH.sixHalf, PITCH.sixDepth, PITCH.sixHalf * 2);
    // Penalty spot and arc.
    c.beginPath();
    c.arc(gx + dir * PITCH.spotDist, cy, 4, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    const arcC = { x: gx + dir * PITCH.spotDist, y: cy };
    const a0 = side === 0 ? -Math.PI / 3 : Math.PI - Math.PI / 3;
    const a1 = side === 0 ? Math.PI / 3 : Math.PI + Math.PI / 3;
    c.arc(arcC.x, arcC.y, 92, a0, a1, side === 1);
    c.stroke();
    // Corner arcs: only the quarter inside the pitch. Left goal line
    // opens to the right, right goal line to the left.
    const corners =
      side === 0
        ? [
            { x: gx, y: oy, a0: 0, a1: Math.PI / 2 },
            { x: gx, y: oy + W, a0: -Math.PI / 2, a1: 0 },
          ]
        : [
            { x: gx, y: oy, a0: Math.PI / 2, a1: Math.PI },
            { x: gx, y: oy + W, a0: Math.PI, a1: Math.PI * 1.5 },
          ];
    for (const cnr of corners) {
      c.beginPath();
      c.arc(cnr.x, cnr.y, PITCH.cornerR, cnr.a0, cnr.a1);
      c.stroke();
    }
  }

  return layer;
}

/** One goal: white posts, a net box behind the line, and netting lines. */
function drawGoal(c, lineX, oy, dir) {
  const cy = oy + PITCH.wid / 2;
  const half = PITCH.goalHalf;
  const depth = PITCH.netDepth;
  const backX = lineX + dir * depth;

  // Net box.
  c.fillStyle = 'rgba(255,255,255,0.08)';
  c.fillRect(Math.min(lineX, backX), cy - half, depth, half * 2);
  // Netting: fine horizontal lines across the box, and verticals.
  c.strokeStyle = 'rgba(255,255,255,0.28)';
  c.lineWidth = 1;
  for (let y = cy - half; y <= cy + half; y += 9) {
    c.beginPath();
    c.moveTo(lineX, y);
    c.lineTo(backX, y);
    c.stroke();
  }
  for (let x = 0; x <= depth; x += 8) {
    c.beginPath();
    c.moveTo(lineX + dir * x, cy - half);
    c.lineTo(lineX + dir * x, cy + half);
    c.stroke();
  }
  // Posts and crossbar: thick white, with a dark outline so they read
  // against the stands.
  c.strokeStyle = '#0b0f19';
  c.lineWidth = 9;
  c.beginPath();
  c.moveTo(lineX, cy - half);
  c.lineTo(lineX, cy + half);
  c.stroke();
  c.strokeStyle = '#ffffff';
  c.lineWidth = 6;
  c.beginPath();
  c.moveTo(lineX, cy - half);
  c.lineTo(lineX, cy + half);
  c.stroke();
}
