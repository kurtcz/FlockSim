// The loading screen (#loader in each page, styled by public/loader.css):
// a bar that fills as the page gets ready, saying what it is doing, until
// the first frame is drawn. On a first visit, compiling the shaders takes
// seconds; later the browser has them cached and it is all but instant.

import { initGpu, type Gpu } from './gpu';
import { preparePipelines } from './flock';

const SLOW = 2500; // ms of compiling after which the screen says a first visit is slow
const HOLD = 400; // ms the full bar is held before fading, after a wait long enough to notice one
const NOTICED = 1000; // ms: a load shorter than this is gone without holding
const CREEP = 2.5; // seconds: while waiting, the bar creeps on towards the next step this slowly

let at = 0.03; // how far the bar is, 0 to 1
let toward = 0.03; // and how far it may creep before the next step
let since = performance.now();
let creeping = 0;

const element = (name: string) => document.querySelector<HTMLElement>(name);

function show(): void {
  const fill = element('.loader-fill');
  if (!fill) return;
  const t = (performance.now() - since) / 1000;
  const shown = at + (toward - at) * (1 - Math.exp(-t / CREEP));
  fill.style.setProperty('--loaded', shown.toFixed(3));
  element('#loader')?.setAttribute('aria-valuenow', String(Math.round(shown * 100)));
}

function say(status: string): void {
  const line = element('.loader-status');
  if (line) line.textContent = status;
}

function step(now: number, next: number, status?: string): void {
  show(); // from where it has crept to
  const crept = Number(element('.loader-fill')?.style.getPropertyValue('--loaded')) || at;
  at = Math.max(at, crept, now);
  toward = Math.max(at, next);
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

// Sets up WebGPU and compiles the flock's shaders, showing how far it has got.
export async function prepareGpu(canvas: HTMLCanvasElement): Promise<Gpu> {
  step(0.05, 0.15, 'Gathering the flock…');
  const gpu = await initGpu(canvas);
  // Compiling the shaders: the long part, on a first visit. The first of
  // them takes much of it, so the bar creeps on two steps ahead meanwhile.
  step(0.15, 0.3, 'Catching the updraft…');
  const slow = window.setTimeout(() => say('Catching the updraft… a first visit takes a moment'), SLOW);
  await preparePipelines(gpu, (done, total) => step(0.15 + (0.75 * done) / total, 0.15 + (0.75 * Math.min(done + 2, total)) / total));
  clearTimeout(slow);
  step(0.9, 0.98, 'Taking flight!');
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
