import './style.css';
import './herding.css';
import { initGpu } from './gpu';
import { Flock, MODE_2D, defaultsFor, type FlockSettings } from './flock';
import { OrbitCamera } from './camera';
import { BIRD_COLOURS, loadSettings } from './panel';
import { clockHour, rgbFromNumber, skyAt } from './sky';
import { FlockSound } from './sound';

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
}

// Star times from autopilot rounds (herd.demo()), which win in about 11-25 s
// on level 1 up to 29-38 s on level 5, where it wins only half its rounds.
const LEVELS: Level[] = [
  { goal: 0.6, seconds: 60, hawks: 1, ring: 0.32, roost: 0.85, hold: 2, stars: [15, 30] },
  { goal: 0.65, seconds: 60, hawks: 2, ring: 0.3, roost: 0.7, hold: 2, stars: [18, 35] },
  { goal: 0.7, seconds: 60, hawks: 3, ring: 0.28, roost: 0.55, hold: 3, stars: [20, 40] },
  { goal: 0.75, seconds: 75, hawks: 4, ring: 0.27, roost: 0.4, hold: 3, stars: [25, 45] },
  { goal: 0.8, seconds: 75, hawks: 5, ring: 0.26, roost: 0.25, hold: 4, stars: [35, 55] },
];
const BIRDS = 800;
const START_RADIUS = 0.2;

const STORAGE_KEY = 'flocksim.settings'; // the sky and bird colour come from the simulation
const BEST_KEY = 'flocksim.herding.level'; // the furthest level reached
const STARS_KEY = 'flocksim.herding.stars'; // the most stars won on each level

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
  const gpu = await initGpu(canvas);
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
  const bar = el('div', 'herd-bar');
  const barFill = el('div', 'herd-bar-fill');
  const barGoal = el('div', 'herd-bar-goal');
  bar.append(barFill, barGoal);
  hudLevel.append(hudLevelText, hudStars);
  hud.append(hudLevel, hudShare, hudTime, bar);
  const card = el('div', 'herd-card');
  card.hidden = true;
  const home = el('a', 'herd-home', '← FlockSim');
  home.href = './';
  document.body.append(ring, hud, card, home);

  let level = Math.min(Number(localStorage.getItem(BEST_KEY)) || 0, LEVELS.length - 1);
  let flock: Flock | null = null;
  let playing = false;
  let left = 0; // seconds
  let held = 0; // seconds the goal has been met
  let share = 0;
  let outside: [number, number] | null = null; // the middle of the birds not yet in the ring
  let start = { x: 0, y: 0 }; // where the flock set out from
  let auto = false; // the autopilot is playing (development builds)
  let zone = { fx: 0.55, fy: 0 }; // the ring's centre, as shares of the half-width and half-height

  // From the layout: the canvas's own size may not be set yet on the first round.
  const aspect = () => canvas.clientWidth / canvas.clientHeight || 1;

  // A new round: the flock together in one corner, flying away from the
  // ring, and the ring across the sky from it.
  const setUp = () => {
    const L = LEVELS[level];
    // Along the longer side of the screen: across it, or up and down on a phone held upright.
    const a = aspect();
    const wide = a >= 1;
    const side = Math.random() < 0.5 ? -1 : 1;
    const along = (Math.random() - 0.5) * 0.8;
    zone = wide ? { fx: side * 0.55, fy: along } : { fx: along, fy: side * 0.55 };
    const from = wide ? { fx: -side * 0.55, fy: (Math.random() - 0.5) * 0.8 } : { fx: (Math.random() - 0.5) * 0.8, fy: -side * 0.55 };
    const x = from.fx * a;
    const y = from.fy;
    start = { x, y };
    flock?.destroy();
    flock = new Flock(gpu, { ...settings, predators: L.hawks }, {
      x,
      y,
      radius: START_RADIUS,
      // Away from the ring, more or less.
      heading: Math.atan2(y - zone.fy, x - zone.fx * a) + (Math.random() - 0.5) * 0.8,
    });
    flock.onHear = (h) => {
      if (sound.on) sound.hear(h);
      share = h.inZone;
      outside = h.outside;
    };
    left = L.seconds;
    held = 0;
    share = 0;
    hudLevelText.data = `Level ${level + 1}`;
    barGoal.style.left = percent(L.goal).replace(' ', '');
    outside = null;
    if (import.meta.env.DEV) Object.assign(window, { flock, sound });
  };

  const show = (title: string, lines: string[], buttons: [string, () => void][]) => {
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
      'Hold the mouse button (or a finger) down: the birds flee the pointer.' +
        (L.hawks ? ` Watch out for the ${L.hawks > 1 ? `${L.hawks} hawks` : 'hawk'}: ${L.hawks > 1 ? 'they hunt' : 'it hunts'} the birds outside the ring. In the ring they are safe.` : ''),
      ...(L.roost < 1 ? ['The ring holds the birds loosely here: they drift out unless you keep them in.'] : []),
      `★★★ within ${clock(L.stars[0])}, ★★ within ${clock(L.stars[1])}.` + (best ? ` Your best: ${starText(best)}` : ''),
    ], [
      ['Start', play],
      // The game opens on the furthest level reached; this goes back to the first.
      ...(level > 0 ? [['Start from level 1', () => { level = 0; brief(); }] as [string, () => void]] : []),
    ]);
  };
  const won = () => {
    const time = LEVELS[level].seconds - left;
    const last = level === LEVELS.length - 1;
    localStorage.setItem(BEST_KEY, String(Math.min(level + 1, LEVELS.length - 1)));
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
      ...(last ? ['That was the last level.'] : []),
    ], last
      ? [['Play again', () => { level = 0; brief(); }], ['Back to FlockSim', () => { location.href = './'; }]]
      : [['Next level', () => { level++; brief(); }], ['Play again', brief]]);
  };
  const lost = () => {
    show("Time's up", [`${percent(share)} of the flock in the ring; ${percent(LEVELS[level].goal)} needed.`], [
      ['Try again', brief],
      ...(level > 0 ? [['Level 1', () => { level = 0; brief(); }] as [string, () => void]] : []),
    ]);
  };

  // The pointer hunts while it is held down, as in the simulation's 2D view.
  const hunt = (e: PointerEvent) => {
    if (!flock) return;
    if (!(e.buttons & 1) || !playing) {
      flock.cursor = null;
      canvas.classList.remove('hunting');
      return;
    }
    const r = canvas.getBoundingClientRect();
    flock.cursor = [((e.clientX - r.left) / r.width * 2 - 1) * (r.width / r.height), 1 - ((e.clientY - r.top) / r.height) * 2];
    canvas.classList.add('hunting');
  };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    hunt(e);
  });
  canvas.addEventListener('pointermove', hunt);
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    canvas.addEventListener(end, () => {
      if (flock) flock.cursor = null;
      canvas.classList.remove('hunting');
    });
  }
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'm' || e.key === 'M') {
      sound.setOn(sound.justStarted || !sound.playing);
    } else if (e.key === 'Escape' && playing) {
      show('Paused', [`${clock(left)} left.`], [['Go on', play], ['Start over', brief]]);
    }
  });

  brief();

  // The ring's centre in world units, kept wholly on the screen.
  const ringAt = (L: Level): [number, number] => {
    const a = aspect();
    const fit = (x: number, half: number) => Math.max(-(half - L.ring - 0.04), Math.min(half - L.ring - 0.04, x));
    return [fit(zone.fx * a, a), fit(zone.fy, 1)];
  };

  // One step of the game: the clock, then the flock's flight. The clock runs
  // on game time, so slow frames slow the round down rather than cut it short.
  const step = (dt: number) => {
    const L = LEVELS[level];
    if (playing) {
      left -= dt;
      held = share >= L.goal ? held + dt : 0;
      if (held >= L.hold) won();
      else if (left <= 0) lost();
    }
    const [zx, zy] = ringAt(L);
    if (flock) {
      flock.zone = [zx, zy, L.ring];
      flock.roost = L.roost;
      const sky = skyAt(settings.followClock ? clockHour() : settings.hour);
      if (settings.birdColour >= 0) sky.bird = rgbFromNumber(settings.birdColour);
      // The flock holds still on the cards: before Start, paused, and at the end.
      flock.frame(playing ? dt : 0, sky, camera);
    }
  };

  // The autopilot (development builds): it holds the pointer just behind the
  // birds still outside the ring, on the far side from it, so they flee
  // toward it. herd.demo() plays a round with it, as fast as the GPU allows.
  const BEHIND = 0.12; // how far behind the stragglers' middle the pointer is held
  const steer = () => {
    if (!flock) return;
    if (!outside || !playing) {
      flock.cursor = null;
      return;
    }
    const [zx, zy] = ringAt(LEVELS[level]);
    const dx = outside[0] - zx;
    const dy = outside[1] - zy;
    const d = Math.hypot(dx, dy) || 1;
    flock.cursor = [outside[0] + (dx / d) * BEHIND, outside[1] + (dy / d) * BEHIND];
  };
  if (import.meta.env.DEV) {
    Object.assign(window, {
      herd: {
        get share() { return share; },
        get left() { return left; },
        get start() { return start; },
        get outside() { return outside; },
        get level() { return level; },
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
          if (flock) flock.cursor = null;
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
    hudShare.textContent = `${percent(share)} in · need ${percent(L.goal)}`;
    hudTime.textContent = clock(left);
    hudTime.classList.toggle('short', playing && left < 10);
    barFill.style.width = percent(Math.min(share, 1)).replace(' ', '');
    barFill.classList.toggle('met', met);

    frame = document.hidden ? 0 : requestAnimationFrame(tick);
  };
  let frame = requestAnimationFrame(tick);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
      if (playing) show('Paused', [`${clock(left)} left.`], [['Go on', play], ['Start over', brief]]);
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
