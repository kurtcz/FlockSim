// The loading screen (#loader in each page, styled by public/loader.css):
// a bar that fills as the page gets ready, saying what it is doing, until
// the first frame is drawn. On a first visit, compiling the shaders takes
// seconds; later the browser has them cached and it is all but instant.

import { initGpu, type Gpu } from './gpu';
import { LANDSCAPES, preparePipelines, preparePlainly, shadersMark, type Flock, type Watcher } from './flock';
import { winterIn } from './season';
import { bakedRock, bakedTrees } from './tree-baking';
import { painted } from './painted';
import { breathe, diagnosing, loaded, note } from './diag';

const HOLD = 200; // ms the full bar is held before fading, after a wait long enough to notice one
const NOTICED = 1000; // ms: a load shorter than this is gone without holding
export const LAND_WAIT = 45000; // ms what is still to come of the land is waited for at most (see Flock.awaitsLand)
const COMPILED = 0.92; // how far the bar is at most once the shaders are compiled, 0 to 1
const LANDED = 0.97; // and once the land is in place
export const SWEEP = 0.7; // seconds the whole bar would take to fill at the end: what is left of it then fills at that pace

// Seconds from the start until each pipeline is compiled when the browser doesn't have it
// cached, the predator alone and then all others at once (see preparePipelines):
// these, until this browser has shown how long they take here. The others take
// OTHERS. Of the skies only that of the landscape shown is compiled.
const TIMES: Record<string, number> = {
  predator: 1.6,
  land: 5.1,
  species: 3.5,
  glare: 4.9,
  'sky hills': 9.2,
  'sky sea': 6,
  'sky mountains': 8.2,
  'sky city': 6,
  'sky none': 6,
  'sky flat': 5.6, // in 2D
};
const OTHERS = 2.5;
// Seconds from then until all of the land is in place, the same way: until this
// browser has shown how long that takes here. Little of it is saved on later visits.
const LANDINGS: Record<string, number> = {
  Hills: 5.5,
  Sea: 2.8,
  Mountains: 5.2,
  City: 2.8,
  None: 0.5,
  Coast: 8.4,
  Canyon: 10.7,
  Marsh: 7.1,
};
const FLAT_LANDING = 0.4; // in 2D
const QUICK = 0.6; // the least expected of them all, and of one where they are compiled in turn
const OVERDUE = 0.2; // the share of its way the bar still has to go when all should be ready
const UNLANDED = 0.1; // the same, when the land should be in place
export const LATE = [1, 1.5, 2, 3, 5, 8, 14, 25, 50]; // times as long as expected, between which it goes ever slower
const ALONE = 0.9; // of that time, when only one or two are compiled, the rest being cached
const CACHED = 1; // seconds: one ready sooner may have been cached, which says nothing of how long it takes
const CHANGED = 0.15; // the share by which the time expected must change for the bar to change its pace
const CREEP = 1.5; // seconds: after the compiling, if that failed, each one takes the bar most of what is left to `compiled`
const TIMES_KEY = 'flocksim-compile-times';
const LANDINGS_KEY = 'flocksim-land-times';

// Kept once this browser has failed to compile the shaders: its user agent
// and which shaders they were, so that they are tried in full again after an
// update of either. With the browser alone, a mistake in a shader left those who
// had met it without any land after it was mended. Not on the development
// server: there a shader half edited would leave the browser without any land
// long after it is mended.
const PLAIN_KEY = 'flocksim-plain';

// Kept once it is found whether this computer is slow to compile (see SLOW in
// flock.ts): the same, and then that. So every visit has the same hills.
const SLOW_KEY = 'flocksim-slow';

const element = (name: string) => document.querySelector<HTMLElement>(name);

// What the screen says, each for its share of the bar, unless the page has its
// own (data-says, parted by |). The pages themselves start with the first.
const STATUSES = ['Gathering the flock…', 'Catching the updraft…', 'Taking flight!'];

let at = 0.03; // how far the bar is, 0 to 1
let compiled = COMPILED; // how far it is to be once the shaders are compiled: the rest is for the land (see part)
let landing = ''; // the landscape shown first, by name; none in 2D
let landingFrom = 0; // when its shaders were compiled: ms, as performance.now; 0 if that says nothing

// Where the bar is on its way: how far (0 to 1) at which time (ms, as performance.now).
type Way = { when: number; far: number }[];
let way: Way = [];
let moving: Animation | undefined;

// Reads how far the bar is now: by the clock, not from the page's style. While
// the page's thread is held up, the browser moves the bar on by itself, and the
// style is still that of the last frame the page drew: to go on from there threw
// the bar back by as much as a quarter of its length.
function where(): void {
  const now = performance.now();
  if (!moving) {
    // Still on the animation of loader.css, from 3% to 15% at an even pace in six seconds.
    const start = element('#loader .loader-fill')?.getAnimations()[0]?.startTime;
    if (typeof start === 'number') at = Math.max(at, 0.03 + 0.12 * Math.min(Math.max(now - start, 0) / 6000, 1));
    return;
  }
  const k = way.findIndex(({ when }) => when > now);
  const [a, b] = k < 0 ? [way[way.length - 1], way[way.length - 1]] : [way[Math.max(k - 1, 0)], way[k]];
  const share = b.when > a.when ? Math.max(now - a.when, 0) / (b.when - a.when) : 1;
  at = Math.max(at, a.far + (b.far - a.far) * share);
}

// Sends the bar on from where it is, to be at each of `stops` so many seconds
// from now. As an animation, it runs on while the page's thread is held up.
function send(stops: { after: number; far: number }[]): void {
  const fill = element('#loader .loader-fill');
  if (!fill) return;
  where();
  const now = performance.now();
  way = [{ when: now, far: at }, ...stops.map(({ after, far }) => ({ when: now + after * 1000, far: Math.max(far, at) }))];
  const lasts = way[way.length - 1].when - now;
  const next = fill.animate(
    way.map(({ when, far }) => ({ transform: `scaleX(${far.toFixed(4)})`, offset: (when - now) / lasts })),
    { duration: lasts, fill: 'both' },
  );
  next.startTime = now; // by the clock, however late the browser gets to it
  moving?.cancel();
  moving = next;
  fill.classList.add('driven');
}

// Sends the bar on toward `compiled`, ever slower, for as long as it takes.
function creep(): void {
  where();
  const rest = Math.max(compiled - at, 0);
  const steps = Array.from({ length: 24 }, (_, k) => (k + 1) / 4);
  send(steps.map((s) => ({ after: s * CREEP, far: compiled - rest * Math.exp(-s) })));
}

// Seconds the land is expected to take, once the shaders are compiled.
const landingTime = () => kept(LANDINGS_KEY)[landing] ?? LANDINGS[landing] ?? FLAT_LANDING;

// Parts the bar between the compiling, of so many seconds, and the land after
// it, so that it goes at one pace through both.
function part(compiling: number): void {
  compiled = Math.min(at + ((LANDED - at) * compiling) / (compiling + landingTime()), COMPILED);
}

// Sends the bar on while the land is put in place: at an even pace until it
// should be, and then ever slower.
function land(): void {
  where();
  const rest = Math.max(LANDED - at, 0);
  const end = Math.max(landingTime(), rest * SWEEP);
  send(LATE.map((late) => ({ after: end * late, far: LANDED - (rest * UNLANDED) / late })));
  show();
  // (No frame is drawn while the page is hidden: the time it takes then says nothing.)
  landingFrom = document.hidden ? 0 : performance.now();
  document.addEventListener('visibilitychange', () => (landingFrom = 0), { once: true });
}

// Keeps how long the land took.
function landed(): void {
  if (!landingFrom || !landing) return;
  const took = Math.max((performance.now() - landingFrom) / 1000, 0.1);
  try {
    localStorage.setItem(LANDINGS_KEY, JSON.stringify({ ...kept(LANDINGS_KEY), [landing]: Number(took.toFixed(1)) }));
  } catch {
    // Storage blocked: the usual times, then.
  }
}

function show(): void {
  element('#loader')?.setAttribute('aria-valuenow', String(Math.round(at * 100)));
  const line = element('#loader .loader-status');
  const says = line?.dataset.says?.split('|') ?? STATUSES;
  const status = says[Math.min(Math.floor(at * says.length), says.length - 1)];
  if (line && line.textContent !== status) line.textContent = status;
}

const keptTimes = () => ({ ...TIMES, ...kept(TIMES_KEY) });

// The times kept in this browser under `key`, in seconds.
export function kept(key: string): Record<string, number> {
  try {
    const times: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    return Object.fromEntries(Object.entries(times ?? {}).filter(([, t]) => typeof t === 'number' && t > 0 && t < 120));
  } catch {
    return {}; // storage blocked, or nonsense in it
  }
}

// Moves the bar while the shaders compile, and is told as each is ready. How
// many are ready says little of how far it has got, as a few take nearly all
// the time; nor does the time it took before, as any of them may be cached
// now. So the bar goes at the pace that would fill it when the slowest of
// those still compiling is expected, a pace set anew only when that turns out
// to be well off.
//
// Firefox draws no frame of the page while it compiles, for a minute or more
// where it is slow, so nothing a script does then is seen. An animation it has
// already been given does run on, so the bar's whole way is one, given before
// the compiling starts (see asked).
class CompileBar implements Watcher {
  private readonly times = keptTimes();
  private readonly known = Object.keys(kept(TIMES_KEY)).length > 0; // measured in this browser
  private readonly pending = new Set<string>();
  private total = 0;
  private slowness = 1; // how long they take this time, to the time expected: that of the last one ready
  private timed = false; // whether any has taken long enough not to have been cached
  private due = 0; // when all should be ready, by the pace the bar goes at: ms, as performance.now
  private alone = false;
  private began = 0;
  private frame = 0;

  // `inTurn`: compiled one after another, not all at once.
  constructor(private readonly inTurn = false) {}

  // Resolves once the browser has taken over the bar's animation.
  async asked(names: string[]): Promise<void> {
    for (const name of names) this.pending.add(name);
    this.total = names.length;
    this.began = performance.now();
    this.part();
    this.go();
    const tick = () => {
      where();
      show();
      this.frame = requestAnimationFrame(tick);
    };
    tick();
    await painted();
    this.began = performance.now();
  }

  async starting(name: string): Promise<void> {
    note(`compiling ${name}`);
    await breathe();
  }

  ready(name: string): void {
    note(`compiled ${name}`);
    this.pending.delete(name);
    this.learn(name, (performance.now() - this.began) / 1000);
    this.go();
  }

  private learn(name: string, took: number): void {
    if (this.inTurn || took < CACHED) return;
    this.timed = true;
    // (The usual times are those of another browser, which may compile them in
    // another order: they say nothing of how slow this one is.)
    if (this.known) this.slowness = Math.min(Math.max(took / this.expected(name), 0.3), 4);
    this.times[name] = Number((took / (this.alone ? ALONE : 1)).toFixed(1));
    try {
      localStorage.setItem(TIMES_KEY, JSON.stringify(this.times));
    } catch {
      // Storage blocked: the usual times, then.
    }
  }

  slow(): boolean | undefined {
    if (import.meta.env.DEV) return undefined;
    try {
      const kept = localStorage.getItem(SLOW_KEY);
      return kept === `${failing()} slow` ? true : kept === `${failing()} quick` ? false : undefined;
    } catch {
      return undefined;
    }
  }

  judged(took: number, slow: boolean): void {
    note(`${slow ? 'slow' : 'quick'} to compile: the predator took ${took.toFixed(1)} s`);
    // Alone, it tells how slow this browser is, even if none was measured here before.
    if (!this.known && !this.inTurn) {
      this.slowness = Math.min(Math.max(took / TIMES.predator, 0.5), 8);
      this.part();
      this.go();
    }
    if (import.meta.env.DEV) return;
    try {
      localStorage.setItem(SLOW_KEY, `${failing()} ${slow ? 'slow' : 'quick'}`);
    } catch {
      // Storage blocked: found anew each time, then.
    }
  }

  // The bar goes on while the land is put in place or, had the compiling
  // `failed`, slowly, until it starts again.
  stop(failed = false): void {
    cancelAnimationFrame(this.frame);
    if (failed) creep();
    else land();
    show();
  }

  private part(): void {
    where();
    const all = Math.max(QUICK, ...[...this.pending].map((name) => this.expected(name) * this.slowness));
    part(Math.max((this.inTurn ? this.total * QUICK : all) - (performance.now() - this.began) / 1000, 0.1));
  }

  private expected(name: string): number {
    return (this.times[name] ?? OTHERS) * (this.alone ? ALONE : 1);
  }

  // Seconds until all are ready, as far as can be told.
  private left(elapsed: number): number {
    if (this.inTurn) {
      const done = this.total - this.pending.size;
      return Math.max(this.pending.size, 1) * (done ? elapsed / done : QUICK);
    }
    if (!this.timed && this.pending.size <= 2) this.alone = true;
    const end = Math.max(QUICK, ...[...this.pending].map((name) => this.expected(name) * this.slowness));
    return Math.max(end - elapsed, 0.15 * elapsed, 0.1);
  }

  // Sends the bar on from where it is: at an even pace until all should be
  // ready, and then ever slower, but never standing still.
  private go(): void {
    where();
    const now = performance.now();
    const rest = Math.max(compiled - at, 0);
    const end = Math.max(this.left((now - this.began) / 1000), rest * SWEEP);
    const due = now + end * 1000;
    if (this.due && Math.abs(due - this.due) < CHANGED * (this.due - this.began)) return;
    this.due = due;
    send(LATE.map((late) => ({ after: end * late, far: compiled - (rest * OVERDUE) / late })));
  }
}

// What is kept under PLAIN_KEY: this browser, with these shaders.
const failing = () => `${navigator.userAgent} ${shadersMark()}`;

function plain(): boolean {
  if (import.meta.env.DEV) return false;
  try {
    return localStorage.getItem(PLAIN_KEY) === failing();
  } catch {
    return false;
  }
}

// Whether it could be kept.
function keepPlain(): boolean {
  if (import.meta.env.DEV) return false;
  try {
    localStorage.setItem(PLAIN_KEY, failing());
  } catch {
    // Storage blocked.
  }
  return plain();
}

// Sets up WebGPU again after a failure, which can take the browser a while to get over.
async function again(canvas: HTMLCanvasElement): Promise<Gpu> {
  for (let left = 3; ; left--) {
    await new Promise((done) => window.setTimeout(done, 700));
    try {
      return await initGpu(canvas);
    } catch (e) {
      if (left === 1) throw e;
    }
  }
}

// Starts baking the trees as setting `season` has them, before there is a flock to ask for them.
export function bakeAhead(season: number): void {
  // The flock that wants them will hear of a failure.
  note('baking trees and rock');
  bakedTrees(winterIn(season) > 0.5).then(() => note('trees baked'), (e) => note(`trees failed: ${e?.message ?? e}`));
  bakedRock().then(() => note('rock baked'), (e) => note(`rock failed: ${e?.message ?? e}`));
}

function watchGpu({ device, chip, compat, format, canvas }: Gpu): void {
  note(`graphics chip: ${chip}${compat ? ' (compatibility level)' : ''}, ${format}, canvas ${canvas.width}x${canvas.height}, largest texture ${device.limits.maxTextureDimension2D}`);
  void device.lost.then((info) => note(`the GPU device was lost: ${info.reason} ${info.message}`));
  device.addEventListener('uncapturederror', (e) => note(`GPU error: ${e.error.message}`));
}

// Sets up WebGPU and compiles the flock's shaders, showing how far it has got.
// `landscape`: the one shown first, whose sky is compiled now; -1 in 2D.
// `light`: with the lightest shaders, asked for when diagnosing.
export async function prepareGpu(canvas: HTMLCanvasElement, landscape = -1, light = false): Promise<Gpu> {
  note('setting up WebGPU');
  landing = LANDSCAPES[landscape] ?? '';
  await breathe();
  let gpu = await initGpu(canvas);
  watchGpu(gpu);
  await breathe();
  // Compiling the shaders: the long part, on a first visit.
  let bar = new CompileBar(diagnosing || plain());
  if (diagnosing) {
    await preparePlainly(gpu, landscape, bar, light);
  } else if (plain()) {
    note('the lightest shaders, as this browser failed at the full ones before');
    await preparePlainly(gpu, landscape, bar);
  } else {
    try {
      await preparePipelines(gpu, landscape, bar);
    } catch (e) {
      // What failed may have left the driver in a bad way: from the start, then,
      // on a new device, asking as little of it as can be, now and on later visits.
      bar.stop(true);
      const plainly = keepPlain();
      console.warn('Starting again with the lightest shaders:', e);
      note(`starting again with the lightest shaders: ${e instanceof Error ? e.message : String(e)}`);
      gpu.device.destroy();
      const { chip } = gpu;
      try {
        gpu = await again(canvas);
      } catch (e2) {
        // No new device to be had on this page: a new page may get one, and starts plainly.
        if (plainly) {
          location.reload();
          return new Promise(() => {});
        }
        const say = (x: unknown) => (x instanceof Error ? x.message : String(x));
        throw new Error(`${say(e)} Graphics chip: ${chip}. Starting again failed: ${say(e2)}`);
      }
      bar = new CompileBar(true);
      await preparePlainly(gpu, landscape, bar);
    }
  }
  bar.stop();
  note('all shaders compiled');
  await painted(); // making the land holds up the page: the browser has the bar's animation first
  await breathe();
  return gpu;
}

// Call once the page has asked for its first frame: when the GPU has drawn
// it, the loading screen fades away. Given the flock on show, it stays until
// all of the land is in place, so that it comes at once.
export function whenDrawn(gpu: Gpu, shown?: () => Flock | null | undefined): void {
  note('first frame asked for, waiting for the GPU');
  requestAnimationFrame(() => {
    void gpu.device.queue.onSubmittedWorkDone().then(() => {
      note('first frame drawn');
      if (shown?.()?.awaitsLand) note('putting the rest of the land in place, the last step: the game opens after it');
      const loader = element('#loader');
      if (!loader) return;
      const fade = () => {
        loaded();
        loader.classList.add('done');
        loader.addEventListener('transitionend', () => loader.remove(), { once: true });
      };
      let drawn = performance.now();
      let waiting = true;
      const fill = () => {
        const now = performance.now();
        if (waiting) {
          const flock = shown?.();
          if (flock?.awaitsSky) drawn = now; // (compiling takes as long as it takes)
          waiting = !!flock?.awaitsLand && now - drawn < LAND_WAIT;
          if (flock) flock.unseen = waiting;
          if (!waiting) {
            if (!flock?.awaitsLand) landed(); // (else it was waited for long enough)
            // What is left of the bar fills at an even pace. After a wait long
            // enough to have been watched, it is seen to fill, and held full a
            // moment; else it fills as the screen fades.
            where();
            const takes = Math.max(1 - at, 0.01) * SWEEP;
            send([{ after: takes, far: 1 }]);
            if (now > NOTICED) window.setTimeout(fade, takes * 1000 + HOLD);
            else fade();
          }
        }
        where();
        show();
        if (at < 1) requestAnimationFrame(fill);
      };
      fill();
    });
  });
}
