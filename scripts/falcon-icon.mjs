// Draws Falcon 3D's icon: the diving falcon of art/falcon-diving.svg
// across a low sun. The drafts' other birds are their pictures in src/raptors.ts.
// Run from the repo root:
//   node scripts/falcon-icon.mjs            the icon: sunset at sea, in summer
//   node scripts/falcon-icon.mjs all <dir> [bird]  every time of day, land and season
//                                           (the falcon's, or another bird's), and every
//                                           bird of prey in a scene of its own, as SVGs into <dir>
// The first writes public/falcon3d.svg (the favicon, and the About box's) and,
// drawn by Chrome, public/falcon3d-512.png and public/falcon3d-touch.png. The
// PNGs are square: what shows them rounds them itself. CHROME names another Chrome.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const here = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const raptors = readFileSync(here('src/raptors.ts'), 'utf8');
const outline = (id) => raptors.slice(raptors.indexOf(`id: '${id}',`)).match(/picture: \{[^}]*path: '([^']+)'/)[1];

// Each bird of prey in a scene that suits it: land, season, time of day, and
// the side its prey flies on, clear of its wings (0: what it hunts is not in the air);
// then, for some, how much smaller and so higher it flies, to clear the land.
export const HUNTERS = {
  falcon: ['sea', 'summer', 'sunset', 1], lanner: ['coast', 'summer', 'day', 1], hobby: ['hills', 'summer', 'dusk', -1],
  saker: ['canyon', 'autumn', 'day', 1, 0.82], hawk: ['canyon', 'summer', 'sunset', 1], merlin: ['hills', 'winter', 'dawn', 1],
  eagle: ['mountains', 'autumn', 'day', 0], sparrowhawk: ['hills', 'spring', 'day', 1], goshawk: ['hills', 'autumn', 'sunset', 1, 0.84],
  gyrfalcon: ['mountains', 'winter', 'dusk', 1], osprey: ['mountains', 'summer', 'dawn', 0], seaeagle: ['sea', 'winter', 'day', -1],
  bald: ['coast', 'winter', 'night', 1],
  diving: ['sea', 'summer', 'sunset', 1], // the simpler falcon of art/falcon-diving.svg
};

// A bird across the sun, as big as fits over the land; the falcons by hand.
function hunter(id) {
  if (id === 'diving') return `<g transform="translate(50 105) scale(4)">${readFileSync(here('art/falcon-diving.svg'), 'utf8').match(/<path[^>]*>/)[0]}</g>`;
  const d = outline(id);
  if (id === 'falcon') return `<path transform="translate(24 12) scale(4.3)" d="${d}"/>`;
  const at = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [+m[1], +m[2]]);
  const [x0, y0, x1, y1] = [0, 1].map((i) => Math.min(...at.map((p) => p[i]))).concat([0, 1].map((i) => Math.max(...at.map((p) => p[i]))));
  const smaller = HUNTERS[id][4] ?? 1;
  const size = smaller * Math.min(440 / (x1 - x0), 335 / (y1 - y0));
  return `<path transform="translate(${(252 - size * (x0 + x1) / 2).toFixed(1)} ${(204 - 220 * (1 - smaller) - size * (y0 + y1) / 2).toFixed(1)}) scale(${size.toFixed(3)})" d="${d}"/>`;
}

// Each time of day: its sky from the top down to the horizon, its sun (or moon)
// and the glow round that, the sea near and far, the light on the land, what
// the far land fades into, and the birds.
export const TIMES = {
  dawn: { sky: ['#6f8fc4', '#a9a6cf', '#f0b3b8', '#ffdcae'], disc: ['#fffaf0', '#ffc9a8'], glow: '#ffe3cf', sea: ['#b08aa6', '#46507f'], glint: '#ffdcc0', light: [0.82, 0.7, 0.82], haze: '#efbcbb', bird: '#231c3c' },
  day: { sky: ['#2f7fd0', '#58a3e4', '#93c8f0', '#d3ebf6'], disc: ['#ffffff', '#fff3b8'], glow: '#ffffff', sea: ['#3f93bd', '#15527f'], glint: '#e4f6ff', light: [1, 1, 1], haze: '#c4def0', bird: '#1b2136' },
  sunset: { sky: ['#b23a2e', '#e0603a', '#f7934a', '#ffc668'], disc: ['#fff6cf', '#ffc452'], glow: '#ffd98a', sea: ['#a8452f', '#4a1a1c'], glint: '#ffc46b', light: [0.82, 0.55, 0.45], haze: '#f09a6c', bird: '#25100f' },
  dusk: { sky: ['#3a3f7c', '#6f5a9c', '#b9759f', '#e8a08c'], disc: ['#fff1e2', '#f6c3b4'], glow: '#e8a9b8', sea: ['#6d5288', '#231d48'], glint: '#f3bfae', light: [0.52, 0.42, 0.66], haze: '#b87ba2', bird: '#17112e' },
  night: { sky: ['#1d3266', '#2f4f8c', '#4a74ae', '#7ba0cc'], disc: ['#ffffff', '#d7e4f7'], glow: '#a9c8f2', sea: ['#3a5f94', '#101d42'], glint: '#dbe9ff', light: [0.32, 0.43, 0.68], haze: '#5f88be', bird: '#0b1228' },
};
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
export const LANDS = ['sea', 'coast', 'hills', 'mountains', 'canyon'];

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (c) => `#${c.map((v) => Math.round(Math.min(Math.max(v, 0), 255)).toString(16).padStart(2, '0')).join('')}`;
// The same scatter every time.
const scatter = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

const HORIZON = 408;

function land(name, season, t) {
  // A colour as this hour lights it, `far` 0 to 1 gone into the haze.
  const lit = (c, far = 0) => { const h = rgb(t.haze); return hex(rgb(c).map((v, i) => v * t.light[i] * (1 - far) + h[i] * far)); };
  const shape = (c, far, d) => `<path fill="${lit(c, far)}" d="${d}"/>`;
  const by = (spring, summer, autumn, winter) => ({ spring, summer, autumn, winter })[season];
  const winter = season === 'winter';
  const water = `<rect y="${HORIZON}" width="512" height="${512 - HORIZON}" fill="url(#sea)"/><g fill="${t.glint}" fill-opacity=".85">`
    + [[420, 104], [434, 66], [450, 88], [468, 46], [488, 70]].map(([y, w], i) =>
      `<rect x="${250 - w + (i % 2 ? 14 : -6)}" y="${y}" width="${2 * w}" height="${5 + i}" rx="${(5 + i) / 2}"/>`).join('') + '</g>';

  if (name === 'sea') {
    if (!winter) return water;
    // A skerry under snow, and ice adrift.
    return water + shape('#4b4f5c', 0.15, 'M0 408L0 366L22 350L48 356L70 372L96 384L122 408z') + shape('#f2f6fc', 0.05, 'M0 366L22 350L48 356L70 372L96 384L78 383L60 374L44 372L28 364L12 374L0 372z')
      + shape('#eef4fb', 0, 'M20 470L58 460L112 464L128 474L84 482L34 480zM386 440L430 434L470 440L456 448L402 448zM372 490L430 480L492 486L500 498L430 504L384 500z');
  }
  if (name === 'coast') {
    const grass = by('#8fbf4e', '#7fa548', '#b09a50', '#f0f4fa');
    const cliff = (far, top, foot) => shape(winter ? '#d9dde6' : '#f7f3e6', far, `${top} ${foot}`);
    return water
      + cliff(0.4, 'M150 408L150 372Q180 362 204 374Q226 384 250 376Q276 380 292 408', 'z') + shape(grass, 0.4, 'M150 374Q180 358 204 370Q226 380 250 372Q262 374 272 382Q250 380 226 390Q200 380 180 370Q164 370 150 380z')
      + cliff(0, 'M0 512L0 300Q40 282 78 302Q104 318 128 314Q160 316 176 346L186 398L204 424L150 440L96 474L70 512', 'z')
      + shape(grass, 0, 'M0 304Q40 276 78 296Q104 312 128 308Q162 310 178 348Q156 326 128 326Q102 330 76 314Q42 298 0 322z')
      + `<g stroke="${lit('#b9b4ab')}" stroke-width="5" stroke-linecap="round" fill="none"><path d="M30 350L36 440M74 346L82 430M118 352L124 410M152 354L160 404"/></g>`;
  }
  if (name === 'hills') {
    const far = by('#8dbb5a', '#7ba04e', '#b08f4c', '#e9eff8'), mid = by('#79b045', '#62913d', '#a5783a', '#f4f7fc'), near = by('#5e9a38', '#47772f', '#83602f', '#dfe7f3');
    const crop = by('#e8dc4a', '#e3bd58', '#8a5a3a', '#cfd9ea');
    const leaf = by('#f7cfdc', '#2f5c2a', '#d9702a', '#6b5a58');
    const tree = (x, y, s, i) => winter
      ? `<path stroke="${lit('#4a3f45')}" stroke-width="${0.16 * s}" stroke-linecap="round" fill="none" d="M${x} ${y}v${-1.1 * s}M${x} ${y - 0.5 * s}l${-0.5 * s} ${-0.7 * s}M${x} ${y - 0.5 * s}l${0.5 * s} ${-0.7 * s}M${x} ${y - 0.9 * s}l${-0.22 * s} ${-0.6 * s}M${x} ${y - 0.9 * s}l${0.22 * s} ${-0.6 * s}"/>`
      : `<rect x="${x - 0.08 * s}" y="${y - 0.6 * s}" width="${0.16 * s}" height="${0.6 * s}" fill="${lit('#4a3426')}"/><g fill="${lit(season === 'autumn' && i % 2 ? '#e8a633' : leaf)}"><circle cx="${x}" cy="${y - 1.1 * s}" r="${0.56 * s}"/><circle cx="${x - 0.42 * s}" cy="${y - 0.8 * s}" r="${0.4 * s}"/><circle cx="${x + 0.42 * s}" cy="${y - 0.8 * s}" r="${0.4 * s}"/></g>`;
    return shape(far, 0.45, 'M0 372Q70 330 150 366Q240 402 330 392Q430 380 512 396L512 512L0 512z')
      + shape(mid, 0.12, 'M0 404Q110 372 230 412Q340 440 512 404L512 512L0 512z')
      + shape(crop, 0.1, 'M250 419Q340 436 440 419L470 450Q360 466 262 446z') + shape(near, 0, 'M0 446Q120 428 250 462Q380 484 512 446L512 512L0 512z')
      + [[44, 446, 62], [108, 448, 44], [156, 452, 32], [420, 474, 40], [474, 466, 50]].map((p, i) => tree(...p, i)).join('');
  }
  if (name === 'mountains') {
    const rock = winter ? '#7e8798' : '#6d7180', snow = '#f7faff';
    const slope = by('#6fa04c', '#5a8a44', '#a8843f', '#e6edf7'), fir = winter ? '#46606a' : '#254a38';
    const depth = by(1, 0.62, 0.72, 1.5); // how far the snow comes down
    // Peaks, each with its snow's ragged edge.
    const peak = (x, y, w, h, far) => {
      const d = Math.min(0.4 * depth, 0.62), at = (u, v) => `${(x + u * w * v).toFixed(0)} ${(y + h * v).toFixed(0)}`;
      return shape(rock, far, `M${x} ${y}L${x + w} ${y + h}L${x - w} ${y + h}z`)
        + shape('#3f4356', far + 0.12, `M${x} ${y}L${x + w} ${y + h}L${x + w * 0.2} ${y + h}L${x + w * 0.12} ${y + h * 0.5}z`)
        + shape(snow, far * 0.6, `M${x} ${y}L${at(1, d)}L${at(0.55, d * 0.8)}L${at(0.3, d * 1.15)}L${at(0, d * 0.75)}L${at(-0.35, d * 1.2)}L${at(-0.6, d * 0.8)}L${at(-1, d)}z`);
    };
    const firs = [[18, 500, 74], [60, 508, 92], [104, 510, 62], [400, 510, 56], [440, 512, 84], [486, 508, 70]].map(([x, y, h], i) => {
      const w = h * 0.3, larch = season === 'autumn' && i % 2 === 0;
      const tiers = [0, 0.27, 0.54].map((v) => `M${x} ${y - h + v * h * 0.9}L${x + w * (0.5 + v * 0.9)} ${y - h + (v + 0.42) * h}L${x - w * (0.5 + v * 0.9)} ${y - h + (v + 0.42) * h}z`).join('');
      return shape(larch ? '#e0a02e' : fir, 0, tiers) + (winter ? shape(snow, 0, [0, 0.27, 0.54].map((v) => `M${x} ${y - h + v * h * 0.9}l${w * (0.28 + v * 0.45)} ${0.24 * h}l${-w * (0.28 + v * 0.45)} ${-0.05 * h}l${-w * (0.28 + v * 0.45)} ${0.05 * h}z`).join('')) : '');
    }).join('');
    return peak(250, 330, 120, 100, 0.5) + peak(420, 348, 130, 90, 0.42) + peak(96, 262, 150, 190, 0.16)
      + shape(slope, 0.08, 'M0 424Q130 402 260 432Q390 456 512 420L512 512L0 512z') + shape(slope, -0.12, 'M0 466Q130 446 262 476Q390 496 512 462L512 512L0 512z') + firs;
  }
  // The canyon: buttes, the near rim, and the river between.
  const top = winter ? '#f3f6fb' : '#e08a56';
  const butte = (x, y, w, far) => shape('#b4532f', far, `M${x} ${y}L${x + w} ${y}L${x + w + 6} ${y + 46}L${x + w + 26} ${y + 70}L${x + w + 44} 470L${x - 44} 470L${x - 26} ${y + 70}L${x - 6} ${y + 46}z`)
    + shape('#d87848', far, `M${x - 3} ${y + 20}h${w + 6}l2 9h${-w - 10}zM${x - 14} ${y + 58}h${w + 28}l6 9h${-w - 40}z`)
    + shape(top, far * 0.8, `M${x} ${y}h${w}l1 8h${-w - 2}z`) + (winter ? shape(top, far * 0.8, `M${x - 24} ${y + 68}l18 -22h${w + 12}l18 22l-20 -10h${-w - 8}z`) : '');
  const scrub = by('#7f9a4a', '#6f7f45', '#c08a38', '#e8eef6');
  return shape('#c46a42', 0.5, 'M0 384L120 384L132 396L300 396L312 388L512 388L512 512L0 512z') + butte(214, 352, 50, 0.38) + butte(440, 392, 50, 0.3) + butte(40, 296, 86, 0.06)
    + `<path fill="url(#sea)" d="M232 432Q292 440 262 456Q206 476 252 512L352 512Q290 478 322 458Q346 438 292 430z"/>`
    + shape('#8e3d28', 0, 'M0 446L84 440L150 456L196 478L216 512L0 512zM512 438L424 446L374 464L352 490L350 512L512 512z')
    + shape(winter ? '#f3f6fb' : '#c9683e', 0, 'M0 446L84 440L150 456L196 478L148 468L84 454L0 460zM512 438L424 446L374 464L352 490L386 472L428 458L512 452z')
    + `<g fill="${lit(scrub)}">${[[30, 482, 13], [82, 492, 16], [136, 500, 11], [420, 490, 13], [474, 484, 17]].map(([x, y, r]) => `<path d="M${x - r} ${y}a${r} ${r} 0 0 1 ${2 * r} 0z"/>`).join('')}</g>`;
}

// What falls: petals, leaves, snow. Kept off the falcon and the birds it is after.
function falling(season, t, side) {
  if (season === 'summer') return '';
  const next = scatter({ spring: 11, autumn: 29, winter: 7 }[season]), n = season === 'winter' ? 64 : 13;
  let out = '';
  for (let i = 0; i < n; i++) {
    const x = 16 + next() * 480, y = 20 + next() * 470, r = next(), turn = Math.round(next() * 180);
    if (side && Math.hypot(x - 256 - side * 194, y - (side > 0 ? 346 : 302)) < 66) continue;
    if (season === 'winter') out += `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(2.2 + 3.4 * r).toFixed(1)}"/>`;
    else out += `<path transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) rotate(${turn}) scale(${(season === 'spring' ? 0.7 + 0.4 * r : 0.9 + 0.5 * r).toFixed(2)})"${season === 'autumn' ? ` fill="${['#d9622a', '#e8a633', '#b5432a'][i % 3]}"` : ''} d="M-10 0Q0-9 10 0Q0 9-10 0z"/>`;
  }
  return `<g fill="${season === 'winter' ? '#fff' : '#ffe3ec'}" fill-opacity="${t === TIMES.night ? 0.75 : 0.9}">${out}</g>`;
}

export function icon({ time = 'sunset', land: where = 'sea', season = 'summer', bird = 'diving', corner = 112 } = {}) {
  const side = HUNTERS[bird][3];
  const t = TIMES[time];
  const stops = (list, at) => list.map((c, i) => `<stop offset="${at[i]}" stop-color="${c}"/>`).join('');
  const fade = (id, list, at = [0, 1]) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops(list, at)}</linearGradient>`;
  let extra = '';
  if (time === 'night' || time === 'dusk') {
    // The moon's seas, and stars.
    extra += `<g fill="${time === 'night' ? '#b4c8e6' : '#e3a9a4'}" fill-opacity=".5"><circle cx="176" cy="300" r="26"/><circle cx="222" cy="352" r="18"/><circle cx="150" cy="238" r="15"/><circle cx="262" cy="138" r="17"/><circle cx="330" cy="352" r="13"/></g>`;
    const next = scatter(5);
    const stars = [];
    for (let i = 0; i < (time === 'night' ? 26 : 10); i++) {
      const x = 14 + next() * 484, y = 14 + next() * 230, r = 1.6 + 2.2 * next();
      if (Math.hypot(x - 250, y - 250) < 186 || stars.some((s) => Math.hypot(s[0] - x, s[1] - y) < 30)) continue;
      stars.push([x, y]);
      extra += `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${r.toFixed(1)}" fill="#fff" fill-opacity=".9"/>`;
    }
  }
  if (time === 'day') extra += '<g fill="#fff" fill-opacity=".92"><path d="M-20 214a24 24 0 0 1 24-24a34 34 0 0 1 62-8a26 26 0 0 1 34 32z"/><path d="M424 176a20 20 0 0 1 24-19a30 30 0 0 1 54-4a26 26 0 0 1 40 23z"/></g>';
  const PREY = [[440, 374, 27, -12], [468, 318, 22, -24], [431, 322, 16, -8]]; // where, how wide, how tilted
  const prey = !side ? '' : PREY.map(([x, y, w, tilt]) =>
    `<path transform="translate(${side > 0 ? x : 512 - x} ${side > 0 ? y : y - 44}) rotate(${side * tilt}) scale(${w / 20})" d="M-20-5Q-10-13 0 1Q10-13 20-5Q10-7 1 7L-1 7Q-10-7-20-5z"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs>
${fade('sky', t.sky, [0, 0.3, 0.57, 0.8])}
${fade('sun', t.disc)}
<radialGradient id="glow"><stop offset=".6" stop-color="${t.glow}" stop-opacity=".6"/><stop offset="1" stop-color="${t.glow}" stop-opacity="0"/></radialGradient>
${fade('sea', t.sea)}
<clipPath id="card"><rect width="512" height="512" rx="${corner}"/></clipPath></defs>
<g clip-path="url(#card)"><rect width="512" height="512" fill="url(#sky)"/>
<circle cx="250" cy="250" r="262" fill="url(#glow)"/><circle cx="250" cy="250" r="172" fill="url(#sun)"/>${extra}
${land(where, season, t)}
${falling(season, t, side)}
<g fill="${t.bird}">${prey}${hunter(bird)}</g></g></svg>
`;
}

if (process.argv[2] === 'all') {
  const [, , , dir, bird = 'falcon'] = process.argv;
  mkdirSync(dir, { recursive: true });
  for (const time of Object.keys(TIMES)) for (const where of LANDS) for (const season of SEASONS) {
    writeFileSync(join(dir, `${where}-${season}-${time}.svg`), icon({ time, land: where, season, bird }));
  }
  for (const [bird, [where, season, time]] of Object.entries(HUNTERS)) writeFileSync(join(dir, `bird-${bird}.svg`), icon({ time, land: where, season, bird }));
} else {
  writeFileSync(here('public/falcon3d.svg'), icon());
  const dir = mkdtempSync(join(tmpdir(), 'falcon-icon-'));
  for (const [name, size] of [['falcon3d-512.png', 512], ['falcon3d-touch.png', 180]]) {
    const page = join(dir, 'icon.html');
    writeFileSync(page, `<style>*{margin:0}svg{display:block;width:${size}px}</style>${icon({ corner: 0 })}`);
    execFileSync(CHROME, ['--headless', `--user-data-dir=${join(dir, 'chrome')}`, '--hide-scrollbars', '--force-device-scale-factor=1',
      `--screenshot=${here(`public/${name}`)}`, `--window-size=${size},${size}`, `file://${page}`], { stdio: 'ignore' });
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
