import './style.css';
import { initGpu } from './gpu';
import { Flock, defaultSettings } from './flock';
import { createPanel, loadSettings, saveSettings } from './panel';
import { clockHour, skyAt } from './sky';
import { createAbout } from './about';

const STORAGE_KEY = 'flocksim.settings';

function showMessage(text: string): void {
  const el = document.getElementById('message')!;
  el.textContent = text;
  el.hidden = false;
}

async function start(): Promise<void> {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const gpu = await initGpu(canvas);
  gpu.device.lost.then((info) => showMessage(`The GPU device was lost: ${info.message}`));

  const settings = loadSettings(defaultSettings, STORAGE_KEY);
  let flock = new Flock(gpu, settings);
  let paused = false;

  const restart = () => {
    flock.destroy();
    flock = new Flock(gpu, settings);
    if (import.meta.env.DEV) Object.assign(window, { flock });
  };

  const about = createAbout();
  const panel = createPanel(settings, {
    onChange(key) {
      if (key === 'count') restart();
      saveSettings(settings, STORAGE_KEY);
    },
    onRestart: restart,
    onReset() {
      Object.assign(settings, defaultSettings);
      panel.refresh();
      saveSettings(settings, STORAGE_KEY);
      restart();
    },
    onPause(value) {
      paused = value;
    },
    onAbout: () => about.open(),
  });

  // In development, `flock.settings` can also be tuned from the console.
  if (import.meta.env.DEV) Object.assign(window, { flock });

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || about.isOpen) return;
    if (e.key === ' ') {
      e.preventDefault();
      panel.togglePause();
    } else if (e.key === 'h' || e.key === 'H') {
      panel.toggleOpen();
    } else if (e.key === 'r' || e.key === 'R') {
      restart();
    } else if (e.key === 'a' || e.key === 'A') {
      about.open();
    }
  });

  let last = performance.now();
  let frames = 0;
  let since = last;
  const tick = (now: number) => {
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    const hour = settings.followClock ? clockHour() : settings.hour;
    flock.frame(paused ? 0 : dt, skyAt(hour));

    frames++;
    if (now - since >= 500) {
      const fps = Math.round((frames * 1000) / (now - since));
      if (settings.followClock) panel.showHour(hour);
      panel.setStats(`${flock.count.toLocaleString('en-US')} birds · ${fps} fps`);
      frames = 0;
      since = now;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

start().catch((err: unknown) => showMessage(err instanceof Error ? err.message : String(err)));
