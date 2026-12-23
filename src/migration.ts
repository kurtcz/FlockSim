import './style.css';
import './herding.css';
import './migration.css';
import { prepareGpu, whenDrawn } from './loader';
import {
  Flock, MODE_2D, MAX_OBSTACLES, RUN_LEADER, RUN_SHAPE, RUN_SWARM, WAITING_PHASE, defaultsFor,
  type FlockSettings, type Obstacle, type Run,
} from './flock';
import { OrbitCamera } from './camera';
import { BIRD_COLOURS, loadSettings } from './panel';
import { speciesOf } from './species-mesh';
import { clockHour, rgbFromNumber, skyAt } from './sky';
import { FlockSound } from './sound';
import { paintScenery, type Scene } from './scenery';

// Migration: a side-scroller. The flock flies right while the world scrolls
// past, through gaps between chimneys hanging and standing, round balloons,
// picking up strays on the way; enough birds must reach the end of the level.
// Three prototypes of how the player steers the flock, one page each:
//  - leader: you fly the lead bird, one button. A tap flaps it up; holding
//    calls the flock in tight while the leader glides down. The flock follows
//    the leader, cutting corners, so it must be flown in smooth lines.
//  - swarm: one button. Holding makes the whole flock climb and pack tight;
//    let go, it sinks and spreads out.
//  - shape: the arrows. Up and down set its height; right makes it shorter
//    and wider, left narrower and taller.
// The levels are the same in each, so they can be played side by side.

export type Control = 'leader' | 'swarm' | 'shape';

interface Level {
  name: string;
  columns: number; // gaps to fly through
  spacing: number; // world units between them
  gap: number; // how tall a gap is, world units
  balloons: number; // the share of columns that are balloons instead
  swing: number; // how far the way through can move up or down from one column to the next
  strays: [number, number]; // groups of strays waiting along the way, and birds in each
  birds: number; // in the flock at the start
  quota: number; // the share of them that must reach the end
  scene: Scene;
}

const LEVELS: Level[] = [
  { name: 'Leaving home', columns: 10, spacing: 1.6, gap: 0.8, balloons: 0, swing: 0.5, strays: [4, 30], birds: 1000, quota: 0.6, scene: 'country' },
  { name: 'Over the town', columns: 14, spacing: 1.4, gap: 0.68, balloons: 0.25, swing: 0.5, strays: [5, 35], birds: 1200, quota: 0.65, scene: 'town' },
  { name: 'The farms', columns: 18, spacing: 1.25, gap: 0.58, balloons: 0.3, swing: 0.5, strays: [6, 40], birds: 1400, quota: 0.7, scene: 'farm' },
  // Mill chimneys close together, but the way through barely moves: a long straight run.
  { name: 'Mill chimneys', columns: 24, spacing: 0.95, gap: 0.56, balloons: 0, swing: 0.22, strays: [6, 40], birds: 1400, quota: 0.7, scene: 'mill' },
  // Mostly balloons, widely spaced: lots of room, many strays to sweep up.
  { name: 'The balloon fair', columns: 20, spacing: 1.35, gap: 0.6, balloons: 0.75, swing: 0.6, strays: [9, 40], birds: 1300, quota: 0.65, scene: 'fair' },
  // Steep climbs and dives between far-apart columns.
  { name: 'Along the coast', columns: 18, spacing: 1.6, gap: 0.56, balloons: 0.2, swing: 0.75, strays: [6, 45], birds: 1500, quota: 0.72, scene: 'coast' },
  { name: 'The city', columns: 26, spacing: 1.1, gap: 0.54, balloons: 0.35, swing: 0.5, strays: [8, 45], birds: 1500, quota: 0.72, scene: 'town' },
  { name: 'The long way south', columns: 32, spacing: 1.1, gap: 0.54, balloons: 0.35, swing: 0.55, strays: [10, 50], birds: 1500, quota: 0.72, scene: 'country' },
];

// The world, in world units (the screen is 2 tall) and seconds.
const SCROLL = 0.5; // how fast the world goes by
const GROUND = -0.9; // a bird lower than this has hit the ground
const CEILING = 0.95;
const TOWER = 0.11; // a chimney's half-width
const BALLOON = 0.12;
const ALWAYS_OPEN = 3; // levels open from the start
const TILE_BLEND = 0.2; // of the scenery's width, blended so it repeats without a seam
const STRAY_SPREAD = 0.07; // radius of a group of strays
const JOIN = 0.05; // how close a bird must pass a stray to take it along
const AVOID = 0.35; // how much birds steer round obstacles themselves (of Herding's)

// The flock, loose and packed tight.
const LOOSE = { separationRadius: 0.02, cohesion: 3.0, pull: 1.2 };
const TIGHT = { separationRadius: 0.009, cohesion: 7.0, pull: 4.5 };
const PACK = 5; // how quickly it packs or loosens (a second)

// Leader: Flappy-like physics.
const GRAVITY = 3.4;
const FLAP = 1.0; // the climb a flap gives
const MAX_FALL = 1.5;
const GLIDE = -0.25; // holding, the leader glides down at this
const GLIDE_EASE = 6;
const HOLD_DELAY = 0.15; // seconds held before a press counts as holding
const LEADER_X = -0.25; // of the half-width
const LEADER_REACH = 0.02; // the leader's own size, for what it hits
const BEHIND = 0.06; // the flock is drawn to a point this far behind the leader

// Swarm: the whole flock climbs or sinks.
const SWARM_X = -0.3; // of the half-width
const CLIMB = 0.5;
const SINK = -0.6;
const CLIMB_EASE = 3;
const CLIMB_PULL = 2.5;

// Shape: the arrows.
const SHAPE_X = -0.3;
const SHAPE_MOVE = 0.9; // world units a second, up or down
const SHAPE_RATE = 1.5; // of the full range a second
const SHAPE_PULL = 2.4; // at the neutral shape
const SHAPE_STRETCH = 1.4; // the pull grows or shrinks by e to this, at the extremes

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') => {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = text;
  return e;
};
const seeded = (seed: number) => {
  let a = seed * 2654435761 + 7;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const starText = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);

// Things along the course: x is how far along it they are (0 at the start,
// where the screen's middle is then), so on screen x - travelled.
interface Thing {
  kind: Obstacle['kind'];
  x: number;
  y: number;
  radius: number;
}
interface Course {
  things: Thing[];
  strays: { x: number; y: number; n: number }[];
  length: number; // where the finish is
}

function makeCourse(L: Level, level: number, aspect: number): Course {
  const rnd = seeded(1000 + level);
  const between = (a: number, b: number) => a + (b - a) * rnd();
  const things: Thing[] = [];
  const strays: Course['strays'] = [];
  // Each column: from its left edge to its right, and the height of the way through.
  const columns: { from: number; to: number; y: number }[] = [];
  let y = 0.1;
  let x = aspect * 0.95;
  for (let c = 0; c < L.columns; c++) {
    // The first two columns move only a little, while the flock settles.
    const swing = c < 2 ? Math.min(L.swing, 0.2) : L.swing;
    y = Math.max(-0.4, Math.min(0.5, y + between(-swing, swing)));
    if (c > 1 && rnd() < L.balloons) {
      // A balloon or two, with room round them.
      things.push({ kind: 'balloon', x, y, radius: BALLOON });
      const pair = rnd() < 0.5;
      if (pair) things.push({ kind: 'balloon', x: x + 0.3, y: y + (y > 0 ? -0.55 : 0.55), radius: BALLOON * 0.85 });
      columns.push({ from: x - BALLOON, to: pair ? x + 0.3 + BALLOON * 0.85 : x + BALLOON, y });
    } else {
      const half = L.gap / 2;
      things.push({ kind: 'tower', x, y: y - half - TOWER, radius: TOWER });
      things.push({ kind: 'hanging', x, y: y + half + TOWER, radius: TOWER });
      columns.push({ from: x - TOWER, to: x + TOWER, y });
    }
    x += L.spacing * between(0.85, 1.15);
  }
  // Strays in the open between two columns, off the line the gaps make, so
  // taking them costs a detour.
  for (let s = 0; s < L.strays[0]; s++) {
    const k = Math.min(columns.length - 2, 1 + Math.floor(((s + 0.5) / L.strays[0]) * (columns.length - 2)));
    const at = columns[k];
    const next = columns[k + 1];
    const sy = Math.max(-0.65, Math.min(0.7, at.y + (rnd() < 0.5 ? -1 : 1) * between(0.25, 0.5)));
    strays.push({ x: (at.to + next.from) / 2, y: sy, n: L.strays[1] });
  }
  return { things, strays, length: x + 0.5 };
}

export async function startMigration(control: Control): Promise<void> {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const gpu = await prepareGpu(canvas);
  gpu.device.lost.then((info) => showMessage(`The GPU device was lost: ${info.message}`));

  const saved = loadSettings(defaultsFor(MODE_2D), 'flocksim.settings');
  const settings: FlockSettings = {
    ...defaultsFor(MODE_2D),
    followClock: saved.followClock,
    hour: saved.hour,
    birdColour: saved.birdColour,
    birdVolume: saved.birdVolume,
    windVolume: saved.windVolume,
    predators: 0,
    viewRadius: 0.035,
    separationRadius: LOOSE.separationRadius,
    separation: 2.5,
    alignment: 2.5,
    cohesion: LOOSE.cohesion,
    minSpeed: 0.3,
    maxSpeed: 0.8,
    edgeMargin: 0.15,
    edgeTurn: 2,
    birdSize: 0.014,
  };
  const camera = new OrbitCamera(canvas, () => false, () => {});
  const sound = new FlockSound();
  sound.setBird(BIRD_COLOURS.find(({ colour }) => colour === settings.birdColour)?.name);
  sound.setVolumes(settings.birdVolume, settings.windVolume);

  const NAMES: Record<Control, string> = { leader: 'Lead bird', swarm: 'Swarm', shape: 'Shape' };
  const STARS_KEY = `flocksim.migration.${control}.stars`;

  // The HUD: level, birds against the quota, the way to the finish.
  const hud = el('div', 'herd-hud');
  const hudLevel = el('span', 'herd-level');
  const hudBirds = el('span', 'herd-share');
  const hudStars = el('span', 'herd-time');
  const bar = el('div', 'herd-bar');
  const barFill = el('div', 'herd-bar-fill');
  bar.append(barFill);
  hud.append(hudLevel, hudBirds, hudStars, bar);
  const shapeMeter = el('div', 'mig-shape');
  const shapeBox = el('div', 'mig-shape-box');
  shapeMeter.append(shapeBox);
  if (control === 'shape') hud.append(shapeMeter);
  const loss = el('div', 'mig-loss');
  const card = el('div', 'herd-card');
  card.hidden = true;
  const home = el('a', 'herd-home', '← FlockSim');
  home.href = './';
  document.body.append(hud, loss, card, home);

  let level = 0;
  let flock: Flock | null = null;
  let course: Course = { things: [], strays: [], length: 1 };
  let playing = false;
  let travelled = 0;
  let start = 0; // birds at the start
  let lost = 0;
  let joined = 0;
  let strayTotal = 0;
  let tight = 0; // 0 loose to 1 packed
  let pressed = false;
  let heldFor = 0;
  let over = false;
  // Leader
  let ly = 0;
  let lvy = 0;
  let phase = 0;
  // Swarm: where the flock's middle is steered to
  let sy = 0;
  let svy = 0;
  // Shape
  let gy = 0;
  let shape = 0; // -1 narrow and tall to 1 short and wide
  const keys = new Set<string>();

  const aspect = () => canvas.clientWidth / canvas.clientHeight || 1;
  const run: Run = {
    control: { leader: RUN_LEADER, swarm: RUN_SWARM, shape: RUN_SHAPE }[control],
    joinReach: JOIN,
    avoid: AVOID,
    ground: GROUND,
    goal: [0, 0],
    pull: [0, 0],
    climb: 0,
    climbPull: 0,
    scroll: [0, 0],
  };

  const alive = () => start + joined - lost;
  const quota = () => Math.ceil(LEVELS[level].birds * LEVELS[level].quota);
  const starsFor = () => {
    const n = alive();
    if (n < quota()) return 0;
    return n >= start + strayTotal * 0.5 ? 3 : n >= start ? 2 : 1;
  };

  const setUp = () => {
    const L = LEVELS[level];
    const a = aspect();
    course = makeCourse(L, level, a);
    strayTotal = course.strays.reduce((s, g) => s + g.n, 0);
    start = L.birds;
    const homeX = (control === 'leader' ? LEADER_X : control === 'swarm' ? SWARM_X : SHAPE_X) * a;
    flock?.destroy();
    flock = new Flock(gpu, { ...settings, count: L.birds + strayTotal }, { x: homeX - 0.15, y: 0.05, radius: 0.25, heading: 0 });
    flock.packs = true;
    flock.run = run;
    flock.wind = [-SCROLL, 0];
    // The strays, waiting in the world ahead.
    const rnd = seeded(77 + level);
    const data = new Float32Array(strayTotal * 8);
    let k = 0;
    for (const g of course.strays) {
      for (let n = 0; n < g.n; n++, k++) {
        const at = rnd() * Math.PI * 2;
        const r = STRAY_SPREAD * Math.sqrt(rnd());
        data.set([g.x + Math.cos(at) * r * 1.6, g.y + Math.sin(at) * r, 0, WAITING_PHASE + rnd() * 6.28, SCROLL, 0, 0, 0], k * 8);
      }
    }
    flock.writeBirds(L.birds, data);
    flock.onHear = (h) => {
      if (sound.on) sound.hear(h);
      if (h.lost > lost) {
        if (playing) showLoss(h.lost - lost);
        lost = h.lost;
      }
      joined = Math.max(joined, h.joined);
    };
    travelled = 0;
    lost = 0;
    joined = 0;
    tight = 0;
    pressed = false;
    heldFor = 0;
    over = false;
    ly = 0.05;
    lvy = 0;
    sy = 0.05;
    svy = 0;
    gy = 0.05;
    shape = 0;
    hudLevel.textContent = `${NAMES[control]} · Level ${level + 1}`;
    paintLand();
    place();
  };

  const mask = document.createElement('canvas');
  const paintLand = () => {
    if (!flock) return;
    const scale = Math.min(devicePixelRatio || 1, 2);
    mask.width = Math.max(1, Math.min(4096, Math.round(canvas.clientWidth * scale)));
    mask.height = Math.max(1, Math.min(4096, Math.round(canvas.clientHeight * scale)));
    // Painted a little wider than the screen, the extra blended back in over
    // the left so that the mask tiles: it scrolls round and round.
    const blend = Math.round(mask.width * TILE_BLEND);
    const wide = document.createElement('canvas');
    wide.width = mask.width + blend;
    wide.height = mask.height;
    paintScenery(wide, LEVELS[level].scene, 300 + level, null, []);
    const g = mask.getContext('2d')!;
    g.globalCompositeOperation = 'copy';
    g.drawImage(wide, 0, 0);
    const end = document.createElement('canvas');
    end.width = blend;
    end.height = mask.height;
    const e = end.getContext('2d')!;
    e.drawImage(wide, -mask.width, 0);
    const fade = e.createLinearGradient(0, 0, blend, 0);
    fade.addColorStop(0, '#000');
    fade.addColorStop(1, 'transparent');
    e.globalCompositeOperation = 'destination-in';
    e.fillStyle = fade;
    e.fillRect(0, 0, blend, mask.height);
    g.globalCompositeOperation = 'source-over';
    g.drawImage(end, 0, 0);
    flock.setLand(mask, true);
  };
  let repaint = 0;
  addEventListener('resize', () => {
    clearTimeout(repaint);
    repaint = window.setTimeout(paintLand, 150);
  });

  // The things on screen now, nearest first, as many as the GPU takes.
  const place = () => {
    if (!flock) return;
    const a = aspect();
    flock.obstacles = course.things
      .map((t) => ({ kind: t.kind, x: t.x - travelled, y: t.y, radius: t.radius }))
      .filter((o) => o.x > -a - 0.25 && o.x < a + 0.25)
      .slice(0, MAX_OBSTACLES);
    const w = 2 * a;
    run.scroll = [(travelled * 0.25) / w, travelled / w];
  };

  let lossTimer = 0;
  let lossSum = 0;
  const showLoss = (n: number) => {
    lossSum += n;
    loss.textContent = `−${lossSum}`;
    loss.classList.remove('show');
    void loss.offsetWidth;
    loss.classList.add('show');
    clearTimeout(lossTimer);
    lossTimer = window.setTimeout(() => {
      lossSum = 0;
    }, 600);
  };

  const how: Record<Control, string[]> = {
    leader: [
      'You fly the red lead bird; the flock follows it. Tap (click, Space or a finger) to flap up.',
      'Hold to call the flock in tight: the leader glides down while you hold.',
      'The flock cuts corners behind you: climb too soon after a gap and the tail hits it. If the leader hits anything, it is over.',
    ],
    swarm: [
      'Hold (mouse, Space or a finger): the whole flock climbs and packs tight.',
      'Let go: it sinks and spreads out wide, which sweeps up more strays.',
    ],
    shape: [
      '↑ ↓ fly the flock higher or lower.',
      '→ makes it shorter and wider, ← narrower and taller. It keeps the shape you give it.',
    ],
  };

  const show = (title: string, lines: string[], buttons: [string, () => void][]) => {
    card.replaceChildren(el('h1', '', title), ...lines.map((t) => el('p', '', t)));
    const row = el('div', 'herd-buttons');
    for (const [label, act] of buttons) {
      const b = el('button', '', label);
      b.addEventListener('click', act);
      row.append(b);
    }
    card.append(row, levelGrid());
    card.hidden = false;
    playing = false;
    (row.firstElementChild as HTMLButtonElement | null)?.focus();
  };
  const loadStars = (): number[] => {
    try {
      const v = JSON.parse(localStorage.getItem(STARS_KEY) ?? '[]') as unknown;
      return Array.isArray(v) ? v.map((n) => Number(n) || 0) : [];
    } catch {
      return [];
    }
  };
  // Typing "unlock" opens every level, as in Herding (for trying them out).
  const UNLOCK_KEY = 'flocksim.migration.unlocked';
  const CHEAT = 'unlock';
  let typed = '';
  let unlocked = false;
  try {
    unlocked = localStorage.getItem(UNLOCK_KEY) === '1';
  } catch {
    // private browsing
  }
  addEventListener('keydown', (e) => {
    if (e.key.length !== 1) return;
    typed = (typed + e.key.toLowerCase()).slice(-CHEAT.length);
    if (typed !== CHEAT) return;
    unlocked = true;
    try {
      localStorage.setItem(UNLOCK_KEY, '1');
    } catch {
      // private browsing: open for this visit only
    }
    card.querySelectorAll<HTMLButtonElement>('.mig-levels button').forEach((b, i) => {
      b.disabled = false;
      b.title = LEVELS[i].name;
    });
  });
  // Every level, each with its stars. The first few are always open, to try
  // the controls on side by side; past them a level opens once the one before is won.
  const levelGrid = () => {
    const stars = loadStars();
    const grid = el('div', 'herd-levels mig-levels');
    LEVELS.forEach((L, i) => {
      const b = el('button', '', String(i + 1));
      b.append(el('span', 'herd-level-stars', starText(stars[i] ?? 0)));
      const open = i < ALWAYS_OPEN || (stars[i - 1] ?? 0) > 0 || unlocked;
      b.disabled = !open;
      b.title = open ? L.name : 'Win the level before to open it';
      if (i === level) b.classList.add('mig-current');
      b.addEventListener('click', () => { level = i; brief(); });
      grid.append(b);
    });
    return grid;
  };
  const brief = () => {
    setUp();
    const L = LEVELS[level];
    show(`${NAMES[control]} · ${level + 1}. ${L.name}`, [
      ...how[control],
      `Bring at least ${quota()} of your ${L.birds} birds to the end. Gold birds are strays: pass close to take them along.`,
      `★ ${quota()} birds · ★★ all ${L.birds} · ★★★ and half the strays`,
    ], [['Fly', play]]);
  };
  const play = () => {
    card.hidden = true;
    playing = true;
    pressed = false;
    keys.clear();
  };
  const finish = (won: boolean, why: string) => {
    over = true;
    const stars = won ? starsFor() : 0;
    if (won) {
      const all = loadStars();
      if (stars > (all[level] ?? 0)) {
        all[level] = stars;
        try {
          localStorage.setItem(STARS_KEY, JSON.stringify(Array.from(all, (n) => n ?? 0)));
        } catch {
          // private browsing
        }
      }
    }
    const next: [string, () => void][] = won && level < LEVELS.length - 1 ? [['Next level', () => { level++; brief(); }]] : [];
    show(won ? starText(stars) : why, [
      won ? `${alive()} birds made it (${quota()} needed), ${joined} strays picked up.` : `${alive()} birds left; ${quota()} needed.`,
      'Space or Enter to fly again.',
    ], [['Again', () => { setUp(); play(); }], ...next]);
  };

  // Input: one button for leader and swarm (mouse, finger, Space), the arrows for shape.
  const press = () => {
    if (!playing || pressed) return;
    pressed = true;
    heldFor = 0;
    if (control === 'leader') lvy = FLAP;
    sound.setOn(sound.on || sound.justStarted);
  };
  const release = () => {
    pressed = false;
  };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    press();
  });
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) canvas.addEventListener(end, release);
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'm' || e.key === 'M') {
      sound.setOn(sound.justStarted || !sound.playing);
      return;
    }
    if (e.key === 'Escape' && playing) {
      show('Paused', [], [['Go on', play], ['Start over', brief]]);
      return;
    }
    if (!playing) return;
    if (e.key === ' ') {
      e.preventDefault();
      if (!e.repeat) press();
    }
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      keys.add(e.key);
    }
  });
  addEventListener('keyup', (e) => {
    if (e.key === ' ') release();
    keys.delete(e.key);
  });
  addEventListener('blur', () => {
    keys.clear();
    release();
  });

  // Does the leader hit anything, at (x, y)?
  const leaderHits = (x: number, y: number) => {
    if (y < GROUND) return true;
    for (const o of flock?.obstacles ?? []) {
      const cy = o.kind === 'tower' ? Math.min(y, o.y) : o.kind === 'hanging' ? Math.max(y, o.y) : o.y;
      if (Math.hypot(x - o.x, y - cy) < o.radius + LEADER_REACH) return true;
    }
    return false;
  };

  const steer = (dt: number) => {
    const a = aspect();
    if (pressed) heldFor += dt;
    const holding = pressed && (control !== 'leader' || heldFor > HOLD_DELAY);
    const packTo = control === 'shape' ? 0.5 : holding ? 1 : 0;
    tight += (packTo - tight) * Math.min(PACK * dt, 1);
    const mix = (l: number, t: number) => l + (t - l) * tight;
    settings.separationRadius = mix(LOOSE.separationRadius, TIGHT.separationRadius);
    settings.cohesion = mix(LOOSE.cohesion, TIGHT.cohesion);
    const pull = mix(LOOSE.pull, TIGHT.pull);
    if (flock) flock.settings.separationRadius = settings.separationRadius;
    if (flock) flock.settings.cohesion = settings.cohesion;

    if (control === 'leader') {
      if (holding) lvy += (GLIDE - lvy) * Math.min(GLIDE_EASE * dt, 1);
      else lvy = Math.max(lvy - GRAVITY * dt, -MAX_FALL);
      ly += lvy * dt;
      if (ly > CEILING) {
        ly = CEILING;
        lvy = Math.min(lvy, 0);
      }
      const lx = LEADER_X * a;
      phase = (phase + (holding ? 4 : lvy > 0 ? 22 : 12) * dt) % (Math.PI * 2);
      flock?.writeBirds(0, new Float32Array([lx, ly, 0, phase, SCROLL, lvy, 0, 0]));
      run.goal = [lx - BEHIND, ly];
      run.pull = [pull, pull * 1.6];
      if (playing && !over && leaderHits(lx, ly)) finish(false, 'The leader crashed');
    } else if (control === 'swarm') {
      svy += ((pressed ? CLIMB : SINK) - svy) * Math.min(CLIMB_EASE * dt, 1);
      sy = Math.max(GROUND - 0.2, Math.min(CEILING - 0.1, sy + svy * dt));
      run.goal = [SWARM_X * a, sy];
      run.pull = [pull, pull];
      run.climb = svy;
      run.climbPull = CLIMB_PULL;
    } else {
      const up = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);
      const wide = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
      gy = Math.max(GROUND + 0.05, Math.min(CEILING - 0.1, gy + up * SHAPE_MOVE * dt));
      shape = Math.max(-1, Math.min(1, shape + wide * SHAPE_RATE * dt));
      run.goal = [SHAPE_X * a, gy];
      // Wide: held loosely along x, firmly along y; tall the other way.
      run.pull = [SHAPE_PULL * Math.exp(-SHAPE_STRETCH * shape), SHAPE_PULL * Math.exp(SHAPE_STRETCH * shape)];
    }
  };

  const step = (dt: number) => {
    if (playing) {
      travelled += SCROLL * dt;
      steer(dt);
      if (!over && alive() < quota()) finish(false, 'Too few birds left');
      else if (!over && travelled >= course.length) finish(true, '');
    }
    place();
    if (flock) {
      const sky = skyAt(settings.followClock ? clockHour() : settings.hour);
    // A real bird of the Kind menu keeps the sky's colour: its plumage gives way to it in the dark (fs_species).
    if (settings.birdColour >= 0 && speciesOf(settings.birdColour) < 0) sky.bird = rgbFromNumber(settings.birdColour);
      flock.frame(playing ? dt : 0, sky, camera);
    }
  };

  brief();

  let last = performance.now();
  const tick = (now: number) => {
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    if (!(import.meta.env.DEV && frozen)) step(dt);
    const n = alive();
    hudBirds.textContent = `${n} birds · ${quota()} needed`;
    hudBirds.classList.toggle('mig-low', n < quota() * 1.1);
    hudStars.textContent = starText(starsFor());
    barFill.style.width = `${Math.min(travelled / course.length, 1) * 100}%`;
    shapeBox.style.width = `${(50 * Math.exp(0.5 * shape)).toFixed(1)}%`;
    shapeBox.style.height = `${(50 * Math.exp(-0.5 * shape)).toFixed(1)}%`;
    frame = document.hidden ? 0 : requestAnimationFrame(tick);
  };
  let frame = requestAnimationFrame(tick);
  whenDrawn(gpu);
  let tuning = false;
  let frozen = false; // DEV: the clock stopped between advances, to look
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
      if (playing && !tuning) show('Paused', [], [['Go on', play], ['Start over', brief]]);
    } else if (frame === 0) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  });

  // Space or Enter on a card plays its first button (it has the focus), which the browser does already.

  if (import.meta.env.DEV) {
    Object.assign(window, {
      migration: {
        get state() {
          return { level, travelled, length: course.length, alive: alive(), lost, joined, quota: quota(), playing, over, ly, sy, gy, shape, tight, obstacles: flock?.obstacles };
        },
        set level(n: number) { level = n; brief(); },
        play,
        set frozen(v: boolean) { frozen = v; },
        set press(v: boolean) { if (v) { playing = true; press(); } else release(); },
        key(k: string, down: boolean) { if (down) keys.add(k); else keys.delete(k); },
        // Plays on at 60 frames a second whatever the display; bot(t) is called each frame.
        async advance(seconds: number, bot?: (t: number) => void) {
          tuning = true;
          for (let k = 0; k < seconds * 60 && playing; k++) {
            bot?.(travelled);
            step(1 / 60);
            if (k % 6 === 5) await gpu.device.queue.onSubmittedWorkDone();
          }
          tuning = false;
          return this.state;
        },
      },
    });
  }
}

function showMessage(text: string): void {
  const m = document.getElementById('message')!;
  m.textContent = text;
  m.hidden = false;
}

export function runMigration(control: Control): void {
  startMigration(control).catch((err: unknown) => showMessage(err instanceof Error ? err.message : String(err)));
}
