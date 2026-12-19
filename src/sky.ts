// Colour schemes through the day: a sky gradient (top to horizon) and a bird
// colour, as keyframes by hour that blend smoothly into each other.
// By day the birds are dark silhouettes; at night they are pale, as if moonlit.

export type Rgb = [number, number, number];

export interface SkyColours {
  top: Rgb;
  horizon: Rgb;
  bird: Rgb;
}

const KEYFRAMES: { hour: number; top: string; horizon: string; bird: string }[] = [
  { hour: 0, top: '#050814', horizon: '#0e1630', bird: '#8b9bc4' }, // night
  { hour: 4.5, top: '#070b1c', horizon: '#18203f', bird: '#8b9bc4' },
  { hour: 5.5, top: '#1a2048', horizon: '#5a4670', bird: '#c9cbe6' }, // first light
  { hour: 6.5, top: '#3d5490', horizon: '#f2a97c', bird: '#2a2440' }, // dawn
  { hour: 8.5, top: '#4f8fd6', horizon: '#c6e2f4', bird: '#1d2433' }, // morning
  { hour: 13, top: '#3a7fd5', horizon: '#aad5f5', bird: '#1a2030' }, // noon
  { hour: 17, top: '#4a7fc0', horizon: '#ead3a4', bird: '#231f2a' }, // afternoon
  { hour: 19, top: '#3b3f7a', horizon: '#ff965a', bird: '#1a1020' }, // sunset
  { hour: 20.5, top: '#2a2e62', horizon: '#a0587a', bird: '#0b0812' }, // dusk
  { hour: 22, top: '#070b1c', horizon: '#141d3c', bird: '#8b9bc4' }, // night
  { hour: 24, top: '#050814', horizon: '#0e1630', bird: '#8b9bc4' },
];

// Named times the panel offers; the hour each one shows.
export const PRESETS: { name: string; hour: number }[] = [
  { name: 'Dawn', hour: 6.5 },
  { name: 'Day', hour: 12 },
  { name: 'Sunset', hour: 19 },
  { name: 'Dusk', hour: 20.5 },
  { name: 'Night', hour: 0 },
];

export function clockHour(date = new Date()): number {
  return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
}

export function skyAt(hour: number): SkyColours {
  const h = ((hour % 24) + 24) % 24;
  let i = 0;
  while (KEYFRAMES[i + 1].hour <= h && i < KEYFRAMES.length - 2) i++;
  const a = KEYFRAMES[i];
  const b = KEYFRAMES[i + 1];
  const t = smooth((h - a.hour) / (b.hour - a.hour));
  return {
    top: mix(hex(a.top), hex(b.top), t),
    horizon: mix(hex(a.horizon), hex(b.horizon), t),
    bird: mix(hex(a.bird), hex(b.bird), t),
  };
}

export function formatHour(hour: number): string {
  const total = Math.round((((hour % 24) + 24) % 24) * 60) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function smooth(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

// Colours as numbers (0xRRGGBB), as the settings keep them, and as #rrggbb,
// as a colour input shows them.
export function rgbFromNumber(n: number): Rgb {
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgbToHex(c: Rgb): string {
  return '#' + c.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')).join('');
}

function hex(s: string): Rgb {
  const n = parseInt(s.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
