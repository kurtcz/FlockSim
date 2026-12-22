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

export interface ControlOptions {
  // What each gesture does to the landing page's 3D view. A mouse wheel and
  // a trackpad's swipe both come as scrolling; WheelKind tells them apart.
  gestures: Record<Gesture, ViewAction>;
  // A drag or a swipe that turns the view (or looks about behind a bird of
  // prey) turns it the other way, across and up and down: by default the
  // view follows the fingers, as a map does; inverted, it turns the way the
  // fingers go, as a game's camera does. The arrows keep their way.
  invertX: boolean;
  invertY: boolean;
}
export interface FalconOptions {
  // Falcon 3D: the bird follows the mouse or trackpad pointer, as on a
  // stick centred on the screen.
  pointerSteer: boolean;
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
}

const KEY = 'flocksim.controls';
const FALCON_KEY = 'flocksim.falcon3d.controls';
const DEFAULT_GESTURES: Record<Gesture, ViewAction> = { move: 'none', drag: 'turn', hold: 'hunt', wheel: 'zoom', swipe: 'turn', pinch: 'zoom' };
const FALCON_DEFAULTS: FalconOptions = { pointerSteer: true, tilt: false, invertClimb: false, sensitivity: 1 };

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

// Which way a drag of the fingers turns the view: 1, as they go, or -1.
export const dragSign = (): { x: number; y: number } => ({ x: controlOptions.invertX ? -1 : 1, y: controlOptions.invertY ? -1 : 1 });

function loadFalcon(): FalconOptions {
  // Kept with the landing page's, before Falcon 3D had settings of its own.
  const saved = read(FALCON_KEY) ?? read(KEY) ?? {};
  const o = { ...FALCON_DEFAULTS, ...saved } as FalconOptions;
  return {
    pointerSteer: !!o.pointerSteer,
    tilt: !!o.tilt,
    invertClimb: !!o.invertClimb,
    sensitivity: Math.min(2, Math.max(0.5, Number(o.sensitivity) || 1)),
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
  Object.assign(falconOptions, FALCON_DEFAULTS);
  save('falcon');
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
export type Device = 'keyboard' | 'mouse' | 'trackpad' | 'touch';
const DEVICES: [Device, string][] = [
  ['keyboard', 'Keyboard'],
  ['mouse', 'Mouse'],
  ['trackpad', 'Trackpad'],
  ['touch', 'Touch'],
];
export type Section = 'watch' | 'falcon';

const WATCH: Record<Device, [string, string][]> = {
  keyboard: [
    ['← → ↑ ↓', 'Turn the 3D view; following a bird of prey, look around'],
    ['+ −', 'Come closer or stand back (3D)'],
    ['Home', 'Back to the first view, spinning again (3D)'],
    ['Tab', 'Change the camera (3D): the whole flock, or behind each bird of prey'],
    ['Space', 'Pause or resume'],
    ['R', 'Start the birds again'],
    ['S', 'Show or hide the settings'],
    ['M', 'Sound on or off'],
    ['B', 'Change the kind of bird'],
    ['T', 'Change the time of day'],
    ['W', 'Change the weather (3D)'],
    ['L', 'Change the landscape (3D)'],
    ['D', 'Change the detail of the ground close by (3D)'],
    ['G', 'Play Falcon 3D'],
    ['I', 'About FlockSim'],
  ],
  mouse: [],
  trackpad: [],
  touch: [],
};

// The pointer's part of the list: each gesture with its menu (what it does
// to the 3D view, chosen there), then what is fixed.
type Row = [input: string, does: string | Gesture];
function watchGestures(d: Device): Row[] {
  const g = controlOptions.gestures;
  const names: Record<Device, Partial<Record<Gesture, string>>> = {
    keyboard: {},
    mouse: { move: 'Pointer toward an edge', drag: 'Drag', hold: 'Press, hold still, then move', wheel: 'Wheel' },
    trackpad: { move: 'Pointer toward an edge', swipe: 'Two-finger swipe', pinch: 'Pinch', drag: 'Click and drag', hold: 'Click, hold still, then move' },
    touch: { drag: 'Drag', hold: 'Press and hold, then move', pinch: 'Pinch' },
  };
  const out: Row[] = [];
  for (const [gesture, name] of Object.entries(names[d]) as [Gesture, string][]) out.push([name, gesture]);
  if (d === 'keyboard') return out;
  if (d !== 'touch' && g.move === 'turn') out.splice(1, 0, ['Press', 'Hunt, at once']);
  out.push(['Drag, behind a bird of prey', 'Look around']);
  out.push([d === 'touch' ? 'Touch, in 2D' : 'Press, in 2D', 'Hunt']);
  out.push([d === 'touch' ? 'Double-tap' : 'Double-click', 'Back to the first view, spinning again (3D)']);
  return out;
}

const FALCON: Record<Device, [string, string][]> = {
  keyboard: [
    ['← →', 'Turn'],
    ['↑ ↓', 'Climb and sink (the other way round with Invert climb)'],
    ['Space', 'Dive, for a breath at a time: only a dive catches'],
    ['Tab', 'Change the camera'],
    ['Esc', 'Pause'],
    ['S', 'Settings, paused: the controls, the sound and the scene'],
    ['M', 'Sound on or off'],
    ['T', 'Change the time of day'],
    ['W', 'Change the weather'],
  ],
  mouse: [
    ['Move the pointer', 'Steer: the further from the middle of the screen, the harder it turns, climbs or sinks'],
    ['Hold the button', 'Dive'],
    ['Drag', 'Turn the view, with the camera on the whole flock'],    ['Camera and ⚙ buttons', 'Change the camera, settings'],
  ],
  trackpad: [
    ['Move the pointer', 'Steer: the further from the middle of the screen, the harder it turns, climbs or sinks'],
    ['Hold Space, or click and hold', 'Dive'],    ['Camera and ⚙ buttons', 'Change the camera, settings'],
  ],
  touch: [
    ['Tip the device (with Tilt steers)', 'Steer: like a steering wheel to turn, its top toward you to climb; a touch anywhere dives'],
    ['Put a finger down and move it', 'Steer, as on a stick centred where the finger landed'],
    ['Hold a second finger, or the Dive button', 'Dive'],
    ['Camera, ❚❚ and ⚙ buttons', 'Change the camera, pause, settings'],
  ],
};

// The device to show first: the one this screen is most likely used with.
function likelyDevice(): Device {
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
  // Which way a drag turns the landing page's 3D view. What each gesture
  // does is chosen in the list below, on the gesture's own row.
  const inverts = new Map<'invertX' | 'invertY', HTMLInputElement>();
  if (section === 'watch') {
    for (const [key, label, hint] of [
      ['invertX', 'Invert across', 'A drag or swipe that turns the view turns it the other way, left and right: the way the fingers go, not following them'],
      ['invertY', 'Invert up, down', 'A drag or swipe that turns the view tilts it the other way, up and down'],
    ] as const) {
      const box = el('input');
      box.type = 'checkbox';
      box.addEventListener('change', () => {
        controlOptions[key] = box.checked;
        changed();
      });
      row(label, hint, box).classList.add('check');
      inverts.set(key, box);
    }
  }
  const check = (label: string, hint: string, key: 'pointerSteer' | 'invertClimb' | 'tilt') => {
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
  const steer = check('Pointer steers', 'Falcon 3D: the bird follows the mouse or trackpad pointer; the arrows still work', 'pointerSteer');
  const tiltBox = check('Tilt steers', 'Falcon 3D on a phone or tablet: tip it like a steering wheel to turn, lean its top toward you to climb; a touch then dives', 'tilt');
  const tiltNote = el('p', 'controls-note', 'The device did not allow reading its tilt. On an iPhone or iPad, reload the page and allow Motion & Orientation access when asked.');
  tiltNote.hidden = true;
  options.append(tiltNote);
  if (!canTilt) tiltBox.closest('label')!.hidden = true;
  shown(steer.closest('label'));
  shown(tiltBox.closest('label'));
  shown(tiltNote);
  const invert = check('Invert climb', 'Falcon 3D: ↑, or the pointer or a finger moved up, sinks instead of climbing, as a pilot\'s stick does', 'invertClimb');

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
  sensRow.title = 'Falcon 3D: how little the pointer or a finger has to move to steer hard';
  sensRow.append(el('span', '', 'Steering'), sens, sensOut);
  options.append(sensRow);
  shown(invert.closest('label'));
  shown(sensRow);

  // The list, for one device at a time, so it stays short.
  const list = el('fieldset');
  list.append(el('legend', '', 'Keys and gestures'));
  const device = el('select');
  device.setAttribute('aria-label', 'Show the controls for');
  for (const [value, text] of DEVICES) {
    const o = el('option', '', text);
    o.value = value;
    device.append(o);
  }
  device.value = likelyDevice();
  const deviceRow = el('label', 'wide');
  deviceRow.append(el('span', '', 'Show for'), device);
  list.append(deviceRow);
  const tables = el('div', 'controls-lists');
  list.append(tables);
  function showList(): void {
    tables.replaceChildren();
    const d = device.value as Device;
    const dl = el('dl', 'controls-list');
    const rows: Row[] = section === 'watch' ? (d === 'keyboard' ? WATCH.keyboard : watchGestures(d)) : FALCON[d];
    let menus = false;
    for (const [input, does] of rows) {
      const gesture = GESTURES.find((g) => g.key === does);
      if (!gesture) {
        dl.append(el('dt', '', input), el('dd', '', does));
        continue;
      }
      menus = true;
      const menu = gestureMenu(gesture, input);
      const dd = el('dd', 'controls-choice');
      dd.append(menu);
      dl.append(el('dt', '', input), dd);
    }
    tables.append(dl);
    if (menus) tables.append(el('p', 'controls-foot', 'A gesture does the same on every device that has it: a drag with the mouse, the trackpad or a finger.'));
  }
  // A gesture's menu: what it does to the 3D view.
  function gestureMenu({ key, hint, can }: (typeof GESTURES)[number], name: string): HTMLSelectElement {
    const menu = el('select');
    menu.setAttribute('aria-label', name);
    menu.title = hint;
    for (const action of can) {
      const o = el('option', '', ACTION_NAMES[action]);
      o.value = action;
      menu.append(o);
    }
    menu.value = controlOptions.gestures[key];
    menu.addEventListener('change', () => {
      controlOptions.gestures = { ...controlOptions.gestures, [key]: menu.value as ViewAction };
      changed();
      // Some rows follow from the choices (a press hunts at once while the pointer turns the view).
      showList();
      tables.querySelector<HTMLSelectElement>(`select[aria-label="${CSS.escape(name)}"]`)?.focus();
    });
    return menu;
  }
  device.addEventListener('change', showList);

  root.append(options, list);

  function refresh(): void {
    for (const [key, box] of inverts) box.checked = controlOptions[key];
    showList();
    steer.checked = falconOptions.pointerSteer;
    invert.checked = falconOptions.invertClimb;
    tiltBox.checked = falconOptions.tilt;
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
