// Diagnostics for a load that freezes the browser, where no console can be
// opened and nothing is left to read but what was kept. Each step of loading
// is written to storage as it starts, so the last line of a load that never
// finished says where it stopped.
//
// Opened with ?diag, the page shows the trail of the last load, and that of the
// last one that failed if it is another, and loads only when asked: one shader
// at a time, each named before it is compiled, the trail on screen until the
// game is ready. Opened so again, it shows that trail.

const TRAIL_KEY = 'flocksim-trail'; // of the last load
const FAILED_KEY = 'flocksim-trail-failed'; // of the last one that did not finish
const BREATH = 500; // ms given to draw a line and store it, before what may freeze all
const BEAT = 5000; // ms between the signs of life

export const diagnosing = new URLSearchParams(location.search).has('diag');

interface Trail {
  done: boolean;
  lines: string[];
}

let trail: Trail | undefined; // of this load, once it has begun
let began = 0;
let beat = 0;
let output: HTMLTextAreaElement | undefined;
let panel: HTMLElement | undefined; // over the page, with the trail

function read(key: string): Trail | undefined {
  try {
    const kept = JSON.parse(localStorage.getItem(key) ?? 'null') as Trail | null;
    return Array.isArray(kept?.lines) ? kept : undefined;
  } catch {
    return undefined; // storage blocked, or nonsense in it
  }
}

function keep(key: string, value: Trail): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage blocked: the trail is only on screen, then.
  }
}

// Adds a line to the trail. Nothing where no page has begun one.
export function note(text: string): void {
  if (!trail) return;
  trail.lines.push(`${((performance.now() - began) / 1000).toFixed(1).padStart(7)} s  ${text}`);
  keep(TRAIL_KEY, trail);
  if (output) {
    output.value = trail.lines.join('\n');
    output.scrollTop = output.scrollHeight;
  }
}

// Waits, when diagnosing, until what was noted can be seen.
export function breathe(): Promise<void> {
  if (!diagnosing) return Promise.resolve();
  return new Promise((done) => window.setTimeout(done, BREATH));
}

// The load is over: the first frame is on screen, and the panel makes way for it.
export function loaded(): void {
  if (!trail || trail.done) return;
  trail.done = true;
  note('loaded');
  window.clearInterval(beat);
  panel?.remove();
  if (diagnosing) window.setTimeout(() => note('still running 10 s after loading'), 10000);
}

function describe(): void {
  const memory = (navigator as { deviceMemory?: number }).deviceMemory;
  note(`${new Date().toISOString()} ${location.pathname}${location.search}`);
  note(navigator.userAgent);
  note(`cores ${navigator.hardwareConcurrency}, memory ${memory ?? '?'} GB or more, screen ${screen.width}x${screen.height} at ${devicePixelRatio}`);
}

// Starts this load's trail, keeping aside that of a load before it that did not finish.
function begin(): void {
  const last = read(TRAIL_KEY);
  if (last && !last.done) keep(FAILED_KEY, last);
  trail = { done: false, lines: [] };
  began = performance.now();
  describe();
  window.addEventListener('error', (e) => note(`error: ${e.message} (${e.filename}:${e.lineno})`));
  window.addEventListener('unhandledrejection', (e) => note(`unhandled: ${String(e.reason)}`));
  window.addEventListener('pagehide', () => note('page closed or left'));
  if (diagnosing) {
    // Shows that the page's thread is not stuck, and how much it holds (the
    // graphics memory is not among that: the browser does not tell it).
    beat = window.setInterval(() => {
      const heap = (performance as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
      note(`alive${heap ? `, page heap ${Math.round(heap / 1e6)} MB` : ''}`);
    }, BEAT);
  }
}

function button(text: string, click: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.textContent = text;
  b.style.cssText = 'font:inherit;padding:8px 14px;cursor:pointer';
  b.onclick = click;
  return b;
}

// A kept trail under a heading that says which it is, when, and how it ended.
function headed(name: string, { done, lines }: Trail): string {
  const when = lines[0]?.match(/\d{4}-\d\d-\d\dT[\d:]{5}/)?.[0].replace('T', ' ');
  return [`=== ${name}${when ? `, ${when} UTC` : ''}: ${done ? 'finished' : 'did NOT finish'} ===`, ...lines].join('\n');
}

// Begins the trail. When diagnosing, first shows the panel and waits to be
// told how to load: with the shaders as they are, or with the lightest.
export function startDiagnostics(): Promise<{ light: boolean }> {
  if (!diagnosing) {
    begin();
    return Promise.resolve({ light: false });
  }
  const last = read(TRAIL_KEY);
  // An unfinished last load is the last failure too: an older one is not shown.
  const failed = last && !last.done ? undefined : read(FAILED_KEY);
  const before = [last && headed('Last load', last), failed && headed('Last load that failed', failed)].filter(Boolean).join('\n\n');
  const over = (panel = document.createElement('div'));
  over.style.cssText =
    'position:fixed;inset:0;z-index:200;display:flex;flex-direction:column;gap:8px;padding:12px;box-sizing:border-box;background:#0b1020;color:#e6e9f0;font:14px/1.4 system-ui,sans-serif';
  const says = document.createElement('div');
  says.textContent = before
    ? `Below: the last load${failed ? ', and after it the last one that failed' : ''}. Copy the log and send it, then try a load. If the browser freezes, photograph the screen, wait 30 seconds before closing it, and open this address again.`
    : 'No load is recorded yet. Start one. If the browser freezes, photograph the screen, wait 30 seconds before closing it, and open this address again.';
  const text = (output = document.createElement('textarea'));
  text.readOnly = true;
  text.style.cssText = 'flex:1;width:100%;box-sizing:border-box;background:#000;color:#cde;font:12px/1.4 ui-monospace,monospace;white-space:pre';
  text.value = before;
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px';
  over.append(says, row, text);
  document.body.append(over);
  const copy = button('Copy log', () => {
    text.select();
    void navigator.clipboard.writeText(text.value).then(() => (copy.textContent = 'Copied'));
  });
  return new Promise((done) => {
    const go = (light: boolean) => {
      full.remove();
      lightest.remove();
      says.textContent = 'Loading, one step at a time. The last line is what is being done now. The game opens by itself when it is ready, which takes longer than an ordinary load; for the log, open this address again.';
      copy.textContent = 'Copy log';
      row.append(button('Show the game', () => over.remove()));
      begin();
      note(light ? 'loading with the lightest shaders' : 'loading with the full shaders');
      done({ light });
    };
    const full = button('Load', () => go(false));
    const lightest = button('Load with lightest shaders', () => go(true));
    row.append(full, lightest, copy);
  });
}
