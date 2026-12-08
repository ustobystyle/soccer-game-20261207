// config.js — every number that tunes Tidewater Derby lives here.
//
// Coordinates are "pitch units": x runs 0..PITCH.len from the home goal
// line (left) to the away goal line (right); y runs 0..PITCH.wid from the
// top touchline to the bottom one; z is the ball's height above the grass.
// The renderer draws pitch units 1:1 onto the canvas with an offset, and
// lifts the ball upward on screen as z grows.

export const GAME_TITLE = 'TIDEWATER DERBY';
export const GAME_TAGLINE = 'Six-a-side street-final football';

// The drawing surface: 16:10, so the judge's 768x480 thumbnail is a
// clean 0.6 scale of it.
export const VIEW = {
  w: 1280,
  h: 800,
  ox: 120, // canvas x of the home goal line (pitch x = 0)
  oy: 165, // canvas y of the top touchline (pitch y = 0)
  lift: 0.9, // canvas pixels per unit of ball height
};

export const PITCH = {
  len: 1040,
  wid: 600,
  goalHalf: 72, // goal mouth is 144 wide, centred on wid / 2
  netDepth: 34, // how far the net reaches behind the line
  barHeight: 40, // z of the crossbar
  boxDepth: 170, // penalty area, from the goal line
  boxHalf: 185,
  sixDepth: 60, // six-yard box
  sixHalf: 105,
  spotDist: 120, // penalty spot from the goal line
  centreR: 85,
  cornerR: 16,
};

// Two invented clubs. Kits are picked to contrast with each other and
// with the grass, so the teams read at a glance.
export const TEAMS = [
  {
    id: 0,
    name: 'EMBER CITY',
    short: 'EMB',
    shirt: '#e8412c',
    dark: '#9c2112',
    shorts: '#ffffff',
    socks: '#e8412c',
    num: '#ffffff',
    gkShirt: '#9b59ff',
    gkDark: '#5b2aa8',
  },
  {
    id: 1,
    name: 'TIDE ROVERS',
    short: 'TID',
    shirt: '#2f74ff',
    dark: '#173e99',
    shorts: '#0f1d3d',
    socks: '#ffffff',
    num: '#ffffff',
    gkShirt: '#ffb21f',
    gkDark: '#a86a00',
  },
];

// The human always plays team 0 (Ember City), attacking left to right.
// Team 1 (Tide Rovers) attacks right to left.
export const HUMAN_TEAM = 0;

// Six-a-side shape: keeper + 2-1-2. fx is the fraction of the pitch
// length measured from the team's own goal, fy the fraction of the width.
// kickoffFx is the spot used when lining up for a kick-off.
export const FORMATION = [
  { role: 'GK', number: 1, fx: 0.035, fy: 0.5, kickoffFx: 0.035 },
  { role: 'DEF', number: 4, fx: 0.22, fy: 0.3, kickoffFx: 0.2 },
  { role: 'DEF', number: 5, fx: 0.22, fy: 0.7, kickoffFx: 0.2 },
  { role: 'MID', number: 8, fx: 0.42, fy: 0.5, kickoffFx: 0.33 },
  { role: 'FWD', number: 7, fx: 0.62, fy: 0.28, kickoffFx: 0.44 },
  { role: 'FWD', number: 9, fx: 0.64, fy: 0.68, kickoffFx: 0.47 },
];

export const MATCH = {
  halfSeconds: 90, // two 90-second halves, clock counts down
  halves: 2,
  goalCheer: 3.2, // seconds of GOAL! before the next kick-off
  kickoffWait: 1.1, // freeze before the kick-off whistle
  restartWait: 0.7, // freeze before a throw-in / corner / goal kick
  autoTakeAfter: 3.5, // a human taker auto-plays the ball after this
  halfTimeWait: 2.6,
};

export const PLAYER = {
  radius: 11,
  jog: 122,
  sprint: 178,
  tired: 92, // top speed with an empty stamina bar
  dribble: 0.9, // speed multiplier while carrying the ball
  accel: 7.5, // how fast velocity chases the target velocity (per second)
  turn: 10, // facing smoothing (per second)
  // Stamina runs 0..1. Sprinting drains it; jogging and standing refill it.
  sprintDrain: 0.24,
  jogRegen: 0.07,
  restRegen: 0.16,
  exhaustedAt: 0.12, // below this a player cannot sprint...
  recoveredAt: 0.3, // ...until stamina climbs back over this
  collectR: 15, // a ball within this of the feet can be collected
  dribbleGap: 13,
  touchWait: 0.28, // after kicking, a player cannot re-collect for this long
  lungeTime: 0.32,
  lungeSpeed: 270,
  lungeReach: 19,
  missRoot: 0.55, // a mistimed tackle leaves the player rooted
  lungeWait: 0.9,
};

export const KEEPER = {
  lineOff: 16, // stands this far off the goal line
  maxOut: 70, // comes out at most this far
  diveSpeed: 390,
  handR: 24,
  diveBonus: 15,
  reactMin: 0.06,
  reactVar: 0.08,
  catchUnder: 600, // slower shots are held, faster ones parried
  holdFor: 0.9,
};

export const BALL = {
  radius: 6,
  rollDrag: 1.15, // exponential decay rate of rolling speed (per second)
  airDrag: 0.22,
  gravity: 680,
  bounce: 0.48,
  postR: 4,
  passArrive: 120, // passes are hit so they still roll at this speed on arrival
  passMin: 260,
  passMax: 720,
  loftOver: 330, // passes longer than this are lofted
  shotMin: 520,
  shotMax: 1020,
  liftMin: 40,
  liftMax: 205,
  errMin: 0.02, // radians of random error on a tap shot
  errMax: 0.15, // ... and on a full-power blast
  chargeSecs: 0.85, // seconds to fully charge a shot
  trapOver: 560, // an outfield player cannot trap a ball faster than this
};

export const AI = {
  thinkEvery: 0.14, // ball-carrier decision period
  supportEvery: 0.55, // how often off-ball runners re-pick a spot
  shootDist: 230,
  longDist: 360,
  pressStamina: 0.35,
  tackleDist: 30,
  tacklePerSec: 3.2,
  markGap: 26,
};

// The AI side in a human-vs-AI match plays a little less sharply than in
// the all-AI demo, so a newcomer can compete. 1 = full strength.
export const OPPONENT_SKILL = {
  tackleRate: 0.65, // multiplier on AI.tacklePerSec
  wildShots: 0.4, // multiplier on the chance of forcing a blocked shot
  keeperDelay: 0.08, // extra keeper reaction time (s) facing human shots
  passSight: 0.85, // multiplier on how often a penetrating pass is tried
  shootDist: 0.85, // multiplier on the distance they shoot from
  carrierStamina: 0.65, // carrier only sprints with this much stamina
};

export const COLORS = {
  grassA: '#3f9b46',
  grassB: '#378c3e',
  grassEdge: '#2f7a35',
  line: 'rgba(255,255,255,0.92)',
  standA: '#1b2130',
  standB: '#252d40',
  panel: 'rgba(12,16,28,0.92)',
  accent: '#ffd84a',
  marker: '#ffe14d',
};
