// The controls: how the landing page takes the scroll wheel, the pointer and
// the fingers, and how Falcon 3D steers, each kept apart, with the list of
// what every key, button and gesture does: on the landing page's Controls tab
// and on Falcon 3D's own settings.

// What a gesture does to the landing page's 3D view: turn it round the
// flock, come closer or stand back, hunt the flock with the pointer, or nothing.
export type ViewAction = 'turn' | 'zoom' | 'hunt' | 'none';
export type Gesture = 'move' | 'drag' | 'hold' | 'wheel' | 'swipe' | 'pinch';

// Each gesture, and what it may do: hunting needs a pointer to flee.
export const GESTURES: { key: Gesture; name: string; hint: string; can: ViewAction[] }[] = [
  { key: 'move', name: 'Pointer', hint: 'Moving the mouse or trackpad pointer, no button held: toward an edge of the screen turns the view that way, the middle keeps still, and a press hunts at once', can: ['none', 'turn'] },
  { key: 'drag', name: 'Drag', hint: 'A drag with the mouse, the trackpad clicked or a finger', can: ['turn', 'zoom', 'hunt', 'none'] },
  { key: 'hold', name: 'Hold, drag', hint: 'Press and keep still for a moment, then move', can: ['hunt', 'turn', 'zoom', 'none'] },
  { key: 'wheel', name: 'Mouse wheel', hint: 'A mouse\'s scroll wheel', can: ['zoom', 'turn', 'none'] },
  { key: 'swipe', name: 'Two fingers', hint: 'A two-finger swipe on a trackpad', can: ['turn', 'zoom', 'none'] },
  { key: 'pinch', name: 'Pinch', hint: 'A pinch on a trackpad or a touchscreen (or Ctrl and the wheel)', can: ['zoom', 'none'] },
];
export const ACTION_NAMES: Record<ViewAction, string> = {
  turn: 'Turns the view',
  zoom: 'Zooms',
  hunt: 'Hunts',
  none: 'Nothing',
};

// What a gesture does while flying in Falcon 3D, behind the bird or through
// its eyes: steer it, attack, look about (see Head in raptor-camera.ts), or
// grab (with Grab by hand on), or nothing. Attacking is 'dive' here, as in the settings people have saved. On
// its view of the whole flock, the landing page's gestures hold.
export type FlyAction = 'steer' | 'dive' | 'look' | 'grab' | 'none';
export type FlyGesture = 'move' | 'press' | 'right' | 'swipe' | 'finger' | 'second';
const FLY_GESTURES: { key: FlyGesture; hint: string; can: FlyAction[] }[] = [
  { key: 'move', hint: 'Moving the mouse or trackpad pointer: the further from the middle of the screen, the harder the bird turns, climbs or sinks; the arrows still work', can: ['steer', 'none'] },
  { key: 'press', hint: 'The mouse button, or the trackpad clicked, held; to look around, drag', can: ['dive', 'grab', 'look', 'none'] },
  { key: 'right', hint: 'The right mouse button, or a two-finger click, held; to look around, drag. The bird flies on straight meanwhile', can: ['look', 'dive', 'grab', 'none'] },
  { key: 'swipe', hint: 'A two-finger swipe on a trackpad', can: ['look', 'none'] },
  { key: 'finger', hint: 'A finger put down and moved: steering is as on a stick centred where it landed. With Tilt steers, a touch does what a second finger does', can: ['steer', 'look', 'none'] },
  { key: 'second', hint: 'Another finger, while the first is down; to look around, move it', can: ['dive', 'grab', 'look', 'none'] },
];
const FLY_NAMES: Record<FlyAction, string> = { steer: 'Steers', dive: 'Attacks', look: 'Looks around', grab: 'Grabs', none: 'Nothing' };

export interface ControlOptions {
  // What each gesture does to the landing page's 3D view. A mouse wheel and
  // a trackpad's swipe both come as scrolling; WheelKind tells them apart.
  gestures: Record<Gesture, ViewAction>;
  // Which way a drag or a swipe turns the view (or looks about behind a bird
  // of prey), across and up and down. False, it moves the scene: what is in
  // view follows the fingers, as a map does. True, it turns the camera: the
  // view goes the way the fingers do, as with a game's stick. The arrows keep
  // their way.
  invertX: boolean;
  invertY: boolean;
}
// How Falcon 3D shows the aim, besides the gold ring on the bird it could catch:
// nothing more; a dot where the bird of prey is flying; a square there that
// shrinks to the ring as the bird comes near; or a circle there, as wide as it
// catches (see drawFlight in falcon3d.ts).
export type Aim = 'ring' | 'dot' | 'square' | 'circle';
const AIMS: [Aim, string][] = [
  ['ring', 'Ring'],
  ['dot', 'Ring and flight dot'],
  ['square', 'Ring and closing square'],
  ['circle', 'Strike circle'],
];

export interface FalconOptions {
  // Falcon 3D: what each gesture does while flying.
  gestures: Record<FlyGesture, FlyAction>;
  // Falcon 3D, on a phone or tablet: tipping it steers, as a steering wheel
  // (turn) and leaning its top toward you (climb) or away (sink), from the
  // way it is held when the level starts.
  tilt: boolean;
  // Falcon 3D: pushing up (↑, the pointer above the middle, a finger moved
  // up) sinks instead of climbing, as a pilot's stick does.
  invertClimb: boolean;
  // Falcon 3D: how far the pointer or a finger moves for a full turn, 0.5
  // (twice as far) to 2 (half as far).
  sensitivity: number;
  aim: Aim;
  // Falcon 3D: a bird within reach is not caught by itself; the player has to
  // grab it, at the right moment (X, or a gesture that grabs).
  grab: boolean;
}

const KEY = 'flocksim.controls';
const FALCON_KEY = 'flocksim.falcon3d.controls';
const DEFAULT_GESTURES: Record<Gesture, ViewAction> = { move: 'none', drag: 'turn', hold: 'hunt', wheel: 'zoom', swipe: 'turn', pinch: 'zoom' };
const DEFAULT_FLY: Record<FlyGesture, FlyAction> = { move: 'steer', press: 'dive', right: 'look', swipe: 'look', finger: 'steer', second: 'dive' };
const FALCON_DEFAULTS: Omit<FalconOptions, 'gestures'> = { tilt: false, invertClimb: false, sensitivity: 1, aim: 'ring', grab: false };

const read = (key: string): Record<string, unknown> | null => {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null');
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
};
const write = (key: string, value: object) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Blocked storage: the options last until the page closes.
  }
};

export const controlOptions: ControlOptions = loadControls();
export const falconOptions: FalconOptions = loadFalcon();

function loadControls(): ControlOptions {
  const saved = read(KEY) ?? {};
  const g = { ...DEFAULT_GESTURES, ...((saved.gestures as object) ?? {}) } as Record<Gesture, ViewAction>;
  for (const { key, can } of GESTURES) if (!can.includes(g[key])) g[key] = DEFAULT_GESTURES[key];
  return { gestures: g, invertX: saved.invertX === true, invertY: saved.invertY === true };
}

// What a drag of the fingers is multiplied by, across and down, to turn the view.
// Moving the scene, what is in view follows the fingers both ways: dragged right it
// moves right, dragged down it moves down (so the view tilts up).
export const dragSign = (): { x: number; y: number } => ({ x: controlOptions.invertX ? -1 : 1, y: controlOptions.invertY ? 1 : -1 });

function loadFalcon(): FalconOptions {
  // Kept with the landing page's, before Falcon 3D had settings of its own.
  const saved = read(FALCON_KEY) ?? read(KEY) ?? {};
  const o = { ...FALCON_DEFAULTS, ...saved } as FalconOptions;
  // The landing page's gestures, if these are from before, are not its own.
  const own = read(FALCON_KEY)?.gestures as object | undefined;
  const g = { ...DEFAULT_FLY, ...own } as Record<FlyGesture, FlyAction>;
  // Whether the pointer steers was a tick box, before it had a menu.
  if (!own && saved.pointerSteer === false) g.move = 'none';
  for (const { key, can } of FLY_GESTURES) if (!can.includes(g[key]) || (g[key] === 'grab' && o.grab !== true)) g[key] = DEFAULT_FLY[key];
  return {
    gestures: g,
    tilt: !!o.tilt,
    invertClimb: !!o.invertClimb,
    sensitivity: Math.min(2, Math.max(0.5, Number(o.sensitivity) || 1)),
    aim: AIMS.some(([a]) => a === o.aim) ? o.aim : FALCON_DEFAULTS.aim,
    grab: o.grab === true,
  };
}

const save = (section: Section) => (section === 'watch' ? write(KEY, controlOptions) : write(FALCON_KEY, falconOptions));

// Whether the device can tell how it is tipped. A desktop's browser has the
// event too but never fires it, so only a touchscreen is asked.
export const canTilt = typeof DeviceOrientationEvent !== 'undefined' && matchMedia('(pointer: coarse)').matches;

// iOS asks before a page may read how the device is tipped, and only from a
// tap or a click: true once allowed (at once where nothing asks).
export async function allowTilt(): Promise<boolean> {
  const ask = (DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission;
  if (typeof ask !== 'function') return true;
  try {
    return (await ask.call(DeviceOrientationEvent)) === 'granted';
  } catch {
    return false;
  }
}

export function resetControlOptions(): void {
  controlOptions.gestures = { ...DEFAULT_GESTURES };
  controlOptions.invertX = false;
  controlOptions.invertY = false;
  save('watch');
}
export function resetFalconOptions(): void {
  Object.assign(falconOptions, FALCON_DEFAULTS, { gestures: { ...DEFAULT_FLY } });
  save('falcon');
  // And those it shares with the landing page: all it shows, so not the hold.
  controlOptions.gestures = { ...DEFAULT_GESTURES, hold: controlOptions.gestures.hold };
  controlOptions.invertX = false;
  controlOptions.invertY = false;
  save('watch');
}

// Tells a mouse wheel from a trackpad's two-finger swipe. A pinch
// comes as a wheel with Ctrl held. A trackpad scrolls sideways too and in
// small smooth steps; where the browser still gives the old wheelDelta, a
// trackpad's is -3 times deltaY and a wheel's a multiple of 120. A gesture
// keeps what it was taken for until the scrolling stops for a moment, so a
// swipe's last small steps do not turn into a zoom.
export class WheelKind {
  private last = -Infinity;
  private trackpad = false;

  isTrackpad(e: WheelEvent): boolean {
    const now = e.timeStamp;
    if (now - this.last > 250) {
      const legacy = (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY;
      if (e.deltaMode !== 0) this.trackpad = false;
      else if (e.deltaX !== 0) this.trackpad = true;
      else if (legacy) this.trackpad = Math.abs(legacy + 3 * e.deltaY) < 1;
      else this.trackpad = !Number.isInteger(e.deltaY) || Math.abs(e.deltaY) < 40;
    } else if (e.deltaX !== 0 && e.deltaMode === 0) {
      this.trackpad = true;
    }
    this.last = now;
    return this.trackpad;
  }
}

// What each device does, for the list.
export type Device = 'keyboard' | 'mouse' | 'trackpad' | 'touch' | 'controller';
const DEVICES: [Device, string][] = [
  ['keyboard', 'Keyboard'],
  ['mouse', 'Mouse'],
  ['trackpad', 'Trackpad'],
  ['touch', 'Touch'],
  ['controller', 'Gamepad'], // Falcon 3D's only
];
export type Section = 'watch' | 'falcon';

const WATCH: Record<Device, [string, string][]> = {
  keyboard: [
    ['← → ↑ ↓', 'Turn the 3D view; following a bird of prey, look around or circle it'],
    ['+ −', 'Come closer or stand back (3D)'],
    ['Home', 'Back to the first view, spinning again (3D)'],
    ['Tab', 'Change the camera (3D): the whole flock, or with each bird of prey'],
    ['C', 'Change the angle on a bird of prey (3D): behind, through its eyes, side, front, above, below, flyby'],
    ['Space', 'Pause or resume'],
    ['R', 'Start the birds again'],
    ['S', 'Show or hide the settings'],
    ['M', 'Sound on or off'],
    ['B', 'Change the kind of bird'],
    ['T', 'Change the time of day'],
    ['W', 'Change the weather (3D)'],
    ['Y', 'Change the season (3D)'],
    ['L', 'Change the landscape (3D)'],
    ['D', 'Change the detail of the ground close by (3D)'],
    ['G', 'Play Falcon 3D'],
    ['I', 'About FlockSim'],
  ],
  mouse: [],
  trackpad: [],
  touch: [],
  controller: [],
};

// The pointer's part of the list: each gesture with its menu (what it does
// to the 3D view, chosen there), then what is fixed.
interface Menu {
  hint: string;
  can: [value: string, text: string][];
  value: string;
  set(value: string): void;
}
type Row = [input: string, does: string | Menu];
const VIEW_GESTURE_NAMES: Record<Device, Partial<Record<Gesture, string>>> = {
  keyboard: {},
  mouse: { move: 'Pointer toward an edge', drag: 'Drag', hold: 'Press, hold still, then move', wheel: 'Wheel' },
  trackpad: { move: 'Pointer toward an edge', swipe: 'Two-finger swipe', pinch: 'Pinch', drag: 'Click and drag', hold: 'Click, hold still, then move' },
  touch: { drag: 'Drag', hold: 'Press and hold, then move', pinch: 'Pinch' },
  controller: {},
};
function viewMenu(gesture: Gesture, hunts = true): Menu {
  const { hint, can } = GESTURES.find((g) => g.key === gesture)!;
  const value = controlOptions.gestures[gesture];
  return {
    hint,
    can: can.filter((a) => hunts || a !== 'hunt' || a === value).map((a) => [a, ACTION_NAMES[a]]),
    value,
    set(v) {
      controlOptions.gestures = { ...controlOptions.gestures, [gesture]: v as ViewAction };
      save('watch');
    },
  };
}
function watchGestures(d: Device): Row[] {
  const g = controlOptions.gestures;
  const out: Row[] = [];
  for (const [gesture, name] of Object.entries(VIEW_GESTURE_NAMES[d]) as [Gesture, string][]) out.push([name, viewMenu(gesture)]);
  if (d === 'keyboard') return out;
  if (d !== 'touch' && g.move === 'turn') out.splice(1, 0, ['Press', 'Hunt, at once']);
  out.push([`${d === 'trackpad' && g.swipe === 'turn' ? 'Drag or swipe' : 'Drag'}, following a bird of prey`, 'Look around or circle it']);
  if (d === 'touch') out.push(['Bird and angle buttons', 'Follow a bird of prey (3D), and change the angle on it']);
  out.push([d === 'touch' ? 'Touch, in 2D' : 'Press, in 2D', 'Hunt']);
  out.push([d === 'touch' ? 'Double-tap' : 'Double-click', 'Back to the first view, spinning again (3D)']);
  return out;
}

const FALCON: Record<Device, [string, string][]> = {
  keyboard: [
    ['← →', 'Turn'],
    ['↑ ↓', 'Climb and sink (the other way round with Inverted climb axis)'],
    ['Space', 'Attack: dive on a bird below, sprint after one level with you, or swoop up at one out of a dive (the hawk and the eagles only dive). Steer down with it held, and it always dives'],
    ['X', 'Grab the bird, with Grab by hand on: while attacking, as it comes within reach'],
    ['C or Tab', 'Change the camera'],
    ['Esc', 'Pause'],
    ['S', 'Settings, paused: the controls, the sound and the scene'],
    ['M', 'Sound on or off'],
    ['T', 'Change the time of day'],
    ['W', 'Change the weather'],
    ['Y', 'Change the season, in free flight'],
  ],
  mouse: [
    ['Camera and cog buttons', 'Change the camera, settings'],
  ],
  trackpad: [
    ['Hold Space', 'Attack'],
    ['Camera and cog buttons', 'Change the camera, settings'],
  ],
  touch: [
    ['Tip the device (with Tilt steers)', 'Steer: like a steering wheel to turn, its top toward you to climb'],
    ['Hold the Attack button', 'Attack'],
    ['Grab button (with Grab by hand)', 'Grab: tap it, or slide the thumb onto it from Attack'],
    ['Camera, ❚❚ and cog buttons', 'Change the camera, pause, settings'],
  ],
  controller: [
    ['Left stick', 'Turn, climb and sink (the other way round with Inverted climb axis)'],
    ['Right stick', 'Look around; let go and it looks ahead again. With the camera on the whole flock, turn the view'],
    ['△', 'Change the camera'],
    ['○', 'Pause'],
    ['OPTIONS', 'Settings, and back again'],
    ['In menus: D-pad or left stick', 'Move; left and right change a menu or a slider'],
    ['In menus: ✕, L1 or L2', 'Choose'],
    ['In menus: ○', 'Back'],
  ],
};
// Falcon 3D's gestures while flying, each with its menu, then what is fixed.
function flyGestures(d: Device): Row[] {
  const names: Record<Device, Partial<Record<FlyGesture, string>>> = {
    keyboard: {},
    mouse: { move: 'Move the pointer', press: 'Hold the button', right: 'Hold the right button, drag' },
    trackpad: { move: 'Move the pointer', swipe: 'Two-finger swipe', press: 'Click and hold', right: 'Two-finger click, hold and drag' },
    touch: { finger: 'Put a finger down and move it', second: 'Hold a second finger' },
    // As the mouse's two buttons, and set with them.
    controller: { press: 'Hold L1 or L2', right: 'Hold R1 or R2' },
  };
  const menus = (Object.entries(names[d]) as [FlyGesture, string][]).map(([gesture, name]): Row => {
    const { hint, can } = FLY_GESTURES.find((g) => g.key === gesture)!;
    return [name, {
      hint,
      can: can.filter((a) => a !== 'grab' || falconOptions.grab).map((a) => [a, FLY_NAMES[a]]),
      value: falconOptions.gestures[gesture],
      set(v) {
        falconOptions.gestures = { ...falconOptions.gestures, [gesture]: v as FlyAction };
        save('falcon');
      },
    }];
  });
  return [...menus, ...FALCON[d]];
}
// And with its camera on the whole flock: the landing page's own, but for
// the press held still, which only hunts there.
const flockGestures = (d: Device): Row[] =>
  (Object.entries(VIEW_GESTURE_NAMES[d]) as [Gesture, string][]).filter(([g]) => g !== 'hold').map(([g, name]) => [name, viewMenu(g, false)]);

// The device to show first: the one this screen is most likely used with.
function likelyDevice(): Device {
  if (navigator.getGamepads?.().some((p) => p)) return 'controller';
  if (matchMedia('(hover: none)').matches) return 'touch';
  return 'mouse';
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
};

// The options and the list, as fieldsets: the landing page's ('watch', on its
// settings panel) or Falcon 3D's (on its own). `onChange` hears of a changed option.
export function createControlsPage(section: Section, onChange: () => void = () => {}): { root: HTMLElement; refresh(): void } {
  const root = el('div', 'controls-page');

  // The options.
  const options = el('fieldset');
  options.append(el('legend', '', 'Options'));
  const row = (label: string, hint: string, control: HTMLElement, wide = true) => {
    const r = el('label');
    r.title = hint;
    if (wide) r.classList.add('wide');
    r.append(el('span', '', label), control);
    options.append(r);
    return r;
  };
  // Which way a drag turns the 3D view, or looks around behind a bird: one
  // choice for the landing page and Falcon 3D. What each gesture does is
  // chosen in the list below, on the gesture's own row.
  const ways = new Map<'invertX' | 'invertY', HTMLSelectElement>();
  const addWays = () => {
    for (const [key, label, scene, camera] of [
      ['invertX', 'Look sideways', 'drag right and it moves right, so you look left', 'drag right and you look right'],
      ['invertY', 'Look up/down', 'drag down and it moves down, so you look up', 'drag down and you look down'],
    ] as const) {
      const menu = el('select');
      for (const [value, text] of [['scene', 'Moves scene'], ['camera', 'Turns camera']]) {
        const o = el('option', '', text);
        o.value = value;
        menu.append(o);
      }
      menu.addEventListener('change', () => {
        controlOptions[key] = menu.value === 'camera';
        save('watch');
        onChange();
      });
      row(label, `Looking around by dragging (mouse button held, trackpad clicked, or a finger) or with a two-finger swipe on a trackpad. Moves scene: what you see follows your fingers, as on a map; ${scene}. Turns camera: the view goes the way you push, as with a game's stick; ${camera}`, menu);
      ways.set(key, menu);
    }
  };
  const check = (label: string, hint: string, key: 'invertClimb' | 'tilt' | 'grab') => {
    const box = el('input');
    box.type = 'checkbox';
    box.addEventListener('change', async () => {
      // Tilt needs the device's leave first, asked for now, from the tap.
      if (key === 'tilt' && box.checked && !(await allowTilt())) {
        box.checked = false;
        tiltNote.hidden = false;
        return;
      }
      falconOptions[key] = box.checked;
      if (key === 'grab') grabGestures(box.checked);
      changed();
    });
    row(label, hint, box).classList.add('check');
    return box;
  };
  const falcon = section === 'falcon';
  // Built for both, so refresh() need not ask, but shown only in Falcon 3D.
  const shown = (r: HTMLElement | null) => {
    if (r && !falcon) r.remove();
  };
  const tiltBox = check('Tilt steers', 'Falcon 3D on a phone or tablet: tip it like a steering wheel to turn, lean its top toward you to climb; a touch then does what a second finger does', 'tilt');
  const tiltNote = el('p', 'controls-note', 'The device did not allow reading its tilt. On an iPhone or iPad, reload the page and allow Motion & Orientation access when asked.');
  tiltNote.hidden = true;
  options.append(tiltNote);
  if (!canTilt) tiltBox.closest('label')!.hidden = true;
  shown(tiltBox.closest('label'));
  shown(tiltNote);
  const invert = check('Inverted climb axis (flying)', 'Falcon 3D: ↑, or the pointer or a finger moved up, sinks instead of climbing, as a pilot\'s stick does', 'invertClimb');

  const sens = el('input');
  sens.type = 'range';
  sens.min = '0';
  sens.max = '100';
  sens.setAttribute('aria-label', 'Steering sensitivity');
  const sensOut = el('output');
  // 0.5 to 2, evenly by ratio: the middle is 1.
  const toSens = (v: number) => 0.5 * 4 ** (v / 100);
  const fromSens = (s: number) => Math.round((Math.log(s / 0.5) / Math.log(4)) * 100);
  sens.addEventListener('input', () => {
    falconOptions.sensitivity = Math.round(toSens(+sens.value) * 100) / 100;
    sensOut.textContent = falconOptions.sensitivity.toFixed(2);
    changed();
  });
  const sensRow = el('label');
  sensRow.title = 'Falcon 3D: how little the pointer, a finger or a controller\'s stick has to move to steer hard';
  sensRow.append(el('span', '', 'Steering'), sens, sensOut);
  options.append(sensRow);
  const aim = el('select');
  for (const [value, text] of AIMS) {
    const o = el('option', '', text);
    o.value = value;
    aim.append(o);
  }
  aim.addEventListener('change', () => {
    falconOptions.aim = aim.value as Aim;
    changed();
  });
  const grabBox = check('Grab by hand', 'Falcon 3D: a bird within reach is no longer caught by itself. While attacking, grab it at the right moment: X, the right mouse button (R1 or R2 on a controller), or the Grab button on a touchscreen. Too early, and the feet need a moment before the next try', 'grab');
  // The right button grabs once there is something to grab, and else looks around, unless set otherwise.
  const grabGestures = (on: boolean) => {
    const g = { ...falconOptions.gestures };
    if (on && g.right === 'look') g.right = 'grab';
    if (!on) for (const { key } of FLY_GESTURES) if (g[key] === 'grab') g[key] = DEFAULT_FLY[key];
    falconOptions.gestures = g;
    showList();
  };
  shown(grabBox.closest('label'));
  shown(row('Aim', 'Falcon 3D: a gold ring marks a bird you could catch. Flight dot: also where you are flying; bring it onto the ring. Closing square: also there, it shrinks to the ring as the bird comes within reach. Strike circle: as wide as you can catch, growing as the bird comes near; get the bird inside it', aim));
  shown(invert.closest('label'));
  shown(sensRow);
  addWays();

  // The list, for one device at a time, so it stays short.
  const list = el('fieldset');
  list.append(el('legend', '', 'Keys and gestures'));
  const device = el('select');
  device.setAttribute('aria-label', 'Show the controls for');
  for (const [value, text] of DEVICES) {
    if (value === 'controller' && !falcon) continue;
    const o = el('option', '', text);
    o.value = value;
    device.append(o);
  }
  device.value = !falcon && likelyDevice() === 'controller' ? 'mouse' : likelyDevice();
  const deviceRow = el('label', 'wide');
  deviceRow.append(el('span', '', 'Show for'), device);
  list.append(deviceRow);
  const tables = el('div', 'controls-lists');
  list.append(tables);
  function showList(): void {
    tables.replaceChildren();
    const d = device.value as Device;
    const addRows = (rows: Row[], about = '') => {
      const dl = el('dl', 'controls-list');
      for (const [input, does] of rows) {
        const dd = typeof does === 'string' ? el('dd', '', does) : el('dd', 'controls-choice');
        if (typeof does !== 'string') dd.append(choiceMenu(does, about + input));
        dl.append(el('dt', '', input), dd);
      }
      tables.append(dl);
    };
    if (section === 'watch') {
      addRows(d === 'keyboard' ? WATCH.keyboard : watchGestures(d));
    } else {
      addRows(flyGestures(d));
      const flock = flockGestures(d);
      if (flock.length) {
        tables.append(el('p', 'controls-head', 'With the camera on the whole flock'));
        addRows(flock, 'Whole flock: ');
      }
    }
    if (d === 'controller') {
      tables.append(el('p', 'controls-foot', 'L1 and L2 do what the mouse button does, R1 and R2 what the right mouse button does: a choice made here holds for both. Looking around is the right stick\'s.'));
    } else if (d !== 'keyboard') {
      tables.append(el('p', 'controls-foot', section === 'watch'
        ? 'A gesture does the same on every device that has it: a drag with the mouse, the trackpad or a finger.'
        : 'The whole flock\'s gestures, and which way looking around goes, are the same as on FlockSim\'s own page.'));
    }
  }
  // A gesture's menu: what it does.
  function choiceMenu({ hint, can, value, set }: Menu, name: string): HTMLSelectElement {
    const menu = el('select');
    menu.setAttribute('aria-label', name);
    menu.title = hint;
    for (const [v, text] of can) {
      const o = el('option', '', text);
      o.value = v;
      menu.append(o);
    }
    menu.value = value;
    menu.addEventListener('change', () => {
      set(menu.value);
      onChange();
      // Some rows follow from the choices (a press hunts at once while the pointer turns the view).
      showList();
      tables.querySelector<HTMLSelectElement>(`select[aria-label="${CSS.escape(name)}"]`)?.focus();
    });
    return menu;
  }
  device.addEventListener('change', showList);

  root.append(options, list);

  function refresh(): void {
    for (const [key, menu] of ways) menu.value = controlOptions[key] ? 'camera' : 'scene';
    showList();
    invert.checked = falconOptions.invertClimb;
    tiltBox.checked = falconOptions.tilt;
    aim.value = falconOptions.aim;
    grabBox.checked = falconOptions.grab;
    sens.value = String(fromSens(falconOptions.sensitivity));
    sensOut.textContent = falconOptions.sensitivity.toFixed(2);
  }
  function changed(): void {
    save(section);
    onChange();
  }
  refresh();
  return { root, refresh };
}
