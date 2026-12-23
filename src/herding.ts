import './style.css';
import './herding.css';
import { prepareGpu, whenDrawn } from './loader';
import { Flock, MODE_2D, defaultsFor, type FlockSettings, type Obstacle } from './flock';
import { OrbitCamera } from './camera';
import { BIRD_COLOURS, loadSettings } from './panel';
import { speciesOf } from './species-mesh';
import { clockHour, rgbFromNumber, skyAt } from './sky';
import { FlockSound } from './sound';
import { paintScenery, type Scene } from './scenery';

// Herding: a game on the 2D sky. The flock starts together in one corner;
// holding the mouse button (or a finger) down makes the pointer a bird of
// prey they flee, and the player drives them into the ring before the time
// is up. The flock counts the birds in the ring on the GPU (Hearing.inZone).

interface Level {
  goal: number; // the share of the flock that must be in the ring at once
  seconds: number;
  hawks: number; // birds of prey that scatter the flock
  ring: number; // its radius, in world units (the sky is 2 tall)
  roost: number; // how firmly the ring turns birds back from its rim, 0 to 1: weaker, they drift out
  hold: number; // seconds the share must hold, so a flock passing through doesn't count
  stars: [number, number]; // seconds within which a round wins three stars, and two
  drift?: number; // how fast the ring wanders, in world units a second
  stages?: number; // how many places the ring stands in, one after another (1)
  // Things in the way: `at` is how far along from the flock to the ring (0 to
  // 1); y is a tower's top, a balloon's middle or a turbine's hub, in world
  // units; a turbine's radius is its blades' length, and spin how fast they
  // turn (radians a second); a balloon may drift across the screen on the
  // wind, `drift` world units a second, all of a level's the same way. On these
  // levels the flock and the ring start low, across the screen from each other.
  obstacles?: { kind: Obstacle['kind']; at: number; y: number; radius: number; spin?: number; drift?: number }[];
  // A headwind, blowing from the ring toward where the flock starts: always
  // `speed`, gusting up to `gust` more (world units a second; birds fly at
  // most 0.3). Balloons on these levels drift with it.
  wind?: { speed: number; gust: number };
}

// The levels come in chapters of five, each bringing in one thing.
const CHAPTERS = ['The ring', 'The moving ring', 'Chimneys and balloons', 'The wind farm', 'The balloon festival', 'Into the wind'];
const CHAPTER = 5;
// The land under each chapter's sky.
const SCENES: Scene[] = ['country', 'town', 'mill', 'farm', 'fair', 'coast'];

// Star times from autopilot rounds (herd.demo()), which win in about 11-25 s
// on level 1 up to 29-38 s on level 5, where it wins only half its rounds;
// 10-19 s on levels 6 and 7 (it follows a drifting ring perfectly, a player
// doesn't), 18-41 s on 8 and 9, and 74-104 s on 10.
const LEVELS: Level[] = [
  { goal: 0.6, seconds: 60, hawks: 1, ring: 0.32, roost: 0.85, hold: 2, stars: [15, 30] },
  { goal: 0.65, seconds: 60, hawks: 2, ring: 0.3, roost: 0.7, hold: 2, stars: [18, 35] },
  { goal: 0.7, seconds: 60, hawks: 3, ring: 0.28, roost: 0.55, hold: 3, stars: [20, 40] },
  { goal: 0.75, seconds: 75, hawks: 4, ring: 0.27, roost: 0.4, hold: 3, stars: [25, 45] },
  { goal: 0.8, seconds: 75, hawks: 5, ring: 0.26, roost: 0.25, hold: 4, stars: [35, 55] },
  // The moving ring: it drifts, then jumps elsewhere once the flock has held in it.
  { goal: 0.6, seconds: 60, hawks: 1, ring: 0.32, roost: 0.85, hold: 2, stars: [20, 35], drift: 0.1 },
  { goal: 0.65, seconds: 60, hawks: 2, ring: 0.3, roost: 0.7, hold: 2, stars: [22, 40], drift: 0.15 },
  { goal: 0.65, seconds: 90, hawks: 2, ring: 0.3, roost: 0.7, hold: 2, stars: [30, 55], stages: 2 },
  { goal: 0.7, seconds: 100, hawks: 3, ring: 0.28, roost: 0.55, hold: 2, stars: [35, 65], drift: 0.1, stages: 2 },
  { goal: 0.7, seconds: 150, hawks: 4, ring: 0.28, roost: 0.4, hold: 2, stars: [80, 115], drift: 0.12, stages: 3 },
  // Chimneys and balloons: the flock must be herded over and round them.
  {
    goal: 0.6, seconds: 75, hawks: 1, ring: 0.32, roost: 0.85, hold: 2, stars: [25, 40],
    obstacles: [{ kind: 'tower', at: 0.5, y: 0.15, radius: 0.08 }],
  },
  {
    goal: 0.65, seconds: 90, hawks: 2, ring: 0.3, roost: 0.7, hold: 2, stars: [35, 55],
    obstacles: [
      { kind: 'tower', at: 0.35, y: 0.3, radius: 0.08 },
      { kind: 'tower', at: 0.65, y: 0.0, radius: 0.08 },
    ],
  },
  {
    goal: 0.65, seconds: 90, hawks: 2, ring: 0.3, roost: 0.7, hold: 2, stars: [35, 55],
    obstacles: [
      { kind: 'tower', at: 0.5, y: 0.3, radius: 0.09 },
      { kind: 'balloon', at: 0.5, y: 0.85, radius: 0.1 },
    ],
  },
  {
    goal: 0.7, seconds: 100, hawks: 3, ring: 0.28, roost: 0.55, hold: 3, stars: [40, 65],
    obstacles: [
      { kind: 'balloon', at: 0.3, y: 0.35, radius: 0.1 },
      { kind: 'balloon', at: 0.45, y: -0.25, radius: 0.09 },
      { kind: 'balloon', at: 0.55, y: 0.6, radius: 0.1 },
      { kind: 'balloon', at: 0.7, y: 0.05, radius: 0.09 },
    ],
  },
  {
    goal: 0.7, seconds: 120, hawks: 3, ring: 0.28, roost: 0.4, hold: 3, stars: [45, 75],
    obstacles: [
      { kind: 'tower', at: 0.3, y: 0.4, radius: 0.09 },
      { kind: 'balloon', at: 0.5, y: 0.15, radius: 0.1 },
      { kind: 'tower', at: 0.7, y: 0.4, radius: 0.09 },
    ],
  },
  // The wind farm: turbines whose turning blades knock birds flying, so the
  // flock goes over, under, or through between the blades as they pass.
  {
    goal: 0.6, seconds: 75, hawks: 1, ring: 0.32, roost: 0.85, hold: 2, stars: [25, 40],
    obstacles: [{ kind: 'turbine', at: 0.5, y: 0.05, radius: 0.3, spin: 1.0 }],
  },
  {
    goal: 0.65, seconds: 90, hawks: 2, ring: 0.3, roost: 0.7, hold: 2, stars: [35, 55],
    obstacles: [
      { kind: 'turbine', at: 0.33, y: 0.25, radius: 0.27, spin: 1.2 },
      { kind: 'turbine', at: 0.67, y: -0.1, radius: 0.27, spin: 0.8 },
    ],
  },
  {
    goal: 0.65, seconds: 90, hawks: 2, ring: 0.3, roost: 0.7, hold: 2, stars: [35, 55],
    obstacles: [
      { kind: 'turbine', at: 0.5, y: 0.0, radius: 0.32, spin: 1.1 },
      { kind: 'balloon', at: 0.5, y: 0.72, radius: 0.1 },
    ],
  },
  {
    goal: 0.7, seconds: 100, hawks: 3, ring: 0.28, roost: 0.55, hold: 3, stars: [40, 65],
    obstacles: [
      { kind: 'turbine', at: 0.25, y: 0.3, radius: 0.25, spin: 1.3 },
      { kind: 'turbine', at: 0.5, y: -0.05, radius: 0.25, spin: 0.9 },
      { kind: 'turbine', at: 0.75, y: 0.3, radius: 0.25, spin: 1.5 },
    ],
  },
  {
    goal: 0.7, seconds: 120, hawks: 3, ring: 0.28, roost: 0.4, hold: 3, stars: [45, 75],
    obstacles: [
      { kind: 'tower', at: 0.25, y: 0.45, radius: 0.09 },
      { kind: 'turbine', at: 0.52, y: 0.1, radius: 0.3, spin: 1.4 },
      { kind: 'balloon', at: 0.78, y: 0.55, radius: 0.1 },
    ],
  },
  // The balloon festival: balloons drift across on the wind, so the way
  // through keeps changing. Each floats at its own height, clear of the others.
  {
    goal: 0.6, seconds: 75, hawks: 1, ring: 0.32, roost: 0.85, hold: 2, stars: [25, 40],
    obstacles: [{ kind: 'balloon', at: 0.5, y: 0.0, radius: 0.12, drift: 0.08 }],
  },
  {
    goal: 0.65, seconds: 90, hawks: 2, ring: 0.3, roost: 0.7, hold: 2, stars: [35, 55],
    obstacles: [
      { kind: 'balloon', at: 0.35, y: 0.35, radius: 0.1, drift: 0.1 },
      { kind: 'balloon', at: 0.65, y: -0.2, radius: 0.1, drift: 0.06 },
    ],
  },
  {
    goal: 0.65, seconds: 90, hawks: 2, ring: 0.3, roost: 0.7, hold: 2, stars: [35, 55],
    obstacles: [
      { kind: 'tower', at: 0.5, y: 0.0, radius: 0.09 },
      { kind: 'balloon', at: 0.25, y: 0.4, radius: 0.1, drift: 0.09 },
      { kind: 'balloon', at: 0.75, y: 0.75, radius: 0.09, drift: 0.13 },
    ],
  },
  {
    goal: 0.7, seconds: 100, hawks: 3, ring: 0.28, roost: 0.55, hold: 3, stars: [40, 65],
    obstacles: [
      { kind: 'tower', at: 0.3, y: -0.1, radius: 0.09 },
      { kind: 'tower', at: 0.7, y: -0.1, radius: 0.09 },
      { kind: 'balloon', at: 0.2, y: 0.25, radius: 0.1, drift: 0.12 },
      { kind: 'balloon', at: 0.8, y: 0.62, radius: 0.09, drift: 0.08 },
    ],
  },
  {
    goal: 0.7, seconds: 120, hawks: 3, ring: 0.28, roost: 0.4, hold: 3, stars: [45, 75],
    obstacles: [
      { kind: 'turbine', at: 0.5, y: -0.15, radius: 0.25, spin: 1.4 },
      { kind: 'balloon', at: 0.3, y: 0.35, radius: 0.1, drift: 0.11 },
      { kind: 'balloon', at: 0.7, y: 0.7, radius: 0.09, drift: 0.07 },
    ],
  },
  // Into the wind: a gusting headwind carries the flock back the way it came.
  { goal: 0.6, seconds: 75, hawks: 1, ring: 0.32, roost: 0.85, hold: 2, stars: [25, 40], wind: { speed: 0.05, gust: 0.07 } },
  { goal: 0.65, seconds: 90, hawks: 2, ring: 0.3, roost: 0.7, hold: 2, stars: [30, 50], wind: { speed: 0.07, gust: 0.1 } },
  {
    goal: 0.65, seconds: 90, hawks: 2, ring: 0.3, roost: 0.7, hold: 2, stars: [30, 55],
    drift: 0.1, wind: { speed: 0.06, gust: 0.1 },
  },
  {
    goal: 0.7, seconds: 100, hawks: 3, ring: 0.28, roost: 0.55, hold: 3, stars: [40, 65],
    wind: { speed: 0.06, gust: 0.1 },
    obstacles: [
      { kind: 'balloon', at: 0.3, y: 0.3, radius: 0.1, drift: 1 },
      { kind: 'balloon', at: 0.7, y: -0.25, radius: 0.1, drift: 1 },
    ],
  },
  {
    goal: 0.7, seconds: 120, hawks: 3, ring: 0.28, roost: 0.55, hold: 3, stars: [50, 80],
    wind: { speed: 0.07, gust: 0.1 },
    obstacles: [
      { kind: 'tower', at: 0.3, y: 0.0, radius: 0.09 },
      { kind: 'turbine', at: 0.65, y: 0.05, radius: 0.27, spin: 1.6 },
      { kind: 'balloon', at: 0.5, y: 0.7, radius: 0.09, drift: 1 },
    ],
  },
];
// While the ring wanders, its heading turns this much at most a second.
const DRIFT_TURN = 1.2;
const BIRDS = 800;
// The pointer's charge: it runs down in PUSH seconds while the pointer scares
// the flock and fills again, in RECHARGE seconds, only while the button is up. Run empty, it
// works again only from REARM; below FADE it scares the birds less.
const PUSH = 4;
const RECHARGE = 4;
const REARM = 0.25;
const FADE = 0.25;
const FAINT = 0.3; // its strength at empty, as a share of full
const START_RADIUS = 0.2;

const STORAGE_KEY = 'flocksim.settings'; // the sky and bird colour come from the simulation
const BEST_KEY = 'flocksim.herding.level'; // the furthest level open
const STARS_KEY = 'flocksim.herding.stars'; // the most stars won on each level

const starsFor = (L: Level, time: number) => (time <= L.stars[0] ? 3 : time <= L.stars[1] ? 2 : 1);
const starText = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);
// The furthest level open: the one after the last won.
const opened = () => {
  const stars = loadStars();
  let won = -1;
  stars.forEach((n, i) => {
    if (n > 0) won = i;
  });
  return Math.min(Math.max(Number(localStorage.getItem(BEST_KEY)) || 0, won + 1), LEVELS.length - 1);
};
const loadStars = (): number[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(STARS_KEY) ?? '[]') as unknown;
    return Array.isArray(saved) ? saved.map((n) => Number(n) || 0) : [];
  } catch {
    return [];
  }
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') => {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = text;
  return e;
};
const clock = (s: number) => {
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
const percent = (x: number) => `${Math.round(x * 100)} %`;

async function start(): Promise<void> {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const gpu = await prepareGpu(canvas);
  gpu.device.lost.then((info) => showMessage(`The GPU device was lost: ${info.message}`));

  const saved = loadSettings(defaultsFor(MODE_2D), STORAGE_KEY);
  const settings: FlockSettings = {
    ...defaultsFor(MODE_2D),
    followClock: saved.followClock,
    hour: saved.hour,
    birdColour: saved.birdColour,
    birdVolume: saved.birdVolume,
    windVolume: saved.windVolume,
    count: BIRDS,
  };
  const camera = new OrbitCamera(canvas, () => false, () => {});
  const sound = new FlockSound();
  sound.setBird(BIRD_COLOURS.find(({ colour }) => colour === settings.birdColour)?.name);
  sound.setVolumes(settings.birdVolume, settings.windVolume);

  // The ring and the HUD, over the sky.
  const ring = el('div', 'herd-ring');
  const hud = el('div', 'herd-hud');
  const hudLevel = el('span', 'herd-level');
  const hudLevelText = document.createTextNode('');
  const hudStars = el('span', 'herd-stars');
  const hudShare = el('span', 'herd-share');
  const hudTime = el('span', 'herd-time');
  const meter = el('div', 'herd-meter');
  const meterFill = el('div', 'herd-meter-fill');
  meter.append(meterFill);
  // The charge at the pointer too, as a ring round it, where the eye is.
  const pointerMeter = el('div', 'herd-pointer-meter');
  const bar = el('div', 'herd-bar');
  const barFill = el('div', 'herd-bar-fill');
  const barGoal = el('div', 'herd-bar-goal');
  bar.append(barFill, barGoal);
  hudLevel.append(hudLevelText, hudStars);
  hud.append(hudLevel, hudShare, hudTime, bar, meter);
  const card = el('div', 'herd-card');
  card.hidden = true;
  const home = el('a', 'herd-home', '← FlockSim');
  home.href = './';
  document.body.append(ring, hud, card, home, pointerMeter);

  let level = opened();
  let flock: Flock | null = null;
  let playing = false;
  let left = 0; // seconds
  let held = 0; // seconds the goal has been met
  let charge = 1; // the pointer's, 0 to 1
  let spent = false; // run empty, and not yet back to REARM
  let aim: [number, number] | null = null; // where the pointer is held down, in world units
  let pointerAt: [number, number] | null = null; // in CSS pixels, for its meter
  let share = 0;
  let outside: [number, number] | null = null; // the middle of the birds not yet in the ring
  let start = { x: 0, y: 0 }; // where the flock set out from
  let auto = false; // the autopilot is playing (development builds)
  let zone = { x: 0, y: 0 }; // the ring's centre, in world units (ringAt keeps it on screen)
  let heading = 0; // the way it wanders, on levels where it drifts
  let stage = 0; // the place it stands in, on levels where it moves on
  let obstacles: Obstacle[] = []; // in world units, placed for the round by setUp
  // The balloons on the wind: each one's speed (signed: the wind's way), the
  // height it floats at, and where it is in its slow bob up and down.
  let floating: { o: Obstacle; speed: number; y: number; bob: number }[] = [];
  // The wind: the way it blows (a unit vector) and where its gusts are up to.
  let windWay: [number, number] = [0, 0];
  let gustClock = 0;
  const gustSeed = [0, 0, 0];
  const windNow = (L: Level): [number, number] => {
    if (!L.wind) return [0, 0];
    // Gusts come and go, a few seconds each, at no steady beat.
    const t = gustClock;
    const n = (Math.sin(t * 0.9 + gustSeed[0]) + 0.7 * Math.sin(t * 2.3 + gustSeed[1]) + 0.8 * Math.sin(t * 0.37 + gustSeed[2])) / 2.5;
    const gust = Math.max(n, 0) ** 1.5 / 0.75 ** 1.5;
    const speed = L.wind.speed + L.wind.gust * Math.min(gust, 1);
    return [windWay[0] * speed, windWay[1] * speed];
  };
  const BOB = 0.03; // world units up and down
  const BOB_PACE = 0.5; // radians a second
  // Moves the balloons on, carrying one that floats off one side of the screen round to the other.
  const float = (dt: number) => {
    const a = aspect();
    for (const f of floating) {
      f.bob += BOB_PACE * dt;
      // With a wind, balloons go with it, if slowly when it blows mostly up or down.
      const wx = flock?.wind[0] ?? 0;
      f.o.x += (LEVELS[level].wind ? Math.sign(wx || 1) * Math.max(Math.abs(wx), 0.04) : f.speed) * dt;
      f.o.y = f.y + BOB * Math.sin(f.bob);
      const out = a + f.o.radius * 2;
      if (f.o.x > out) f.o.x -= 2 * out;
      if (f.o.x < -out) f.o.x += 2 * out;
    }
  };

  // A wandering ring sets off across the way the flock must come from (x, y),
  // not toward it, which would bring it to the birds.
  const across = (x: number, y: number) =>
    Math.atan2(zone.y - y, zone.x - x) + (Math.random() < 0.5 ? 1 : -1) * (Math.PI / 2 + (Math.random() - 0.5) * 0.6);

  // From the layout: the canvas's own size may not be set yet on the first round.
  const aspect = () => canvas.clientWidth / canvas.clientHeight || 1;

  // A new round: the flock together in one corner, flying away from the
  // ring, and the ring across the sky from it.
  const setUp = () => {
    const L = LEVELS[level];
    // Along the longer side of the screen: across it, or up and down on a phone held upright.
    const a = aspect();
    // With things in the way, always across, and both low, so the flock has to go over or round them.
    const blocked = !!L.obstacles?.length;
    const wide = a >= 1 || blocked;
    const side = Math.random() < 0.5 ? -1 : 1;
    const low = () => -0.15 - Math.random() * 0.3;
    const along = blocked ? low() : (Math.random() - 0.5) * 0.8;
    zone = wide ? { x: side * 0.55 * a, y: along } : { x: along * a, y: side * 0.55 };
    const from = wide
      ? { fx: -side * 0.55, fy: blocked ? low() : (Math.random() - 0.5) * 0.8 }
      : { fx: (Math.random() - 0.5) * 0.8, fy: -side * 0.55 };
    const x = from.fx * a;
    const y = from.fy;
    const [zx] = ringAt(L);
    // Turbines are laid out for a wide screen; on a squarer one, they shrink so they still don't overlap.
    const fit = Math.min(1, a / 1.6);
    obstacles = (L.obstacles ?? []).map((o) => ({
      kind: o.kind,
      x: x + (zx - x) * o.at,
      y: o.y,
      radius: o.kind === 'turbine' ? o.radius * fit : o.radius,
      spin: o.spin,
      phase: Math.random() * Math.PI * 2,
    }));
    const wind = Math.random() < 0.5 ? -1 : 1;
    floating = (L.obstacles ?? []).flatMap((o, k) =>
      o.drift ? [{ o: obstacles[k], speed: wind * o.drift, y: o.y, bob: Math.random() * Math.PI * 2 }] : [],
    );
    // The wind blows from the ring toward the flock, a little off the straight line.
    const back = Math.atan2(y - zone.y, x - zone.x) + (Math.random() - 0.5) * 0.4;
    windWay = [Math.cos(back), Math.sin(back)];
    gustClock = 0;
    for (let k = 0; k < 3; k++) gustSeed[k] = Math.random() * Math.PI * 2;
    stage = 0;
    heading = across(x, y);
    start = { x, y };
    flock?.destroy();
    flock = new Flock(gpu, { ...settings, predators: L.hawks }, {
      x,
      y,
      radius: START_RADIUS,
      // Away from the ring, more or less.
      heading: Math.atan2(y - zone.y, x - zone.x) + (Math.random() - 0.5) * 0.8,
    });
    flock.packs = true;
    flock.obstacles = obstacles;
    flock.onHear = (h) => {
      if (sound.on) sound.hear(h);
      share = h.inZone;
      outside = h.outside;
    };
    left = L.seconds;
    held = 0;
    charge = 1;
    spent = false;
    share = 0;
    hudLevelText.data = `Level ${level + 1}`;
    barGoal.style.left = percent(L.goal).replace(' ', '');
    outside = null;
    paintLand();
    if (import.meta.env.DEV) Object.assign(window, { flock, sound });
  };

  // The land along the bottom of the sky, the same for a level each time it
  // is played. Where the ring stands still, a reed bed under it: the roost
  // the flock is brought home to.
  const mask = document.createElement('canvas');
  const paintLand = () => {
    if (!flock) return;
    const L = LEVELS[level];
    const scale = Math.min(devicePixelRatio || 1, 2);
    mask.width = Math.max(1, Math.min(4096, Math.round(canvas.clientWidth * scale)));
    mask.height = Math.max(1, Math.min(4096, Math.round(canvas.clientHeight * scale)));
    const still = !L.drift && (L.stages ?? 1) === 1;
    const a = aspect();
    const roost = still ? { x: 0.5 + ringAt(L)[0] / (2 * a), width: (L.ring * 2.4) / (2 * a) } : null;
    paintScenery(mask, SCENES[Math.min(Math.floor(level / CHAPTER), SCENES.length - 1)], level + 1, roost, obstacles);
    flock.setLand(mask);
  };
  let repaint = 0;
  addEventListener('resize', () => {
    clearTimeout(repaint);
    repaint = window.setTimeout(paintLand, 150);
  });

  const show = (title: string, lines: string[], buttons: [string, () => void][]) => {
    card.classList.remove('wide');
    hud.style.visibility = ring.style.visibility = '';
    card.replaceChildren(el('h1', '', title), ...lines.map((t) => el('p', '', t)));
    const row = el('div', 'herd-buttons');
    for (const [label, act] of buttons) {
      const b = el('button', '', label);
      b.addEventListener('click', act);
      row.append(b);
    }
    card.append(row);
    card.hidden = false;
    playing = false;
    (row.firstElementChild as HTMLButtonElement | null)?.focus();
  };
  // The levels, chapter by chapter, with the stars won on each; those not yet
  // open are locked.
  // Typing "unlock" anywhere on the page opens every level (for trying them out).
  const CHEAT = 'unlock';
  let typed = '';
  addEventListener('keydown', (e) => {
    if (e.key.length !== 1) return;
    typed = (typed + e.key.toLowerCase()).slice(-CHEAT.length);
    if (typed !== CHEAT) return;
    try {
      localStorage.setItem(BEST_KEY, String(LEVELS.length - 1));
    } catch {
      // private browsing: open for this visit only
    }
    unlocked = true;
    if (card.classList.contains('wide')) levels();
  });
  let unlocked = false;
  const levels = () => {
    setUp();
    const stars = loadStars();
    const open = unlocked ? LEVELS.length - 1 : opened();
    const total = stars.reduce((a, n) => a + (n || 0), 0);
    card.replaceChildren(el('h1', '', 'Herding'), el('p', 'herd-total', `${total} of ${3 * LEVELS.length} ★`));
    let focus: HTMLButtonElement | null = null;
    CHAPTERS.forEach((name, c) => {
      card.append(el('h2', '', `${c + 1} · ${name}`));
      const grid = el('div', 'herd-levels');
      for (let i = c * CHAPTER; i < Math.min((c + 1) * CHAPTER, LEVELS.length); i++) {
        const b = el('button', '');
        b.append(el('span', 'herd-level-number', String(i + 1)), el('span', 'herd-level-stars', i <= open ? starText(stars[i] ?? 0) : '🔒'));
        b.disabled = i > open;
        b.title = i > open ? 'Win the level before to open it' : `Level ${i + 1}`;
        b.addEventListener('click', () => {
          level = i;
          brief();
        });
        // The first open level without three stars, or the furthest open one.
        if (!focus && i <= open && (stars[i] ?? 0) < 3) focus = b;
        if (i === open && !focus) focus = b;
        grid.append(b);
      }
      card.append(grid);
    });
    const row = el('div', 'herd-buttons');
    const back = el('button', '', 'Back to FlockSim');
    back.addEventListener('click', () => {
      location.href = './';
    });
    row.append(back);
    card.append(row);
    card.classList.add('wide');
    card.hidden = false;
    // No round is set yet: no HUD or ring behind the levels.
    hud.style.visibility = ring.style.visibility = 'hidden';
    playing = false;
    (focus as HTMLButtonElement | null)?.focus();
  };
  const play = () => {
    card.hidden = true;
    playing = true;
  };
  const brief = () => {
    const L = LEVELS[level];
    setUp();
    const best = loadStars()[level] ?? 0;
    show(`Herding · Level ${level + 1}`, [
      `Drive ${percent(L.goal)} of the flock into the ring and keep them there for ${L.hold} seconds, within ${clock(L.seconds)}.`,
      'Hold the mouse button (or a finger) down: the birds flee the pointer, ' +
        `for ${PUSH} seconds on a full charge. Let go and it fills again; run it empty and it must fill a little before it works.` +
        (L.hawks ? ` Watch out for the ${L.hawks > 1 ? `${L.hawks} hawks` : 'hawk'}: ${L.hawks > 1 ? 'they hunt' : 'it hunts'} the birds outside the ring. In the ring they are safe.` : ''),
      ...(L.roost < 1 ? ['The ring holds the birds loosely here: they drift out unless you keep them in.'] : []),
      ...(L.drift ? ['The ring drifts across the sky: keep the flock with it.'] : []),
      ...((L.stages ?? 1) > 1
        ? [`Once the flock has held in the ring, it jumps somewhere else: ${L.stages} rings in all, one after another.`]
        : []),
      ...(L.wind
        ? ['The wind blows from the ring, in gusts, carrying the birds back: the streaks in the sky show it. Push hardest between the gusts.']
        : []),
      ...(L.obstacles?.some((o) => o.drift) && !L.wind
        ? ['Hot-air balloons drift across on the wind, and the birds won\'t fly through them: watch for the way through opening and closing.']
        : []),
      ...(L.obstacles?.some((o) => o.kind === 'turbine')
        ? ['Wind turbines stand in the way: their blades knock the birds they catch flying, and scatter the flock. Herd them over, under, or between the blades.']
        : L.obstacles?.length && !L.obstacles.some((o) => o.drift)
          ? ['Chimneys and balloons stand in the way: the birds won\'t fly through them, so herd them over or round.']
          : []),
      `★★★ within ${clock(L.stars[0])}, ★★ within ${clock(L.stars[1])}.` + (best ? ` Your best: ${starText(best)}` : ''),
    ], [
      ['Start', play],
      ['Levels', levels],
    ]);
  };
  const won = () => {
    const time = LEVELS[level].seconds - left;
    const last = level === LEVELS.length - 1;
    try {
      localStorage.setItem(BEST_KEY, String(Math.max(opened(), Math.min(level + 1, LEVELS.length - 1))));
    } catch {
      // private browsing: progress not kept
    }
    const stars = starsFor(LEVELS[level], time);
    const all = loadStars();
    const before = all[level] ?? 0;
    const better = stars > before;
    if (better) {
      all[level] = stars;
      try {
        localStorage.setItem(STARS_KEY, JSON.stringify(Array.from(all, (n) => n ?? 0)));
      } catch {
        // private browsing: no stars kept
      }
    }
    show(last ? 'The whole flock is yours' : 'Herded!', [
      starText(stars) + (better && before > 0 ? ' · new best' : ''),
      `Level ${level + 1}: ${percent(share)} of the flock in the ring in ${clock(time)}.`,
      ...(stars < 3 ? [`${starText(stars + 1)} within ${clock(LEVELS[level].stars[3 - stars - 1])}.`] : []),
      ...(last ? [`All levels: ${all.reduce((a, n) => a + (n || 0), 0)} of ${3 * LEVELS.length} stars.`] : []),
      ...(last ? ['That was the last level, for now.'] : []),
    ], last
      ? [['Levels', levels], ['Play again', brief]]
      : [['Next level', () => { level++; brief(); }], ['Play again', brief], ['Levels', levels]]);
  };
  const lost = () => {
    show("Time's up", [`${percent(share)} of the flock in the ring; ${percent(LEVELS[level].goal)} needed.`], [
      ['Try again', brief],
      ['Levels', levels],
    ]);
  };

  // The pointer hunts while it is held down, as in the simulation's 2D view,
  // as long as it has charge: step() spends it.
  const hunt = (e: PointerEvent) => {
    pointerAt = [e.clientX, e.clientY];
    if (!(e.buttons & 1) || !playing) {
      aim = null;
      return;
    }
    const r = canvas.getBoundingClientRect();
    aim = [((e.clientX - r.left) / r.width * 2 - 1) * (r.width / r.height), 1 - ((e.clientY - r.top) / r.height) * 2];
  };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    hunt(e);
  });
  canvas.addEventListener('pointermove', hunt);
  canvas.addEventListener('pointerleave', (e) => {
    if (!(e.buttons & 1)) pointerAt = null;
  });
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    canvas.addEventListener(end, () => {
      aim = null;
    });
  }
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'm' || e.key === 'M') {
      sound.setOn(sound.justStarted || !sound.playing);
    } else if (e.key === 'Escape' && playing) {
      show('Paused', [`${clock(left)} left.`], [['Go on', play], ['Start over', brief], ['Levels', levels]]);
    }
  });

  // The ring's centre in world units, kept wholly on the screen.
  const room = (L: Level): [number, number] => [aspect() - L.ring - 0.04, 1 - L.ring - 0.04];
  const ringAt = (L: Level): [number, number] => {
    const [hx, hy] = room(L);
    return [Math.max(-hx, Math.min(hx, zone.x)), Math.max(-hy, Math.min(hy, zone.y))];
  };

  levels();

  // The ring wanders: its heading turns a little at random, and it bounces
  // off the edges of the room it has.
  const drift = (L: Level, dt: number) => {
    if (!L.drift) return;
    heading += (Math.random() - 0.5) * 2 * DRIFT_TURN * dt;
    const [hx, hy] = room(L);
    zone.x += Math.cos(heading) * L.drift * dt;
    zone.y += Math.sin(heading) * L.drift * dt;
    if (Math.abs(zone.x) > hx) {
      zone.x = Math.sign(zone.x) * hx;
      heading = Math.PI - heading;
    }
    if (Math.abs(zone.y) > hy) {
      zone.y = Math.sign(zone.y) * hy;
      heading = -heading;
    }
  };

  // The ring moves on: somewhere well away from where it was, so the flock
  // has to be herded across the sky again.
  const moveOn = (L: Level) => {
    const [hx, hy] = room(L);
    const [ox, oy] = ringAt(L);
    let best = { x: -ox, y: -oy };
    let far = 0;
    for (let i = 0; i < 20; i++) {
      const c = { x: (Math.random() * 2 - 1) * hx, y: (Math.random() * 2 - 1) * hy };
      const d = Math.hypot(c.x - ox, c.y - oy);
      if (d > far) {
        far = d;
        best = c;
      }
      if (d > Math.min(hx, hy) * 1.4) break;
    }
    zone = best;
    heading = across(ox, oy);
    stage++;
    held = 0;
    share = 0; // until the GPU has counted the birds in the new ring
    ring.classList.remove('moved');
    void ring.offsetWidth; // to start its animation again
    ring.classList.add('moved');
  };

  // One step of the game: the clock, then the flock's flight. The clock runs
  // on game time, so slow frames slow the round down rather than cut it short.
  const step = (dt: number) => {
    const L = LEVELS[level];
    if (playing) {
      // The pointer's charge runs down while it scares, and fills only while
      // the button is up.
      if (aim && !spent) {
        charge = Math.max(charge - dt / PUSH, 0);
        if (charge === 0) spent = true;
      } else if (!aim) {
        charge = Math.min(charge + dt / RECHARGE, 1);
        if (spent && charge >= REARM) spent = false;
      }
      left -= dt;
      held = share >= L.goal ? held + dt : 0;
      if (held >= L.hold) {
        if (stage + 1 < (L.stages ?? 1)) moveOn(L);
        else won();
      } else if (left <= 0) lost();
      drift(L, dt);
      gustClock += dt;
      float(dt);
    }
    const [zx, zy] = ringAt(L);
    if (flock) {
      flock.zone = [zx, zy, L.ring];
      flock.wind = windNow(L);
      flock.roost = L.roost;
      const scaring = playing && aim !== null && !spent;
      flock.cursor = scaring ? aim : null;
      flock.cursorStrength = FAINT + (1 - FAINT) * Math.min(charge / FADE, 1);
      canvas.classList.toggle('hunting', scaring);
      const sky = skyAt(settings.followClock ? clockHour() : settings.hour);
    // A real bird of the Kind menu keeps the sky's colour: its plumage gives way to it in the dark (fs_species).
    if (settings.birdColour >= 0 && speciesOf(settings.birdColour) < 0) sky.bird = rgbFromNumber(settings.birdColour);
      // The flock holds still on the cards: before Start, paused, and at the end.
      flock.frame(playing ? dt : 0, sky, camera);
    }
  };

  // The autopilot (development builds): it holds the pointer just behind the
  // birds still outside the ring, on the far side from it, so they flee
  // toward it. herd.demo() plays a round with it, as fast as the GPU allows.
  const BEHIND = 0.12; // how far behind the stragglers' middle the pointer is held
  // It presses until the charge runs out, then lets it fill nearly up.
  let resting = false;
  const steer = () => {
    if (!outside || !playing) {
      aim = null;
      return;
    }
    if (spent) resting = true;
    else if (charge >= 0.9) resting = false;
    if (resting) {
      aim = null;
      return;
    }
    const [zx, zy] = ringAt(LEVELS[level]);
    const dx = outside[0] - zx;
    const dy = outside[1] - zy;
    const d = Math.hypot(dx, dy) || 1;
    aim = [outside[0] + (dx / d) * BEHIND, outside[1] + (dy / d) * BEHIND];
  };
  if (import.meta.env.DEV) {
    Object.assign(window, {
      herd: {
        get share() { return share; },
        get left() { return left; },
        get start() { return start; },
        get outside() { return outside; },
        get level() { return level; },
        get charge() { return charge; },
        set level(n: number) { level = n; brief(); },
        // Plays the round on the card (pressing its first button), steering
        // with the autopilot, and says how it went.
        async demo(log?: (line: string) => void) {
          (card.querySelector('button') as HTMLButtonElement | null)?.click();
          auto = true;
          let t = 0;
          while (playing) {
            steer();
            step(1 / 30);
            await gpu.device.queue.onSubmittedWorkDone();
            await new Promise((r) => queueMicrotask(() => r(0)));
            if (log && (t++ % 60 === 0)) log(`${clock(left)} ${percent(share)} in`);
          }
          auto = false;
          aim = null;
          return card.innerText.replace(/\n+/g, ' | ');
        },
      },
    });
  }

  let last = performance.now();
  const tick = (now: number) => {
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    if (!auto) step(dt);
    const L = LEVELS[level];
    const [zx, zy] = ringAt(L);

    // The ring, in CSS pixels: the sky is 2 world units tall.
    const r = canvas.getBoundingClientRect();
    const px = r.height / 2;
    ring.style.width = ring.style.height = `${2 * L.ring * px}px`;
    ring.style.left = `${r.left + r.width / 2 + (zx - L.ring) * px}px`;
    ring.style.top = `${r.top + r.height / 2 - (zy + L.ring) * px}px`;
    const met = share >= L.goal;
    ring.classList.toggle('met', met);
    ring.style.setProperty('--hold', String(playing && met ? held / L.hold : 0));
    // The stars still to be won, going out as their times pass.
    hudStars.textContent = starText(starsFor(L, L.seconds - left));
    hudShare.textContent = `${percent(share)} in · need ${percent(L.goal)}` +
      ((L.stages ?? 1) > 1 ? ` · ring ${stage + 1} of ${L.stages}` : '');
    hudTime.textContent = clock(left);
    hudTime.classList.toggle('short', playing && left < 10);
    barFill.style.width = percent(Math.min(share, 1)).replace(' ', '');
    barFill.classList.toggle('met', met);
    meterFill.style.width = `${(charge * 100).toFixed(1)}%`;
    meter.classList.toggle('spent', spent);
    meter.classList.toggle('low', !spent && charge < FADE);
    // The ring at the pointer: while playing and the pointer is on the sky.
    pointerMeter.hidden = !playing || !pointerAt;
    if (pointerAt) {
      pointerMeter.style.left = `${pointerAt[0]}px`;
      pointerMeter.style.top = `${pointerAt[1]}px`;
    }
    pointerMeter.style.setProperty('--charge', charge.toFixed(3));
    pointerMeter.classList.toggle('spent', spent);
    pointerMeter.classList.toggle('low', !spent && charge < FADE);
    pointerMeter.classList.toggle('active', aim !== null && !spent);

    frame = document.hidden ? 0 : requestAnimationFrame(tick);
  };
  let frame = requestAnimationFrame(tick);
  whenDrawn(gpu);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
      if (playing && !auto) show('Paused', [`${clock(left)} left.`], [['Go on', play], ['Start over', brief], ['Levels', levels]]);
    } else if (frame === 0) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  });
}

function showMessage(text: string): void {
  const m = document.getElementById('message')!;
  m.textContent = text;
  m.hidden = false;
}

start().catch((err: unknown) => showMessage(err instanceof Error ? err.message : String(err)));
