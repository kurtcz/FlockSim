// Colour schemes through the day: a sky gradient (top to horizon) and a bird
// colour, as keyframes by hour that blend smoothly into each other.
// By day the birds are dark silhouettes; at night they are pale, as if moonlit.

export type Rgb = [number, number, number];

export interface SkyColours {
  top: Rgb;
  horizon: Rgb;
  bird: Rgb;
  light: Light; // the sun, or the moon at night (drawn in 3D only)
  cover: number; // how much of the sky cloud covers: 0 clear to 1 overcast (3D)
  storm: number; // how dark and heavy the clouds are: 0, or 1 for a storm (3D)
  wind: number; // how hard the wind blows: 0 calm to 1 a gale (3D)
  rain: number; // how hard it rains: 0 dry to 1 a downpour (3D)
}

// The light in the sky: which way it is (a unit vector, y up), its colour, how
// strong it is (0 to 1), and whether it is the moon.
export interface Light {
  dir: [number, number, number];
  colour: Rgb;
  strength: number;
  moon: boolean;
}

// The sun rises at SUNRISE and sets at SUNSET, climbing SUN_HIGH radians at
// noon and sinking as far below the horizon at midnight. It sets toward
// SUNSET_AZIMUTH, the way the 3D camera first looks, so the first sunset is
// seen against the light; it rises half a turn round from there.
const SUNRISE = 6;
const SUNSET = 19.6;
const SUN_HIGH = 1.0;
const SUN_HIGH_AUTUMN = 0.5; // late in October, at middle latitudes
const SUN_HIGH_SPRING = 0.95; // about the first of May
const SUN_HIGH_WINTER = 0.33; // late in December and in January
const SUNSET_AZIMUTH = Math.PI + 0.6;
// The sun fades out a little below the horizon; past that the moon, opposite
// it, takes over, fainter.
const LIGHT_HANDOVER = -0.22;
const MOON_STRENGTH = 0.35;
// The full moon rises as the sun sets and sets as it rises, across from it,
// but rides lower than the sun sinks: as a summer full moon does at middle
// latitudes, low over the horizon all night, at its highest at midnight.
const MOON_HIGH = 0.5;

// `autumn`, `spring` and `winter`, how far each has come (season.ts): the sun
// climbs less high. (The hours it rises and sets at stay as they are, so the named times still fit.)
export function lightAt(hour: number, autumn = 0, spring = 0, winter = 0): Light {
  const h = ((hour % 24) + 24) % 24;
  let elevation: number;
  let azimuth: number;
  let night = 0; // how far through the night, 0 at sunset to 1 at sunrise
  if (h >= SUNRISE && h <= SUNSET) {
    const t = (h - SUNRISE) / (SUNSET - SUNRISE);
    elevation = (SUN_HIGH + (SUN_HIGH_AUTUMN - SUN_HIGH) * autumn + (SUN_HIGH_SPRING - SUN_HIGH) * spring + (SUN_HIGH_WINTER - SUN_HIGH) * winter) * Math.sin(Math.PI * t);
    azimuth = SUNSET_AZIMUTH - Math.PI * (1 - t);
  } else {
    night = (((h - SUNSET) % 24) + 24) % 24 / (24 - (SUNSET - SUNRISE));
    elevation = -SUN_HIGH * Math.sin(Math.PI * night);
    azimuth = SUNSET_AZIMUTH + Math.PI * night;
  }
  const c = Math.cos(elevation);
  const sun: [number, number, number] = [c * Math.sin(azimuth), Math.sin(elevation), c * Math.cos(azimuth)];
  if (elevation >= LIGHT_HANDOVER) {
    // Low, it is orange; high, nearly white.
    const high = smooth(elevation / 0.5);
    return {
      dir: sun,
      colour: mix([1, 0.5, 0.22], [1, 0.96, 0.88], high),
      strength: smooth((elevation - LIGHT_HANDOVER) / (0.05 - LIGHT_HANDOVER)),
      moon: false,
    };
  }
  const moonUp = MOON_HIGH * Math.sin(Math.PI * night);
  const mc = Math.cos(moonUp);
  return {
    dir: [-mc * Math.sin(azimuth), Math.sin(moonUp), -mc * Math.cos(azimuth)],
    colour: [0.7, 0.78, 1],
    strength: MOON_STRENGTH * smooth((LIGHT_HANDOVER - elevation) / 0.23),
    moon: true,
  };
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

export function skyAt(hour: number, autumn = 0, spring = 0, winter = 0): SkyColours {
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
    light: lightAt(h, autumn, spring, winter),
    cover: 0,
    storm: 0,
    wind: 0,
    rain: 0,
  };
}

// The cloud settings (3D): how much of the sky each covers, how stormy it
// is, how hard the wind blows under it, 0 calm to 1 a gale, and how hard it
// rains. The settings keep their numbers (Many clouds came after Overcast,
// Rain after Stormy); CLOUD_ORDER is how the menu and W list them. Only a
// sky under cloud rains.
export const CLOUDS = ['Clear', 'A few clouds', 'Overcast', 'Many clouds', 'Stormy', 'Rain'];
// What setting `clouds` is called: it snows in winter instead of raining.
export const cloudsName = (clouds: number, winter: boolean) => (winter && CLOUDS[clouds] === 'Rain' ? 'Snow' : CLOUDS[clouds]);
export const CLOUD_ORDER = [0, 1, 3, 2, 5, 4];
const COVER = [0, 0.42, 1, 0.68, 1, 1];
const STORM = [0, 0, 0, 0, 1, 0.35];
const WIND = [0, 0.08, 0.3, 0.18, 1, 0.4];
const RAIN = [0, 0, 0, 0, 1, 0.7];

// The wind settings: with the weather (0), or as strong as one of the rest
// whatever the sky, WIND_SPEEDS from 0 calm to 1 a gale.
export const WINDS = ['With the weather', 'Calm', 'Breeze', 'Windy', 'Gale'];
const WIND_SPEEDS = [0, 0.12, 0.45, 1];

// The cloud setting after `clouds`, as W steps through them.
export function nextClouds(clouds: number): number {
  const at = CLOUD_ORDER.indexOf(clouds);
  return CLOUD_ORDER[(at + 1) % CLOUD_ORDER.length];
}

// The sky under `clouds` (an index into CLOUDS), the wind as the setting
// `windSetting` has it (an index into WINDS: 0, with the weather).
// Overcast, it turns grey, a little lighter overhead than at the horizon, as
// a thick deck of cloud is, and the sun behind it lights things dimly and
// from no one side, so nothing glints or casts a glare. In a storm the deck
// is heavy and dark, darkest overhead, and lets through little light; rain
// darkens it a little.
export function underClouds(sky: SkyColours, clouds: number, windSetting = 0): SkyColours {
  const cover = COVER[clouds] ?? COVER[1];
  const storm = STORM[clouds] ?? 0;
  const wind = (windSetting > 0 ? WIND_SPEEDS[windSetting - 1] : undefined) ?? WIND[clouds] ?? 0;
  const rain = RAIN[clouds] ?? 0;
  const grey = smooth((cover - 0.6) / 0.4);
  if (grey <= 0) return { ...sky, cover, storm, wind, rain };
  const level = luminance(sky.horizon) * lerp(0.85, 0.64, storm) * (1 - 0.06 * rain);
  return {
    ...sky,
    top: mix(sky.top, [level * lerp(0.92, 0.72, storm), level * lerp(0.95, 0.76, storm), level * lerp(1, 0.82, storm)], 0.85 * grey),
    horizon: mix(sky.horizon, [level * 0.86, level * 0.88, level * 0.9], 0.75 * grey),
    light: { ...sky.light, strength: sky.light.strength * (1 - 0.7 * grey) * (1 - 0.15 * storm) },
    cover,
    storm,
    wind,
    rain,
  };
}

function luminance(c: Rgb): number {
  return 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
}

export function formatHour(hour: number): string {
  const total = Math.round((((hour % 24) + 24) % 24) * 60) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function smooth(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

// Colours as numbers (0xRRGGBB), as the settings keep them, and as #rrggbb,
// as CSS takes them.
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
