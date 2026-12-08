// input.js — keyboard and mouse, mapped to game actions.
//
// Keys are mapped to named actions so the rest of the game never looks at
// raw key codes. Each frame the game asks isDown / wasPressed /
// wasReleased and then calls endFrame() to clear the one-frame edges.

const KEY_ACTIONS = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  KeyX: 'pass',
  KeyJ: 'pass',
  KeyC: 'shoot',
  KeyK: 'shoot',
  Space: 'shoot',
  ShiftLeft: 'sprint',
  ShiftRight: 'sprint',
  KeyL: 'sprint',
  Tab: 'switch',
  KeyQ: 'switch',
  KeyP: 'pause',
  Escape: 'pause',
  Enter: 'confirm',
  NumpadEnter: 'confirm',
  KeyH: 'help',
  KeyM: 'mute',
};

/**
 * @param {HTMLCanvasElement} canvas  the game canvas (fixed internal size)
 */
export function createInput(canvas) {
  const down = new Set();
  const pressed = new Set();
  const released = new Set();
  const clicks = []; // { x, y } in canvas pixels
  let mouse = { x: 0, y: 0 };
  let anyKeyListener = null;

  window.addEventListener('keydown', (e) => {
    const action = KEY_ACTIONS[e.code];
    if (anyKeyListener) anyKeyListener();
    if (!action) return;
    e.preventDefault(); // stop Tab moving focus and Space scrolling
    if (!down.has(action)) pressed.add(action);
    down.add(action);
  });
  window.addEventListener('keyup', (e) => {
    const action = KEY_ACTIONS[e.code];
    if (!action) return;
    e.preventDefault();
    down.delete(action);
    released.add(action);
  });
  window.addEventListener('blur', () => down.clear());

  function toCanvas(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  }
  canvas.addEventListener('mousedown', (e) => {
    if (anyKeyListener) anyKeyListener();
    clicks.push(toCanvas(e));
  });
  canvas.addEventListener('mousemove', (e) => {
    mouse = toCanvas(e);
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  return {
    isDown: (action) => down.has(action),
    wasPressed: (action) => pressed.has(action),
    wasReleased: (action) => released.has(action),
    /** Movement as a vector from the four direction actions. Diagonal
     *  movement is normalised by the caller (players.js clamps magnitude). */
    moveVector() {
      const x = (down.has('right') ? 1 : 0) - (down.has('left') ? 1 : 0);
      const y = (down.has('down') ? 1 : 0) - (down.has('up') ? 1 : 0);
      return { x, y };
    },
    takeClicks() {
      return clicks.splice(0, clicks.length);
    },
    mouse: () => mouse,
    /** Called on the first key or click: browsers only allow audio after one. */
    onAnyInput(fn) {
      anyKeyListener = fn;
    },
    endFrame() {
      pressed.clear();
      released.clear();
    },
  };
}
