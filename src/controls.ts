// The controls: how the scroll wheel, the pointer and the fingers are taken,
// kept for the landing page and Falcon 3D alike, and the list of what every
// key, button and gesture does, shown on the Controls tab and on Falcon 3D's
// own Controls card.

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
const DEFAULT_GESTURES: Record<Gesture, ViewAction> = { move: 'none', drag: 'turn', hold: 'hunt', wheel: 'zoom', swipe: 'turn', pinch: 'zoom' };
const DEFAULTS: ControlOptions = { gestures: DEFAULT_GESTURES, pointerSteer: true, tilt: false, invertClimb: false, sensitivity: 1 };

export const controlOptions: ControlOptions = load();

function load(): ControlOptions {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    const o: ControlOptions = { ...DEFAULTS, ...saved };
    const g = { ...DEFAULT_GESTURES, ...(saved.gestures ?? {}) };
    for (const { key, can } of GESTURES) if (!can.includes(g[key])) g[key] = DEFAULT_GESTURES[key];
    o.gestures = g;
    delete (o as { scroll?: unknown }).scroll; // the one Scrolling option, before each gesture had its own
    o.pointerSteer = !!o.pointerSteer;
    o.invertClimb = !!o.invertClimb;
    o.tilt = !!o.tilt;
    o.sensitivity = Math.min(2, Math.max(0.5, Number(o.sensitivity) || 1));
    return o;
  } catch {
    return { ...DEFAULTS };
  }
}

function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(controlOptions));
  } catch {
    // Blocked storage: the options last until the page closes.
  }
}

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
  Object.assign(controlOptions, DEFAULTS, { gestures: { ...DEFAULT_GESTURES } });
  save();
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
type Binding = [input: string, does: string];
export type Section = 'watch' | 'falcon';

const WATCH: Record<Device, Binding[]> = {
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

// The pointer's part of the list, as the options have it.
const DOES: Record<ViewAction, string> = {
  turn: 'Turn the 3D view',
  zoom: 'Come closer or stand back (3D)',
  hunt: 'Hunt: the birds flee the pointer while it is held',
  none: '',
};
function watchGestures(d: Device): Binding[] {
  const g = controlOptions.gestures;
  const names: Record<Device, Partial<Record<Gesture, string>>> = {
    keyboard: {},
    mouse: { move: 'Pointer toward an edge', drag: 'Drag', hold: 'Press, hold still, then move', wheel: 'Wheel' },
    trackpad: { move: 'Pointer toward an edge', swipe: 'Two-finger swipe', pinch: 'Pinch', drag: 'Click and drag', hold: 'Click, hold still, then move' },
    touch: { drag: 'Drag', hold: 'Press and hold, then move', pinch: 'Pinch' },
  };
  const out: Binding[] = [];
  for (const [gesture, name] of Object.entries(names[d]) as [Gesture, string][]) {
    if (g[gesture] !== 'none') out.push([name, DOES[g[gesture]]]);
  }
  if (d === 'keyboard') return out;
  if (d !== 'touch' && g.move === 'turn') out.splice(1, 0, ['Press', 'Hunt, at once']);
  out.push(['Drag, behind a bird of prey', 'Look around']);
  out.push([d === 'touch' ? 'Touch, in 2D' : 'Press, in 2D', 'Hunt']);
  out.push([d === 'touch' ? 'Double-tap' : 'Double-click', 'Back to the first view, spinning again (3D)']);
  return out;
}

const FALCON: Record<Device, Binding[]> = {
  keyboard: [
    ['← →', 'Turn'],
    ['↑ ↓', 'Climb and sink (the other way round with Invert climb)'],
    ['Space', 'Dive, for a breath at a time: only a dive catches'],
    ['Tab', 'Change the camera'],
    ['Esc', 'Pause'],
    ['M', 'Sound on or off'],
    ['T', 'Change the time of day'],
    ['W', 'Change the weather'],
  ],
  mouse: [
    ['Move the pointer', 'Steer: the further from the middle of the screen, the harder it turns, climbs or sinks'],
    ['Hold the button', 'Dive'],
    ['Drag', 'Turn the view, with the camera on the whole flock'],
  ],
  trackpad: [
    ['Move the pointer', 'Steer: the further from the middle of the screen, the harder it turns, climbs or sinks'],
    ['Hold Space, or click and hold', 'Dive'],
  ],
  touch: [
    ['Tip the device (with Tilt steers)', 'Steer: like a steering wheel to turn, its top toward you to climb; a touch anywhere dives'],
    ['Put a finger down and move it', 'Steer, as on a stick centred where the finger landed'],
    ['Hold a second finger, or the Dive button', 'Dive'],
    ['Camera and ❚❚ buttons', 'Change the camera, pause'],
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

// The options and the list, as fieldsets for the settings panel (both pages'
// controls) or Falcon 3D's card (its own). `onChange` hears of a changed option.
export function createControlsPage(sections: Section[], onChange: () => void = () => {}): { root: HTMLElement; refresh(): void } {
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
  // What each gesture does to the landing page's 3D view.
  const gestureMenus = new Map<Gesture, HTMLSelectElement>();
  if (sections.includes('watch')) {
    options.append(el('h4', 'controls-head', '3D view'));
    for (const { key, name, hint, can } of GESTURES) {
      const menu = el('select');
      menu.setAttribute('aria-label', name);
      for (const action of can) {
        const o = el('option', '', ACTION_NAMES[action]);
        o.value = action;
        menu.append(o);
      }
      menu.addEventListener('change', () => {
        controlOptions.gestures = { ...controlOptions.gestures, [key]: menu.value as ViewAction };
        changed();
        showList();
      });
      row(name, hint, menu);
      gestureMenus.set(key, menu);
    }
  }
  if (sections.includes('watch') && sections.includes('falcon')) options.append(el('h4', 'controls-head', 'Falcon 3D'));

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
      controlOptions[key] = box.checked;
      changed();
    });
    row(label, hint, box).classList.add('check');
    if (!sections.includes('falcon')) box.closest('label')!.hidden = true;
    return box;
  };
  const steer = check('Pointer steers', 'Falcon 3D: the bird follows the mouse or trackpad pointer; the arrows still work', 'pointerSteer');
  const tiltBox = check('Tilt steers', 'Falcon 3D on a phone or tablet: tip it like a steering wheel to turn, lean its top toward you to climb; a touch then dives', 'tilt');
  const tiltNote = el('p', 'controls-note', 'The device did not allow reading its tilt. On an iPhone or iPad, reload the page and allow Motion & Orientation access when asked.');
  tiltNote.hidden = true;
  options.append(tiltNote);
  if (!canTilt) tiltBox.closest('label')!.hidden = true;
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
    controlOptions.sensitivity = Math.round(toSens(+sens.value) * 100) / 100;
    sensOut.textContent = controlOptions.sensitivity.toFixed(2);
    changed();
  });
  const sensRow = el('label');
  sensRow.title = 'Falcon 3D: how little the pointer or a finger has to move to steer hard';
  sensRow.append(el('span', '', 'Steering'), sens, sensOut);
  options.append(sensRow);
  sensRow.hidden = !sections.includes('falcon');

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
    for (const section of sections) {
      if (sections.length > 1) tables.append(el('h4', 'controls-head', section === 'watch' ? 'Watching the flock' : 'Falcon 3D'));
      const dl = el('dl', 'controls-list');
      const bindings = section === 'watch' ? (d === 'keyboard' ? WATCH.keyboard : watchGestures(d)) : FALCON[d];
      for (const [input, does] of bindings) {
        dl.append(el('dt', '', input), el('dd', '', does));
      }
      tables.append(dl);
    }
  }
  device.addEventListener('change', showList);

  root.append(options, list);

  function refresh(): void {
    for (const [key, menu] of gestureMenus) menu.value = controlOptions.gestures[key];
    showList();
    steer.checked = controlOptions.pointerSteer;
    invert.checked = controlOptions.invertClimb;
    tiltBox.checked = controlOptions.tilt;
    sens.value = String(fromSens(controlOptions.sensitivity));
    sensOut.textContent = controlOptions.sensitivity.toFixed(2);
  }
  function changed(): void {
    save();
    onChange();
  }
  refresh();
  return { root, refresh };
}
