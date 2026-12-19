import './style.css';
import { initGpu } from './gpu';
import { Flock } from './flock';

const BIRDS = 10_000;

function showMessage(text: string): void {
  const el = document.getElementById('message')!;
  el.textContent = text;
  el.hidden = false;
}

async function start(): Promise<void> {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const gpu = await initGpu(canvas);
  gpu.device.lost.then((info) => showMessage(`The GPU device was lost: ${info.message}`));

  const flock = new Flock(gpu, BIRDS);
  let last = performance.now();
  const tick = (now: number) => {
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    flock.frame(dt);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

start().catch((err: unknown) => showMessage(err instanceof Error ? err.message : String(err)));
