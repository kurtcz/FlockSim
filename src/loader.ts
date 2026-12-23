// The loading screen (#loader in each page, styled by public/loader.css):
// a bar that fills as the page gets ready, saying what it is doing, until
// the first frame is drawn. On a first visit, compiling the shaders takes
// seconds; later the browser has them cached and it is all but instant.

import { initGpu, type Gpu } from './gpu';
import { preparePipelines, preparePlainly } from './flock';

const SLOW = 2500; // ms of compiling after which the screen says a first visit is slow
const HOLD = 400; // ms the full bar is held before fading, after a wait long enough to notice one
const NOTICED = 1000; // ms: a load shorter than this is gone without holding
const STEP = 2; // seconds a short step is taken to last
const COMPILE = 10; // seconds compiling is taken to last on a first visit, until this browser has shown how long
const COMPILE_KEY = 'flocksim-compile'; // how long it last took here, when it was long enough to notice

// Kept once this browser has failed to compile the shaders: its user agent,
// so that they are tried in full again after an update.
const PLAIN_KEY = 'flocksim-plain';

let at = 0.03; // how far the bar is, 0 to 1
let toward = 0.03; // how far it goes before the next step
let lasts = STEP; // and in about how many seconds
let since = performance.now();
let creeping = 0;

const element = (name: string) => document.querySelector<HTMLElement>(name);

// How far through a step the bar is, `x` its time over the time expected: at
// a steady pace for most of it, then ever slower, so it never stands still
// however late the step ends.
const pace = (x: number) => (x < 0.8 ? x : 1 - 0.2 * Math.exp((0.8 - x) / 0.2));

function show(): void {
  const fill = element('.loader-fill');
  if (!fill) return;
  const t = (performance.now() - since) / 1000;
  const shown = at + (toward - at) * pace(t / lasts);
  fill.style.setProperty('--loaded', shown.toFixed(3));
  element('#loader')?.setAttribute('aria-valuenow', String(Math.round(shown * 100)));
}

function say(status: string): void {
  const line = element('.loader-status');
  if (line) line.textContent = status;
}

function step(now: number, next: number, status?: string, seconds = STEP): void {
  show(); // from where it has crept to
  const crept = Number(element('.loader-fill')?.style.getPropertyValue('--loaded')) || at;
  at = Math.max(at, crept, now);
  toward = Math.max(at, next);
  lasts = seconds;
  since = performance.now();
  if (status !== undefined) say(status);
  show();
  if (!creeping) {
    const creep = () => {
      show();
      const loader = element('#loader');
      creeping = !loader || loader.classList.contains('done') ? 0 : requestAnimationFrame(creep);
    };
    creeping = requestAnimationFrame(creep);
  }
}

function compileTime(): number {
  try {
    const kept = Number(localStorage.getItem(COMPILE_KEY));
    return kept > 0 ? Math.min(kept, 60) : COMPILE;
  } catch {
    return COMPILE; // storage blocked
  }
}

function keepCompileTime(seconds: number): void {
  try {
    localStorage.setItem(COMPILE_KEY, seconds.toFixed(1));
  } catch {
    // Storage blocked: the usual time, then.
  }
}

function plain(): boolean {
  try {
    return localStorage.getItem(PLAIN_KEY) === navigator.userAgent;
  } catch {
    return false;
  }
}

// Whether it could be kept.
function keepPlain(): boolean {
  try {
    localStorage.setItem(PLAIN_KEY, navigator.userAgent);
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

// Sets up WebGPU and compiles the flock's shaders, showing how far it has got.
export async function prepareGpu(canvas: HTMLCanvasElement): Promise<Gpu> {
  step(0.05, 0.15, 'Gathering the flock…');
  let gpu = await initGpu(canvas);
  // Compiling the shaders: the long part, on a first visit. The long ones
  // finish together, at the end, so how many are ready says nothing of how
  // far it has got: the bar goes by the time it took before.
  step(0.15, 0.92, 'Catching the updraft…', compileTime());
  const began = performance.now();
  const slow = window.setTimeout(() => say('Catching the updraft… a first visit takes a moment'), SLOW);
  if (plain()) {
    await preparePlainly(gpu);
  } else {
    try {
      await preparePipelines(gpu);
    } catch (e) {
      // What failed may have left the driver in a bad way: from the start, then,
      // on a new device, asking as little of it as can be, now and on later visits.
      const kept = keepPlain();
      console.warn('Starting again with the lightest shaders:', e);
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
      await preparePlainly(gpu);
    }
  }
  clearTimeout(slow);
  const took = (performance.now() - began) / 1000;
  if (took * 1000 > NOTICED) keepCompileTime(took);
  step(0.92, 0.98, 'Taking flight!');
  return gpu;
}

// Call once the page has asked for its first frame: when the GPU has drawn
// it, the loading screen fades away.
export function whenDrawn(gpu: Gpu): void {
  requestAnimationFrame(() => {
    void gpu.device.queue.onSubmittedWorkDone().then(() => {
      step(1, 1);
      const loader = element('#loader');
      if (!loader) return;
      // Long enough to have been watched, the full bar is held a moment, to be seen to be done.
      window.setTimeout(
        () => {
          loader.classList.add('done');
          loader.addEventListener('transitionend', () => loader.remove(), { once: true });
        },
        performance.now() > NOTICED ? HOLD : 0,
      );
    });
  });
}
