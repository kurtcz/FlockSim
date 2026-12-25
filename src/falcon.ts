import './style.css';
import './herding.css';
import './falcon.css';
import { prepareGpu, whenDrawn } from './loader';
import { Flock, MODE_2D, defaultsFor, type Falcon, type FlockSettings, type Obstacle } from './flock';
import { OrbitCamera } from './camera';
import { BIRD_COLOURS, loadSettings } from './panel';
import { speciesOf } from './species-mesh';
import { clockHour, rgbFromNumber, skyAt } from './sky';
import { beatRate } from './raptors';
import { FlockSound } from './sound';
import { paintScenery, type Scene } from './scenery';

// Falcon: a game on the 2D sky in which the player is the bird of prey. The
// falcon flies toward the pointer, turning as a bird does, never on the spot,
// and dives (faster, but turning wider) while the button or a finger is down.
// A bird it reaches in a dive is caught: marked in gold, not killed, and it flies on with
// the flock. But a falcon can't single a bird out of a crowd, so a bird in the
// thick of the flock is safe: the player must split one off first. The GPU
// does the catching (fly in flock.wgsl) and counts the catches (Hearing.caught).

interface Level {
  goal: number; // birds to catch
  seconds: number;
  birds: number; // in the flock
  crowd: number; // the most neighbours a bird may have and still be caught
  stars: [number, number]; // seconds within which a round wins three stars, and two
  // Chimneys and balloons the falcon can't fly through (and the flock flows
  // round): x as a share of the half-width (-1 to 1), y and radius in world units.
  obstacles?: { kind: 'tower' | 'balloon'; x: number; y: number; radius: number }[];
  wind?: number; // a steady wind across the sky, world units a second, its way chosen each round
}

const CHAPTERS = ['Open sky', 'Chimneys and balloons'];
const CHAPTER = 5;
const SCENES: Scene[] = ['country', 'mill'];

const LEVELS: Level[] = [
  { goal: 3, seconds: 60, birds: 400, crowd: 4, stars: [12, 25] },
  { goal: 5, seconds: 75, birds: 600, crowd: 3, stars: [20, 35] },
  { goal: 6, seconds: 75, birds: 800, crowd: 2, stars: [20, 35] },
  { goal: 8, seconds: 100, birds: 800, crowd: 2, stars: [30, 50] },
  { goal: 10, seconds: 100, birds: 1000, crowd: 1, stars: [25, 45] },
  {
    goal: 5, seconds: 75, birds: 600, crowd: 3, stars: [20, 35],
    obstacles: [{ kind: 'tower', x: 0, y: -0.2, radius: 0.08 }],
  },
  {
    goal: 6, seconds: 75, birds: 700, crowd: 2, stars: [20, 35],
    obstacles: [
      { kind: 'tower', x: -0.4, y: 0.0, radius: 0.08 },
      { kind: 'tower', x: 0.4, y: -0.3, radius: 0.08 },
    ],
  },
  {
    goal: 6, seconds: 60, birds: 800, crowd: 2, stars: [15, 25],
    obstacles: [
      { kind: 'balloon', x: -0.45, y: 0.35, radius: 0.11 },
      { kind: 'balloon', x: 0.1, y: -0.15, radius: 0.1 },
      { kind: 'balloon', x: 0.55, y: 0.45, radius: 0.1 },
    ],
  },
  {
    goal: 8, seconds: 110, birds: 800, crowd: 1, stars: [40, 65],
    obstacles: [
      { kind: 'tower', x: -0.55, y: 0.1, radius: 0.09 },
      { kind: 'balloon', x: 0, y: 0.4, radius: 0.11 },
      { kind: 'tower', x: 0.55, y: 0.1, radius: 0.09 },
    ],
  },
  {
    goal: 10, seconds: 120, birds: 1000, crowd: 1, stars: [45, 75],
    obstacles: [
      { kind: 'tower', x: -0.6, y: -0.1, radius: 0.09 },
      { kind: 'balloon', x: -0.2, y: 0.45, radius: 0.1 },
      { kind: 'tower', x: 0.2, y: 0.15, radius: 0.09 },
      { kind: 'balloon', x: 0.6, y: -0.1, radius: 0.1 },
    ],
  },
];

// The falcon's flight, in world units (the sky is 2 tall) and seconds. The
// flock flies at 0.14 to 0.3, fleeing up to about 0.55: gliding, the falcon
// can't catch a fleeing bird; diving, it can, for a while.
const CRUISE = 0.4;
const DIVE = 0.9;
const TURN = 3.6; // radians a second, gliding
const DIVE_TURN = 1.7; // diving
const EASE = 2.5; // how quickly it picks up or loses speed (a second)
const REACH = 0.03; // how close it catches a bird
const COOLDOWN = 1.2; // seconds between catches
const EDGE = 0.1; // how far inside the edge of the screen it starts to turn back
// The dive's breath: it runs down in DIVE_TIME seconds of diving and fills
// again, in REFILL seconds, only while not diving; run empty, it works again
// only from REARM.
const DIVE_TIME = 1.6;
const REFILL = 3;
const REARM = 0.3;
const CROWD_HINT = 2.5; // seconds between hints that the falcon met a crowd too thick

const STORAGE_KEY = 'flocksim.settings';
const BEST_KEY = 'flocksim.falcon.level';
const STARS_KEY = 'flocksim.falcon.stars';

const starsFor = (L: Level, time: number) => (time <= L.stars[0] ? 3 : time <= L.stars[1] ? 2 : 1);
const starText = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);
const loadStars = (): number[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(STARS_KEY) ?? '[]') as unknown;
    return Array.isArray(saved) ? saved.map((n) => Number(n) || 0) : [];
  } catch {
    return [];
  }
};
const opened = () => {
  let won = -1;
  loadStars().forEach((n, i) => {
    if (n > 0) won = i;
  });
  return Math.min(Math.max(Number(localStorage.getItem(BEST_KEY)) || 0, won + 1), LEVELS.length - 1);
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
const birdsText = (n: number) => `${n} bird${n === 1 ? '' : 's'}`;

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
    predators: 1, // the falcon
  };
  const camera = new OrbitCamera(canvas, () => false, () => {});
  const sound = new FlockSound();
  sound.setBird(BIRD_COLOURS.find(({ colour }) => colour === settings.birdColour)?.name);
  sound.setVolumes(settings.birdVolume, settings.windVolume);

  // The HUD, the cards, the mark where the falcon is heading, and the catches as they happen.
  const hud = el('div', 'herd-hud');
  const hudLevel = el('span', 'herd-level');
  const hudLevelText = document.createTextNode('');
  const hudStars = el('span', 'herd-stars');
  const hudCaught = el('span', 'herd-share');
  const hudTime = el('span', 'herd-time');
  const bar = el('div', 'herd-bar');
  const barFill = el('div', 'herd-bar-fill');
  bar.append(barFill);
  const meter = el('div', 'herd-meter');
  const meterFill = el('div', 'herd-meter-fill');
  meter.append(meterFill);
  hudLevel.append(hudLevelText, hudStars);
  hud.append(hudLevel, hudCaught, hudTime, bar, meter);
  const hint = el('div', 'falcon-hint');
  hint.hidden = true;
  const target = el('div', 'falcon-target');
  const card = el('div', 'herd-card');
  card.hidden = true;
  const home = el('a', 'herd-home', '← FlockSim');
  home.href = './';
  document.body.append(target, hud, hint, card, home);

  let level = opened();
  let flock: Flock | null = null;
  let playing = false;
  let left = 0;
  let caught = 0;
  let lastCatch = 0; // seconds of flight at the last catch the GPU reported
  let lastCrowd = 0; // and at the last crowd too thick
  let hinted = -Infinity; // when the crowd hint was last shown (game seconds)
  let breath = 1; // the dive's, 0 to 1
  let spent = false;
  let obstacles: Obstacle[] = [];
  let wind: [number, number] = [0, 0];
  let played = 0; // game seconds into the round
  // The falcon. heading in radians, 0 to the right.
  const falcon: Falcon = { pos: [0, 0], vel: [0, 0], phase: 0, diving: false, reach: REACH, crowd: 0, cooldown: COOLDOWN };
  let heading = 0;
  let speed = CRUISE;
  // Steering: toward the pointer (world units), or by the keys.
  let aim: [number, number] | null = null;
  let pressed = false; // the button or a finger is down: dive
  const keys = new Set<string>();

  const aspect = () => canvas.clientWidth / canvas.clientHeight || 1;

  const setUp = () => {
    const L = LEVELS[level];
    const a = aspect();
    obstacles = (L.obstacles ?? []).map((o) => ({ kind: o.kind, x: o.x * a, y: o.y, radius: o.radius }));
    // The flock in the middle of the sky, the falcon coming in from one side, low.
    const side = Math.random() < 0.5 ? -1 : 1;
    const flockStart = { x: (Math.random() - 0.5) * 0.6 * a, y: 0.25 + Math.random() * 0.3, radius: 0.3, heading: Math.random() * Math.PI * 2 };
    flock?.destroy();
    flock = new Flock(gpu, { ...settings, count: L.birds }, flockStart);
    flock.packs = true;
    flock.obstacles = obstacles;
    flock.falcon = falcon;
    falcon.crowd = L.crowd;
    falcon.pos = [side * (a - 0.15), -0.6];
    heading = side > 0 ? Math.PI * 0.85 : Math.PI * 0.15;
    speed = CRUISE;
    falcon.vel = [Math.cos(heading) * speed, Math.sin(heading) * speed];
    falcon.diving = false;
    aim = null;
    const way = Math.random() < 0.5 ? -1 : 1;
    wind = L.wind ? [way * L.wind, 0] : [0, 0];
    flock.onHear = (h) => {
      if (sound.on) sound.hear(h);
      if (h.caught > caught) {
        caught = h.caught;
        if (h.caughtWhen > lastCatch) {
          lastCatch = h.caughtWhen;
          if (playing) burst(h.caughtAt);
        }
      }
      if (h.crowdedWhen > lastCrowd) {
        lastCrowd = h.crowdedWhen;
        if (playing && played - hinted > CROWD_HINT) {
          hinted = played;
          showHint('Too many together to pick one out: split one off');
        }
      }
    };
    left = L.seconds;
    played = 0;
    caught = 0;
    lastCatch = 0;
    lastCrowd = 0;
    hinted = -Infinity;
    breath = 1;
    spent = false;
    hint.hidden = true;
    hudLevelText.data = `Level ${level + 1}`;
    paintLand();
    if (import.meta.env.DEV) Object.assign(window, { flock, sound });
  };

  const mask = document.createElement('canvas');
  const paintLand = () => {
    if (!flock) return;
    const scale = Math.min(devicePixelRatio || 1, 2);
    mask.width = Math.max(1, Math.min(4096, Math.round(canvas.clientWidth * scale)));
    mask.height = Math.max(1, Math.min(4096, Math.round(canvas.clientHeight * scale)));
    paintScenery(mask, SCENES[Math.min(Math.floor(level / CHAPTER), SCENES.length - 1)], 100 + level, null, obstacles);
    flock.setLand(mask);
  };
  let repaint = 0;
  addEventListener('resize', () => {
    clearTimeout(repaint);
    repaint = window.setTimeout(paintLand, 150);
  });

  // A catch: a burst of gold where it happened, and a count by it.
  const burst = (at: [number, number]) => {
    const r = canvas.getBoundingClientRect();
    const px = r.height / 2;
    const b = el('div', 'falcon-burst', `${caught}`);
    b.style.left = `${r.left + r.width / 2 + at[0] * px}px`;
    b.style.top = `${r.top + r.height / 2 - at[1] * px}px`;
    document.body.append(b);
    b.addEventListener('animationend', () => b.remove());
  };
  let hintTimer = 0;
  const showHint = (text: string) => {
    hint.textContent = text;
    hint.hidden = false;
    clearTimeout(hintTimer);
    hintTimer = window.setTimeout(() => {
      hint.hidden = true;
    }, 2000);
  };

  const show = (title: string, lines: string[], buttons: [string, () => void][]) => {
    card.classList.remove('wide');
    hud.style.visibility = '';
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
    hint.hidden = true;
    (row.firstElementChild as HTMLButtonElement | null)?.focus();
  };

  // Typing "unlock" opens every level, as in Herding.
  const CHEAT = 'unlock';
  let typed = '';
  let unlocked = false;
  addEventListener('keydown', (e) => {
    if (e.key.length !== 1) return;
    typed = (typed + e.key.toLowerCase()).slice(-CHEAT.length);
    if (typed !== CHEAT) return;
    try {
      localStorage.setItem(BEST_KEY, String(LEVELS.length - 1));
    } catch {
      // private browsing
    }
    unlocked = true;
    if (card.classList.contains('wide')) levels();
  });

  const levels = () => {
    setUp();
    const stars = loadStars();
    const open = unlocked ? LEVELS.length - 1 : opened();
    const total = stars.reduce((a, n) => a + (n || 0), 0);
    card.replaceChildren(el('h1', '', 'Falcon'), el('p', 'herd-total', `${total} of ${3 * LEVELS.length} ★`));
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
    hud.style.visibility = 'hidden';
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
    show(`Falcon · Level ${level + 1}`, [
      `You are the falcon. Catch ${birdsText(L.goal)} within ${clock(L.seconds)}.`,
      'The falcon flies toward the pointer (or turn it with ← →). Hold the mouse button, a finger or Space down to dive: ' +
        'only a dive catches. Diving, the falcon is fast enough to catch a fleeing bird, but turns wide, and only for a breath at a time.',
      'A bird in the thick of the flock is safe: you can\'t pick one out of a crowd. Split one off, then catch it.',
      ...(L.obstacles?.length ? ['Chimneys and balloons stand in the sky: the falcon can\'t fly through them, but the flock parts round them.'] : []),
      `★★★ within ${clock(L.stars[0])}, ★★ within ${clock(L.stars[1])}.` + (best ? ` Your best: ${starText(best)}` : ''),
    ], [
      ['Start', play],
      ['Levels', levels],
    ]);
  };
  const won = () => {
    const time = played;
    const last = level === LEVELS.length - 1;
    try {
      localStorage.setItem(BEST_KEY, String(Math.max(opened(), Math.min(level + 1, LEVELS.length - 1))));
    } catch {
      // private browsing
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
        // private browsing
      }
    }
    show(last ? 'The sky is yours' : 'Well flown!', [
      starText(stars) + (better && before > 0 ? ' · new best' : ''),
      `Level ${level + 1}: ${birdsText(caught)} caught in ${clock(time)}.`,
      ...(stars < 3 ? [`${starText(stars + 1)} within ${clock(LEVELS[level].stars[3 - stars - 1])}.`] : []),
      ...(last ? [`All levels: ${all.reduce((a, n) => a + (n || 0), 0)} of ${3 * LEVELS.length} stars.`, 'That was the last level, for now.'] : []),
    ], last
      ? [['Levels', levels], ['Play again', brief]]
      : [['Next level', () => { level++; brief(); }], ['Play again', brief], ['Levels', levels]]);
  };
  const lost = () => {
    show("Time's up", [`${birdsText(caught)} caught; ${LEVELS[level].goal} needed.`], [
      ['Try again', brief],
      ['Levels', levels],
    ]);
  };
  const pause = () => show('Paused', [`${clock(left)} left.`], [['Go on', play], ['Start over', brief], ['Levels', levels]]);

  // The pointer: where the falcon heads; held down, it dives.
  const toWorld = (e: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width * 2 - 1) * (r.width / r.height), 1 - ((e.clientY - r.top) / r.height) * 2];
  };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    aim = toWorld(e);
    pressed = true;
  });
  canvas.addEventListener('pointermove', (e) => {
    aim = toWorld(e);
    pressed = (e.buttons & 1) === 1;
  });
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    canvas.addEventListener(end, () => {
      pressed = false;
    });
  }
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'm' || e.key === 'M') {
      sound.setOn(sound.justStarted || !sound.playing);
    } else if (e.key === 'Escape' && playing) {
      pause();
    } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ', 'a', 'd', 'A', 'D'].includes(e.key) && playing) {
      e.preventDefault();
      keys.add(e.key.toLowerCase());
      if (e.key !== ' ') aim = null; // the keys steer now, until the pointer moves
    }
  });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());

  // The falcon's flight: it turns toward where it is steered, no faster than
  // it can, picks up or loses speed gradually, turns back from the edges of
  // the sky and is carried by the wind.
  const fly = (dt: number) => {
    const a = aspect();
    const diving = playing && (pressed || keys.has(' ')) && !spent;
    if (diving) {
      breath = Math.max(breath - dt / DIVE_TIME, 0);
      if (breath === 0) spent = true;
    } else if (!(pressed || keys.has(' '))) {
      breath = Math.min(breath + dt / REFILL, 1);
      if (spent && breath >= REARM) spent = false;
    }
    falcon.diving = diving;
    const [x, y] = falcon.pos;
    const turn = (diving ? DIVE_TURN : TURN) * dt;
    let want: number | null = null;
    const steer = (keys.has('arrowright') || keys.has('d') ? -1 : 0) + (keys.has('arrowleft') || keys.has('a') ? 1 : 0);
    if (aim && Math.hypot(aim[0] - x, aim[1] - y) > 0.03) want = Math.atan2(aim[1] - y, aim[0] - x);
    // Near an edge, it turns back in, whatever it is steered toward.
    const ex = a - EDGE;
    const ey = 1 - EDGE;
    if (Math.abs(x) > ex || Math.abs(y) > ey) {
      const back = Math.atan2(Math.abs(y) > ey ? -Math.sign(y) : 0, Math.abs(x) > ex ? -Math.sign(x) : 0);
      const off = Math.abs(Math.atan2(Math.sin(back - heading), Math.cos(back - heading)));
      if (off > Math.PI / 2 || want === null) want = back;
    }
    if (steer !== 0 && !(want !== null && (Math.abs(x) > ex || Math.abs(y) > ey))) {
      heading += steer * turn;
    } else if (want !== null) {
      const d = Math.atan2(Math.sin(want - heading), Math.cos(want - heading));
      heading += Math.max(-turn, Math.min(turn, d));
    }
    speed += ((diving ? DIVE : CRUISE) - speed) * Math.min(EASE * dt, 1);
    let vx = Math.cos(heading) * speed;
    let vy = Math.sin(heading) * speed;
    let px = x + (vx + wind[0]) * dt;
    let py = y + (vy + wind[1]) * dt;
    // Into a chimney or a balloon: it is turned along its side, its dive broken off.
    for (const o of obstacles) {
      const cy = o.kind === 'tower' ? Math.min(py, o.y) : o.y;
      const dx = px - o.x;
      const dy = py - cy;
      const d = Math.hypot(dx, dy);
      const room = o.radius + 0.02;
      if (d >= room) continue;
      const nx = d > 1e-6 ? dx / d : 0;
      const ny = d > 1e-6 ? dy / d : 1;
      px = o.x + nx * room;
      py = cy + ny * room;
      const inward = vx * nx + vy * ny;
      if (inward < 0) {
        vx -= inward * nx;
        vy -= inward * ny;
        heading = Math.atan2(vy, vx);
        speed = Math.min(speed, CRUISE);
      }
    }
    // At the edge of the sky, flying out of it: it is turned back, so that it
    // can't be pinned there, say between a chimney and the ground.
    if ((px <= -a && vx < 0) || (px >= a && vx > 0)) vx = -vx;
    if ((py <= -1 && vy < 0) || (py >= 1 && vy > 0)) vy = -vy;
    heading = Math.atan2(vy, vx);
    falcon.pos = [Math.max(-a, Math.min(a, px)), Math.max(-1, Math.min(1, py))];
    falcon.vel = [vx, vy];
    falcon.phase = (falcon.phase + Math.PI * 2 * beatRate(flock?.playerKind ?? 'hawk', vy / Math.max(Math.hypot(vx, vy), 1e-6)) * dt) % (Math.PI * 2);
  };

  const step = (dt: number) => {
    const L = LEVELS[level];
    if (playing) {
      left -= dt;
      played += dt;
      fly(dt);
      if (caught >= L.goal) won();
      else if (left <= 0) lost();
    }
    if (flock) {
      flock.wind = wind;
      const sky = skyAt(settings.followClock ? clockHour() : settings.hour);
    // A real bird of the Kind menu keeps the sky's colour: its plumage gives way to it in the dark (fs_species).
    if (settings.birdColour >= 0 && speciesOf(settings.birdColour) < 0) sky.bird = rgbFromNumber(settings.birdColour);
      flock.frame(playing ? dt : 0, sky, camera);
    }
  };

  levels();

  let last = performance.now();
  const tick = (now: number) => {
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    step(dt);
    const L = LEVELS[level];
    hudStars.textContent = starText(starsFor(L, played));
    hudCaught.textContent = `${caught} of ${L.goal} caught`;
    hudTime.textContent = clock(left);
    hudTime.classList.toggle('short', playing && left < 10);
    barFill.style.width = `${Math.min(caught / L.goal, 1) * 100}%`;
    meterFill.style.width = `${(breath * 100).toFixed(1)}%`;
    meter.classList.toggle('spent', spent);
    meter.classList.toggle('low', !spent && breath < 0.25);
    // Where the falcon is heading.
    target.hidden = !playing || !aim;
    canvas.style.cursor = playing ? 'none' : 'default'; // the target stands in for the arrow, but not under a card
    if (aim) {
      const r = canvas.getBoundingClientRect();
      const px = r.height / 2;
      target.style.left = `${r.left + r.width / 2 + aim[0] * px}px`;
      target.style.top = `${r.top + r.height / 2 - aim[1] * px}px`;
      target.classList.toggle('diving', falcon.diving);
    }
    frame = document.hidden ? 0 : requestAnimationFrame(tick);
  };
  let frame = requestAnimationFrame(tick);
  whenDrawn(gpu);
  let tuning = false; // the dev hook is playing: don't pause when the page is hidden
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
      if (playing && !tuning) pause();
    } else if (frame === 0) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  });

  if (import.meta.env.DEV) {
    Object.assign(window, {
      falconGame: {
        falcon,
        get caught() { return caught; },
        get level() { return level; },
        set level(n: number) { level = n; brief(); },
        set aim(v: [number, number] | null) { aim = v; },
        set dive(v: boolean) { pressed = v; },
        start() { (card.querySelector('button') as HTMLButtonElement | null)?.click(); },
        // Plays on at 60 frames a second regardless of the display, for tuning with a bot: steer(t) is called each frame.
        tune(crowd: number) { falcon.crowd = crowd; },
        async advance(seconds: number, steer?: (t: number) => void) {
          tuning = true;
          for (let k = 0; k < seconds * 60 && playing; k++) {
            steer?.(played);
            step(1 / 60);
            if (k % 6 === 5) await gpu.device.queue.onSubmittedWorkDone();
          }
          tuning = false;
          return { caught, played, playing };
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

start().catch((err: unknown) => showMessage(err instanceof Error ? err.message : String(err)));
