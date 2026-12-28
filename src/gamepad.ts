// A game controller (a PlayStation 4's, or any the browser gives the standard
// layout): reading it, and moving about a card's buttons and menus with it.
// What it does in Falcon 3D is in falcon3d.ts.

// L is L1 or L2, R is R1 or R2.
export type PadButton = 'cross' | 'circle' | 'triangle' | 'options' | 'up' | 'down' | 'left' | 'right' | 'l' | 'r';
const BUTTONS: [PadButton, number[]][] = [
  ['cross', [0]],
  ['circle', [1]],
  ['triangle', [3]],
  ['l', [4, 6]],
  ['r', [5, 7]],
  ['options', [9]],
  ['up', [12]],
  ['down', [13]],
  ['left', [14]],
  ['right', [15]],
];
const DEAD = 0.15; // a stick at rest is seldom quite in the middle
const PULLED = 0.3; // how far a trigger is pulled to count

export interface Pad {
  // The sticks, -1 to 1 each way: right and down.
  left: [number, number];
  right: [number, number];
  held: Set<PadButton>;
  hit: Set<PadButton>; // pressed since the last reading
}

// Round the middle, not each way apart, so that a diagonal stays one.
function stick(x = 0, y = 0): [number, number] {
  const r = Math.hypot(x, y);
  if (r <= DEAD) return [0, 0];
  const k = Math.min(1, (r - DEAD) / (1 - DEAD)) / r;
  return [x * k, y * k];
}

let before = new Set<PadButton>();

// The controllers as they are now, taken together; null with none. A browser
// shows one only once a button on it has been pressed.
export function readPad(): Pad | null {
  const pads = (navigator.getGamepads?.() ?? []).filter((p): p is Gamepad => !!p?.connected);
  if (!pads.length) {
    before = new Set();
    return null;
  }
  const pad: Pad = { left: [0, 0], right: [0, 0], held: new Set(), hit: new Set() };
  const further = (a: [number, number], b: [number, number]) => (Math.hypot(...b) > Math.hypot(...a) ? b : a);
  for (const { axes, buttons } of pads) {
    pad.left = further(pad.left, stick(axes[0], axes[1]));
    pad.right = further(pad.right, stick(axes[2], axes[3]));
    for (const [name, at] of BUTTONS) {
      if (at.some((i) => buttons[i] && (buttons[i].pressed || buttons[i].value > PULLED))) pad.held.add(name);
    }
  }
  for (const b of pad.held) if (!before.has(b)) pad.hit.add(b);
  before = pad.held;
  return pad;
}

export type Way = 'up' | 'down' | 'left' | 'right';

const controls = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('button, select, input, a[href]')]
  .filter((e) => !(e as HTMLButtonElement).disabled && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden');

const focused = (root: HTMLElement) => {
  const e = document.activeElement;
  return e instanceof HTMLElement && e !== root && root.contains(e) ? e : null;
};

// Where to start with nothing focused: the card's own button, or its first control.
const first = (root: HTMLElement) => root.querySelector<HTMLElement>('.herd-buttons button') ?? controls(root)[0];

const show = (e: HTMLElement | undefined) => {
  e?.focus();
  e?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
};

// Left or right on a menu or a slider changes it; true if it did.
function change(e: HTMLElement, by: number, round = false): boolean {
  if (e instanceof HTMLSelectElement) {
    const n = e.options.length;
    const to = round ? (e.selectedIndex + by + n) % n : Math.max(0, Math.min(n - 1, e.selectedIndex + by));
    if (to !== e.selectedIndex) {
      e.selectedIndex = to;
      e.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return true;
  }
  if (e instanceof HTMLInputElement && e.type === 'range') {
    e.value = String(+e.value + by * 5);
    e.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  return false;
}

// To the nearest control that way, or along the menu or slider that has the focus.
export function padMove(root: HTMLElement, way: Way): void {
  const from = focused(root);
  if (!from) {
    show(first(root));
    return;
  }
  const across = way === 'left' || way === 'right';
  const sign = way === 'right' || way === 'down' ? 1 : -1;
  if (across && change(from, sign)) return;
  const a = from.getBoundingClientRect();
  let best: HTMLElement | undefined;
  let least = Infinity;
  for (const e of controls(root)) {
    if (e === from) continue;
    const b = e.getBoundingClientRect();
    const dx = b.left + b.width / 2 - a.left - a.width / 2;
    const dy = b.top + b.height / 2 - a.top - a.height / 2;
    const ahead = sign * (across ? dx : dy);
    if (ahead < 2) continue;
    // How far to the side of it, none while the two overlap.
    const aside = Math.max(0, across ? Math.max(a.top - b.bottom, b.top - a.bottom) : Math.max(a.left - b.right, b.left - a.right));
    // Left and right stay on their own row.
    if (across && aside > 0) continue;
    const cost = ahead + 4 * aside + 0.1 * Math.abs(across ? dy : dx);
    if (cost < least) {
      least = cost;
      best = e;
    }
  }
  if (best) show(best);
  else if (!across) root.scrollBy({ top: sign * 80 }); // text past the last control
}

// Chooses what has the focus: presses it, ticks it, or takes a menu's next choice.
export function padChoose(root: HTMLElement): void {
  const e = focused(root);
  if (!e) show(first(root));
  else if (!(e instanceof HTMLSelectElement && change(e, 1, true))) e.click();
}
