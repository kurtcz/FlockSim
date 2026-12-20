// The numbers the sound is made from, in one place so they can be tuned by ear.
// Dev builds have a panel for the ones that matter most (T): sliders that change
// the sound as it plays, kept in localStorage, and a button that copies them all,
// to paste back here as the new defaults.

export interface Tunable {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  panel?: boolean; // on the panel; the rest are tuned in code
}

const TUNABLES: Tunable[] = [
  { key: 'birdVolume', label: 'Birds', panel: true, min: 0, max: 3, step: 0.01, value: 0.3 },
  { key: 'windVolume', label: 'Wind: loudness of a gust', panel: true, min: 0, max: 2, step: 0.01, value: 0.02 },
  { key: 'gustEvery', label: 'Gusts: about every (s)', panel: true, min: 2, max: 60, step: 1, value: 3 },
  { key: 'gustLength', label: 'Gusts: how long (s)', panel: true, min: 1, max: 20, step: 0.5, value: 10 },
  { key: 'windCalm', label: 'Air between gusts', min: 0, max: 1, step: 0.01, value: 0.12 },
  { key: 'windTone', label: 'Wind: tone (Hz)', min: 100, max: 2000, step: 10, value: 350 },
];

const STORAGE_KEY = 'flocksim.sound-tuning-3'; // a new name drops sliders kept from older panels

export const tuning: Record<string, number> = Object.fromEntries(TUNABLES.map((t) => [t.key, t.value]));

// In dev builds, last session's tuning of the panel's sliders comes back.
if (import.meta.env.DEV) {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, unknown>;
    for (const { key } of TUNABLES.filter((t) => t.panel)) if (typeof saved[key] === 'number') tuning[key] = saved[key] as number;
  } catch {
    // Start from the defaults.
  }
}

// The panel (dev builds only).
export function createTuner(): { toggle(): void } {
  const root = document.createElement('div');
  root.id = 'tuner';
  root.hidden = true;
  Object.assign(root.style, {
    position: 'fixed', left: '10px', top: '10px', zIndex: '20', width: '300px', maxHeight: 'calc(100vh - 20px)',
    overflow: 'auto', padding: '10px', background: 'rgb(12 16 24 / 0.85)', color: '#e6e9f0',
    font: '12px system-ui, sans-serif', borderRadius: '8px', backdropFilter: 'blur(6px)',
  });
  const title = document.createElement('div');
  title.textContent = 'Sound tuning (T)';
  title.style.fontWeight = '600';
  root.append(title);

  const save = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(TUNABLES.filter((t) => t.panel).map((t) => [t.key, tuning[t.key]]))));
    } catch {
      // Holds for this visit only.
    }
  };
  const outputs: (() => void)[] = [];
  for (const t of TUNABLES.filter((t) => t.panel)) {
    const row = document.createElement('label');
    Object.assign(row.style, { display: 'grid', gridTemplateColumns: '1fr 52px', gap: '2px 6px', marginTop: '6px' });
    const name = document.createElement('span');
    name.textContent = t.label;
    const out = document.createElement('output');
    out.style.textAlign = 'right';
    const input = document.createElement('input');
    Object.assign(input, { type: 'range', min: String(t.min), max: String(t.max), step: String(t.step) });
    input.style.gridColumn = '1 / 3';
    const show = () => {
      input.value = String(tuning[t.key]);
      out.textContent = String(+tuning[t.key].toFixed(4));
    };
    outputs.push(show);
    input.addEventListener('input', () => {
      tuning[t.key] = Number(input.value);
      out.textContent = String(+tuning[t.key].toFixed(4));
      save();
    });
    // Keys typed on a slider move it, not the app.
    input.addEventListener('keydown', (e) => e.stopPropagation());
    row.append(name, out, input);
    root.append(row);
    show();
  }

  const buttons = document.createElement('div');
  Object.assign(buttons.style, { display: 'flex', gap: '6px', marginTop: '10px' });
  const copy = document.createElement('button');
  copy.textContent = 'Copy values';
  copy.addEventListener('click', () => {
    const text = JSON.stringify(tuning, null, 1);
    console.log(text);
    void navigator.clipboard.writeText(text).then(
      () => (copy.textContent = 'Copied'),
      () => (copy.textContent = 'In the console'),
    );
    setTimeout(() => (copy.textContent = 'Copy values'), 1500);
  });
  const reset = document.createElement('button');
  reset.textContent = 'Defaults';
  reset.addEventListener('click', () => {
    for (const t of TUNABLES) tuning[t.key] = t.value;
    save();
    outputs.forEach((show) => show());
  });
  buttons.append(copy, reset);
  root.append(buttons);
  document.body.append(root);
  return {
    toggle() {
      root.hidden = !root.hidden;
    },
  };
}
