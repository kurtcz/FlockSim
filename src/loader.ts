// The loading screen (#loader in each page, styled by public/loader.css):
// a bar that fills as the page gets ready, saying what it is doing, until
// the first frame is drawn. On a first visit, compiling the shaders takes
// seconds; later the browser has them cached and it is all but instant.

import { initGpu, type Gpu } from './gpu';
import { preparePipelines, preparePlainly, shadersMark, type Flock, type Watcher } from './flock';
import { winterIn } from './season';
import { bakedRock, bakedTrees } from './tree-baking';
import { breathe, diagnosing, loaded, note } from './diag';

const HOLD = 200; // ms the full bar is held before fading, after a wait long enough to notice one
const NOTICED = 1000; // ms: a load shorter than this is gone without holding
const TREES_WAIT = 6000; // ms the trees, or the sea's waves, are waited for at most, once the land is drawn
const COMPILED = 0.92; // how far the bar is once the shaders are compiled, 0 to 1
const SWEEP = 0.7; // seconds the whole bar would take to fill at the end: what is left of it then fills at that pace

// Seconds each pipeline takes to compile when the browser doesn't have it
// cached, all of them being compiled at once: these, until this browser has
// shown how long they take here. The others are QUICK.
const TIMES: Record<string, number> = { predator: 4.8, draw: 5, species: 5.2, glare: 6.2, sky: 9.2 };
const QUICK = 0.6;
const OVERDUE = 0.4; // the share of its way the bar still has to go when all should be ready
const LATE = [1, 1.5, 2, 3, 5, 8, 14, 25, 50]; // times as long as expected, between which it goes ever slower
const ALONE = 0.55; // of that time, when only one or two are compiled, the rest being cached
const CACHED = 1; // seconds: one ready sooner may have been cached, which says nothing of how long it takes
const TIMES_KEY = 'flocksim-compile-times';

// Kept once this browser has failed to compile the shaders: its user agent
// and which shaders they were, so that they are tried in full again after an
// update of either. With the browser alone, a mistake in a shader left those who
// had met it without any land after it was mended. Not on the development
// server: there a shader half edited would leave the browser without any land
// long after it is mended.
const PLAIN_KEY = 'flocksim-plain';

const element = (name: string) => document.querySelector<HTMLElement>(name);

// What the screen says, each for its share of the bar, unless the page has its
// own (data-says, parted by |). The pages themselves start with the first.
const STATUSES = ['Gathering the flock…', 'Catching the updraft…', 'Taking flight!'];

let at = 0.03; // how far the bar is, 0 to 1

function show(): void {
  element('.loader-fill')?.style.setProperty('--loaded', at.toFixed(4));
  element('#loader')?.setAttribute('aria-valuenow', String(Math.round(at * 100)));
  const line = element('.loader-status');
  const says = line?.dataset.says?.split('|') ?? STATUSES;
  const status = says[Math.min(Math.floor(at * says.length), says.length - 1)];
  if (line && line.textContent !== status) line.textContent = status;
}

function keptTimes(): Record<string, number> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(TIMES_KEY) ?? '{}');
    const times = Object.entries(kept ?? {}).filter(([, t]) => typeof t === 'number' && t > 0 && t < 120);
    return { ...TIMES, ...Object.fromEntries(times) };
  } catch {
    return TIMES; // storage blocked, or nonsense in it
  }
}

// Moves the bar while the shaders compile, and is told as each is ready. How
// many are ready says little of how far it has got, as a few take nearly all
// the time; nor does the time it took before, as any of them may be cached
// now. So the bar goes at the pace that would fill it when the slowest of
// those still compiling is expected, a pace set anew as they get ready.
//
// Firefox draws no frame of the page while it compiles, for a minute or more
// where it is slow, so nothing a script does then is seen. An animation it has
// already been given does run on, so the bar's whole way is one, given before
// the compiling starts (see asked).
class CompileBar implements Watcher {
  private readonly times = keptTimes();
  private readonly pending = new Set<string>();
  private total = 0;
  private slowness = 0; // how long they take this time, to the time expected: the least of those ready, 0 before any is
  private alone = false;
  private began = 0;
  private frame = 0;
  private way?: Animation; // of the bar, all the way to COMPILED

  // `inTurn`: compiled one after another, not all at once.
  constructor(private readonly inTurn = false) {}

  // Resolves once the browser has taken over the bar's animation.
  async asked(names: string[]): Promise<void> {
    for (const name of names) this.pending.add(name);
    this.total = names.length;
    this.began = performance.now();
    this.go();
    const tick = () => {
      this.where();
      show();
      this.frame = requestAnimationFrame(tick);
    };
    tick();
    await drawn();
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
    const slowness = Math.min(Math.max(took / this.expected(name), 0.3), 4);
    this.slowness = this.slowness ? Math.min(this.slowness, slowness) : slowness;
    this.times[name] = Number((took / (this.alone ? ALONE : 1)).toFixed(1));
    try {
      localStorage.setItem(TIMES_KEY, JSON.stringify(this.times));
    } catch {
      // Storage blocked: the usual times, then.
    }
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
    this.where();
    show();
    this.way?.cancel();
  }

  private expected(name: string): number {
    return (this.times[name] ?? QUICK) * (this.alone ? ALONE : 1);
  }

  // Seconds until all are ready, as far as can be told.
  private left(elapsed: number): number {
    if (this.inTurn) {
      const done = this.total - this.pending.size;
      return Math.max(this.pending.size, 1) * (done ? elapsed / done : QUICK);
    }
    if (!this.slowness && this.pending.size <= 2) this.alone = true;
    const end = Math.max(QUICK, ...[...this.pending].map((name) => this.expected(name) * (this.slowness || 1)));
    return Math.max(end - elapsed, 0.15 * elapsed, 0.1);
  }

  // Reads how far the bar is now.
  private where(): void {
    const fill = element('.loader-fill');
    if (fill) at = Math.max(at, new DOMMatrix(getComputedStyle(fill).transform).a);
  }

  // Sends the bar on from where it is: at an even pace until all should be
  // ready, and then ever slower, but never standing still.
  private go(): void {
    const fill = element('.loader-fill');
    if (!fill) return;
    this.where();
    const rest = Math.max(COMPILED - at, 0);
    const end = this.left((performance.now() - this.began) / 1000);
    const last = LATE[LATE.length - 1];
    const frames = LATE.map((late) => ({
      transform: `scaleX(${(COMPILED - (rest * OVERDUE) / late).toFixed(4)})`,
      offset: late / last,
    }));
    const way = fill.animate([{ transform: `scaleX(${at.toFixed(4)})`, offset: 0 }, ...frames], {
      duration: end * last * 1000,
      fill: 'forwards',
    });
    this.way?.cancel();
    this.way = way;
    fill.classList.add('driven');
  }
}

// Resolves when the browser has drawn what the page is now; at once in a tab
// out of sight, which draws nothing.
function drawn(): Promise<void> {
  if (document.hidden) return Promise.resolve();
  return new Promise((done) => {
    requestAnimationFrame(() => requestAnimationFrame(() => done()));
    window.setTimeout(done, 1000);
  });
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
// `light`: with the lightest shaders, asked for when diagnosing.
export async function prepareGpu(canvas: HTMLCanvasElement, light = false): Promise<Gpu> {
  note('setting up WebGPU');
  await breathe();
  let gpu = await initGpu(canvas);
  watchGpu(gpu);
  await breathe();
  // Compiling the shaders: the long part, on a first visit.
  let bar = new CompileBar(diagnosing || plain());
  if (diagnosing) {
    await preparePlainly(gpu, bar, light);
  } else if (plain()) {
    note('the lightest shaders, as this browser failed at the full ones before');
    await preparePlainly(gpu, bar);
  } else {
    try {
      await preparePipelines(gpu, bar);
    } catch (e) {
      // What failed may have left the driver in a bad way: from the start, then,
      // on a new device, asking as little of it as can be, now and on later visits.
      bar.stop();
      const kept = keepPlain();
      console.warn('Starting again with the lightest shaders:', e);
      note(`starting again with the lightest shaders: ${e instanceof Error ? e.message : String(e)}`);
      gpu.device.destroy();
      const { chip } = gpu;
      try {
        gpu = await again(canvas);
      } catch (e2) {
        // No new device to be had on this page: a new page may get one, and starts plainly.
        if (kept) {
          location.reload();
          return new Promise(() => {});
        }
        const say = (x: unknown) => (x instanceof Error ? x.message : String(x));
        throw new Error(`${say(e)} Graphics chip: ${chip}. Starting again failed: ${say(e2)}`);
      }
      bar = new CompileBar(true);
      await preparePlainly(gpu, bar);
    }
  }
  bar.stop();
  note('all shaders compiled');
  await breathe();
  return gpu;
}

// Call once the page has asked for its first frame: when the GPU has drawn
// it, the loading screen fades away. Given the flock on show, it stays until
// the trees are in place too, if the land has any, so that they come with it.
export function whenDrawn(gpu: Gpu, shown?: () => Flock | null | undefined): void {
  note('first frame asked for, waiting for the GPU');
  requestAnimationFrame(() => {
    void gpu.device.queue.onSubmittedWorkDone().then(() => {
      note('first frame drawn');
      const loader = element('#loader');
      if (!loader) return;
      const fade = () => {
        loaded();
        loader.classList.add('done');
        loader.addEventListener('transitionend', () => loader.remove(), { once: true });
      };
      const drawn = performance.now();
      let waiting = true;
      let watched = false;
      let last = drawn;
      const fill = (now: number) => {
        const since = Math.max(now - last, 0) / 1000;
        last = Math.max(now, last);
        if (waiting) {
          const flock = shown?.();
          waiting = !!(flock?.awaitsTrees || flock?.awaitsWaves) && now - drawn < TREES_WAIT;
          if (flock) flock.unseen = waiting;
          if (!waiting) {
            // After a wait long enough to have been watched, the bar is seen to
            // fill, and held full a moment; else it fills as the screen fades.
            watched = now > NOTICED;
            if (!watched) fade();
          }
        }
        // Waiting, the bar creeps toward COMPILED; then what is left of it fills at an even pace.
        if (waiting) at += Math.max(COMPILED - at, 0) * (1 - Math.exp(-since / SWEEP));
        else at = Math.min(at + since / SWEEP, 1);
        show();
        if (at < 1) requestAnimationFrame(fill);
        else if (watched) window.setTimeout(fade, HOLD);
      };
      fill(drawn);
    });
  });
}
