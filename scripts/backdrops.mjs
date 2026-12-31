// Draws the backdrops of Falcon 3D's loading screens, one for each land, to
// public/loading/*.svg (shown by public/loader.css). Run: node scripts/backdrops.mjs
//
// All are 1600 x 1000, cut to fill the screen with the bottom middle kept, so a
// phone held upright sees only the middle third or so. The falcon (pale) flies
// above the middle and the words stand under it, anywhere from about y 540 to
// 900 as the screen's shape goes. So each scene is drawn LIFT higher than its
// numbers say: the bright horizon stands behind the falcon (sun or moon to one
// side of it) and the words on darker water and land.

import { mkdirSync, writeFileSync } from 'node:fs';

const W = 1600, VIEW = 1000, LIFT = 220;
const H = VIEW + LIFT; // how far down the scenes are drawn, before the lift
const out = new URL('../public/loading/', import.meta.url);

let seed = 1;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const between = (a, b) => a + (b - a) * random();
const n = (v) => Math.round(v * 10) / 10;

const rect = (x, y, w, h, fill, more = '') => `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${fill}"${more}/>`;
const path = (d, fill, more = '') => `<path d="${d}" fill="${fill}"${more}/>`;
const circle = (x, y, r, fill, more = '') => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${fill}"${more}/>`;

const gradient = (id, stops) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops.map(([at, colour]) => `<stop offset="${at}" stop-color="${colour}"/>`).join('')}</linearGradient>`;

// A light in the sky, and the glow round it.
const light = (x, y, r, colour, glow, reach = 7) =>
  `<radialGradient id="glow"><stop offset="0" stop-color="${glow}" stop-opacity=".55"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient>` +
  circle(x, y, r * reach, 'url(#glow)') + circle(x, y, r, colour);

const stars = (count, low) =>
  Array.from({ length: count }, () => circle(between(0, W), between(0, low), between(0.6, 1.8), '#e6e9f0', ` opacity="${n(between(0.15, 0.7))}"`)).join('');

// Long thin clouds.
const streaks = (count, top, bottom, colour) =>
  Array.from({ length: count }, () => {
    const w = between(160, 520), x = between(-100, W - 100), y = between(top, bottom), h = between(3, 9);
    return path(`M${n(x)} ${n(y)}q${n(w / 2)} ${n(-h)} ${n(w)} 0q${n(-w / 2)} ${n(h)} ${n(-w)} 0z`, colour, ` opacity="${n(between(0.15, 0.4))}"`);
  }).join('');

// A skyline through `points`, broken finer `depth` times, filled down to the bottom.
const broken = (points, rough, depth = 5) => {
  let line = points;
  for (let i = 0; i < depth; i++) {
    const finer = [line[0]];
    for (let k = 1; k < line.length; k++) {
      const [ax, ay] = line[k - 1], [bx, by] = line[k];
      finer.push([(ax + bx) / 2, (ay + by) / 2 + between(-1, 1) * rough * (bx - ax)], line[k]);
    }
    line = finer;
  }
  return line;
};
const below = (line, fill, more = '') => path(`M${line.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}L${W} ${H}L0 ${H}z`, fill, more);

// A smooth swell of ground: its height at x.
const rolling = (base, waves) => (x) => waves.reduce((y, [size, length, shift]) => y + size * Math.sin((x / length) * 2 * Math.PI + shift), base);
const ground = (at, fill) => below(Array.from({ length: 81 }, (_, i) => [(i * W) / 80, at((i * W) / 80)]), fill);

// A broad-leaved tree and a spruce, standing at (x, y), `h` tall.
const tree = (x, y, h, fill) =>
  rect(x - h * 0.03, y - h * 0.4, h * 0.06, h * 0.45, fill) +
  Array.from({ length: 9 }, () => circle(x + between(-0.24, 0.24) * h, y - between(0.42, 0.82) * h, between(0.14, 0.22) * h, fill)).join('');
const spruce = (x, y, h, fill) => {
  const tiers = 7;
  let left = '', right = '';
  for (let i = 1; i <= tiers; i++) {
    const at = y - h + (h * i) / tiers, wide = (h * 0.22 * i) / tiers + h * 0.02;
    right += `L${n(x + wide)} ${n(at)}L${n(x + wide * 0.45)} ${n(at - h * 0.025)}`;
    left = `L${n(x - wide * 0.45)} ${n(at - h * 0.025)}L${n(x - wide)} ${n(at)}` + left;
  }
  return path(`M${n(x)} ${n(y - h)}${right}L${n(x)} ${n(y)}${left}z`, fill);
};

// Short bright dashes on water, most under `middle`.
const glints = (count, middle, top, bottom, colour, spread = 90) =>
  Array.from({ length: count }, () => {
    const down = random(), y = top + down * (bottom - top);
    const w = between(8, 40) * (0.5 + down);
    return rect(middle + between(-1, 1) * spread * (0.4 + 2 * down) - w / 2, y, w, 1.5 + 2.5 * down, colour, ` rx="2" opacity="${n(between(0.25, 0.7))}"`);
  }).join('');

const LANDS = {
  // Open sea under a low moon, with a rock standing out of it.
  sea() {
    const horizon = 715;
    let s = stars(90, 420) + streaks(9, 440, 660, '#5f7ba8') + light(1050, 655, 30, '#e9eef7', '#8fb0dc');
    s += rect(0, horizon, W, H - horizon, 'url(#water)');
    // The skerry: stacks of rock, white with its birds' droppings on top.
    s += '<g transform="translate(315 148) scale(0.8)">';
    s += path('M250 738L268 668L290 655L300 610L322 598L338 640L356 648L372 700L398 712L420 740z', '#0c1526');
    s += path('M300 610L322 598L338 640L322 632L314 648L306 634L292 652z', '#8d9bb4', ' opacity=".55"');
    s += path('M424 740L440 700L452 694L464 716L486 742z', '#0c1526');
    s += path('M236 740q95 -12 262 1q-110 9 -262 -1z', '#b8c8e0', ' opacity=".35"');
    s += '</g>';
    // Open water, flat to the horizon: only short broken crests, small and close
    // together far off, longer and wider apart near. No line runs right across,
    // or it reads as land.
    for (let i = 0; i < 520; i++) {
      const down = random() ** 1.6, y = horizon + 6 + down * (H - horizon - 6);
      const w = 8 + down * between(30, 130), h = 0.8 + down * between(2, 7), x = between(-60, W);
      const lit = random() < 0.5;
      s += path(`M${n(x)} ${n(y)}q${n(w / 2)} ${n(-h)} ${n(w)} 0q${n(-w / 2)} ${n(h * 0.3)} ${n(-w)} 0z`, lit ? '#6f93c4' : '#060c1b', ` opacity="${n(between(0.15, lit ? 0.45 : 0.6))}"`);
    }
    // The moon's path down it.
    s += glints(150, 1050, horizon + 3, H, '#dbe6f6', 34);
    return { sky: [[0, '#090f22'], [0.5, '#152848'], [0.72, '#35567f']], water: [[0, '#35567f'], [0.08, '#203a60'], [1, '#0c162c']], s };
  },

  // Chalk cliffs over the sea at sunrise, the grass on top.
  coast() {
    const horizon = 720;
    let s = streaks(12, 430, 690, '#e9a08a') + light(560, 706, 30, '#ffd9a0', '#ff9a6a');
    s += rect(0, horizon, W, H - horizon, 'url(#water)') + glints(60, 560, horizon + 4, H, '#ffc9a0', 50);
    // Headland beyond headland, running off to the right.
    s += '<g transform="translate(-130 0)">';
    s += path(`M780 ${horizon}L800 694Q850 684 900 688L905 ${horizon}z`, '#8a6478');
    s += path(`M870 732L884 676Q960 652 1050 662L1062 742z`, '#a98389') + path('M884 676Q960 652 1050 662L1050 670Q960 662 884 684z', '#3d3a44');
    // The near cliff: its top, its chalk face broken into ribs, its foot in surf.
    const top = [[1010, 752], [1022, 668], [1110, 640], [1230, 648], [1330, 606], [1470, 596], [1600, 568], [1740, 560]];
    s += path(`M${top.map((p) => p.join(' ')).join('L')}L1740 ${H}L1180 ${H}L1120 900L1040 820z`, '#c9ada6');
    for (let x = 1030; x < 1730; x += between(26, 52)) {
      const y = 668 - (x - 1020) * 0.17;
      s += path(`M${n(x)} ${n(y)}l${n(between(10, 24))} ${n(between(-6, 4))}L${n(x + between(16, 46))} ${H}L${n(x + between(-8, 8))} ${H}z`, '#8b6f7c', ` opacity="${n(between(0.25, 0.6))}"`);
    }
    for (const y of [712, 790, 868]) s += path(`M1035 ${y + 40}Q1300 ${y} 1740 ${y - 54}l0 4Q1300 ${y + 5} 1035 ${y + 44}z`, '#5c4657', ' opacity=".5"');
    s += path(`M${top.slice(1).map((p) => p.join(' ')).join('L')}L1740 582L1600 590L1470 618L1330 626L1230 670L1110 660L1022 682z`, '#2b3130');
    s += `<linearGradient id="shade" gradientUnits="userSpaceOnUse" x1="0" y1="665" x2="0" y2="780"><stop offset="0" stop-color="#1c1730" stop-opacity="0"/><stop offset="1" stop-color="#1c1730" stop-opacity=".82"/></linearGradient>`;
    s += path(`M${top.map((p) => p.join(' ')).join('L')}L1740 ${H}L1180 ${H}L1120 900L1040 820z`, 'url(#shade)');
    // A stack left standing off it.
    s += '<g transform="translate(979 735) scale(0.55) translate(-979 -800)">';
    s += path('M946 800L956 712L970 694L992 698L998 730L1012 800z', '#b99a98') + path('M956 712L970 694L992 698L996 708L974 706z', '#2b3130');
    s += path('M920 800q60 -14 130 0q40 40 150 130q-60 -16 -100 -52q-60 -48 -180 -78z', '#ffe4d6', ' opacity=".2"');
    s += '</g></g>';
    // The near headland on the left, dark against the dawn.
    s += path(`M0 742Q120 726 210 770Q280 800 300 850Q390 880 420 1000Q450 1100 470 ${H}L0 ${H}z`, '#1b1a28');
    return { sky: [[0, '#10152e'], [0.44, '#2e2c52'], [0.62, '#7c4e6c'], [0.72, '#d9836c']], water: [[0, '#a5687a'], [0.1, '#43395c'], [1, '#141426']], s };
  },

  // Fields, hedges and copses on an autumn evening.
  hills() {
    let s = streaks(9, 420, 660, '#e0915f') + light(1050, 700, 40, '#ffd48a', '#ff9d52');
    const far = rolling(712, [[22, 700, 1], [9, 260, 2]]);
    s += ground(far, '#8a5058');
    const lands = [
      { at: rolling(752, [[30, 900, 3.6], [10, 330, 0]]), fill: '#6b3a40', trees: 34, h: [14, 26], leaf: '#57303a' },
      { at: rolling(822, [[36, 780, 0.6], [12, 290, 4]]), fill: '#472a30', trees: 22, h: [26, 48], leaf: '#321e27' },
      { at: rolling(912, [[34, 1100, 2.4], [10, 350, 1]]), fill: '#241820', trees: 9, h: [60, 110], leaf: '#181018' },
    ];
    for (const [i, land] of lands.entries()) {
      s += ground(land.at, land.fill);
      // A hedge running across the slope, with trees along it and in copses.
      const tilt = i === 1 ? -0.05 : 0.04;
      for (let x = 0; x < W; x += 9) if (i < 2) s += circle(x, land.at(x) + 30 + i * 8 + tilt * (x - 800), between(3, 6) + i * 2, land.leaf);
      let x = between(0, 60);
      for (let k = 0; k < land.trees; k++) {
        s += tree(x, land.at(x) + 4, between(...land.h), land.leaf);
        x += random() < 0.55 ? between(14, 30) : between(70, 220) * (i === 2 ? 2 : 1);
        if (x > W) x -= W - 17;
      }
    }
    return { sky: [[0, '#14142e'], [0.44, '#3a2a4a'], [0.62, '#8c4a50'], [0.73, '#e58a52']], s };
  },

  // Reeds and pools, woods all round, mist at dawn.
  marsh() {
    const shore = 724;
    let s = stars(30, 300) + streaks(8, 430, 660, '#a9c2a8') + light(560, 672, 30, '#f4ecc4', '#cfe0a8');
    // The woods beyond.
    for (let x = -10; x < W + 20; x += between(10, 22)) s += tree(x, shore + 4, between(34, 70), '#2c4444');
    s += rect(0, shore, W, H - shore, 'url(#water)') + glints(45, 560, shore + 6, 960, '#e6e8bc', 45);
    // Mist lying on the water, and low banks of reed out in it.
    s += `<linearGradient id="mist" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c3d6c4" stop-opacity="0"/><stop offset=".5" stop-color="#c3d6c4" stop-opacity=".3"/><stop offset="1" stop-color="#c3d6c4" stop-opacity="0"/></linearGradient>` + rect(0, 690, W, 80, 'url(#mist)');
    const reeds = (cx, y, wide, h, fill, count, heads) => {
      let r = path(`M${n(cx - wide)} ${n(y + 4)}q${n(wide)} ${n(-h * 0.22)} ${n(2 * wide)} 0q${n(-wide)} ${n(h * 0.12)} ${n(-2 * wide)} 0z`, fill);
      for (let i = 0; i < count; i++) {
        const x = cx + between(-1, 1) * wide * 0.92, tall = between(0.45, 1) * h, lean = between(-0.22, 0.26) * tall;
        r += `<path d="M${n(x)} ${n(y + 4)}Q${n(x)} ${n(y - tall * 0.6)} ${n(x + lean)} ${n(y - tall)}" fill="none" stroke="${fill}" stroke-width="${n(between(1, 2.5) * (h / 120 + 0.4))}" stroke-linecap="round"/>`;
        if (random() < heads) {
          const top = y - tall * between(0.92, 1.06);
          r += rect(x + lean * 0.75 - h * 0.018, top, h * 0.036, h * 0.14, fill, ` rx="${n(h * 0.018)}"`) + rect(x + lean * 0.75 - 0.7, top - h * 0.08, 1.4, h * 0.09, fill);
        }
      }
      return r;
    };
    s += reeds(240, 762, 190, 40, '#24393a', 90, 0) + reeds(1230, 778, 250, 52, '#213435', 120, 0) + reeds(880, 748, 90, 24, '#2a4140', 40, 0);
    s += reeds(90, 880, 250, 160, '#101d1f', 150, 0.12) + reeds(1500, 900, 290, 210, '#0e1a1c', 170, 0.14) + reeds(520, 990, 170, 92, '#0c1618', 70, 0.1) + reeds(1090, 1005, 190, 108, '#0c1618', 80, 0.1);
    return { sky: [[0, '#0b1622'], [0.46, '#1d3a44'], [0.73, '#7f9c84']], water: [[0, '#6d8a78'], [0.12, '#2b4648'], [1, '#0f1e22']], s };
  },

  // Snow peaks over a dark forest, under the stars.
  mountains() {
    let s = stars(130, 560) + streaks(6, 470, 640, '#8c8fc4') + light(330, 300 + LIFT, 26, '#eef0fa', '#9aa0e0', 8);
    const range = (points, rock, snow, line) => {
      const ridge = broken(points, 0.16);
      const clip = `cap${Math.round(line)}`;
      // Snow above an uneven line.
      const edge = broken([[0, line], [400, line + 26], [800, line - 6], [1200, line + 22], [1600, line]], 0.11, 6);
      return `<clipPath id="${clip}"><path d="M0 0L${W} 0L${[...edge].reverse().map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}z"/></clipPath>` +
        below(ridge, rock) + below(ridge, snow, ` clip-path="url(#${clip})"`) +
        // Each summit's shaded side.
        points.slice(1, -1).filter((p, i) => p[1] < points[i][1] && p[1] < points[i + 2][1])
          .map(([x, y]) => path(`M${x} ${y}L${x + 30} ${y + 70}L${x + 12} ${y + 120}L${x + 58} ${y + 190}L${x + 130} ${y + 150}L${x + 66} ${y + 66}z`, rock, ' opacity=".55"')).join('');
    };
    s += range([[0, 690], [180, 610], [330, 690], [520, 640], [700, 725], [920, 585], [1100, 700], [1330, 600], [1600, 690]], '#3b3f6a', '#7277a3', 668);
    s += range([[0, 700], [120, 640], [300, 760], [560, 790], [820, 770], [1010, 720], [1180, 575], [1310, 690], [1420, 650], [1600, 760]], '#282c52', '#888eb8', 672);
    const slope = rolling(834, [[26, 1000, 1.9], [8, 310, 0]]);
    for (let x = 0; x < W; x += between(14, 30)) s += spruce(x, slope(x) + 14, between(30, 66), '#161a33');
    s += ground((x) => slope(x) + 6, '#161a33');
    const near = rolling(958, [[40, 1300, 4.2]]);
    for (let x = 0; x < W; x += between(30, 110)) s += spruce(x, near(x) + 22, between(80, 190) * (Math.abs(x - 800) < 280 ? 0.55 : 1), '#0a0d1c');
    s += ground((x) => near(x) + 14, '#0a0d1c');
    return { sky: [[0, '#0a0c22'], [0.45, '#232452'], [0.72, '#66639c']], s };
  },

  // Red walls and buttes, the river far down, at sundown.
  canyon() {
    let s = stars(25, 260) + streaks(8, 440, 650, '#f08a62') + light(580, 712, 44, '#ffcf8a', '#ff7a45');
    // Flat tops and stepped sides: [x, y] along the skyline.
    const wall = (points, fill, bands) => {
      const line = broken(points, 0.025, 3);
      const id = `wall${points[1][0]}${points[1][1]}`;
      return `<clipPath id="${id}">${below(line, '#000')}</clipPath>` + below(line, fill) +
        `<g clip-path="url(#${id})">${bands.map(([y, h, colour]) => rect(0, y, W, h, colour, ' opacity=".5"')).join('')}` +
        Array.from({ length: 70 }, () => rect(between(0, W), between(560, 900), between(2, 7), between(40, 220), '#1c0a14', ` opacity="${n(between(0.1, 0.35))}"`)).join('') + '</g>';
    };
    s += wall([[0, 700], [90, 696], [110, 668], [250, 668], [268, 716], [430, 722], [452, 694], [520, 694], [540, 726], [1010, 728], [1030, 680], [1100, 680], [1125, 722], [1240, 720], [1262, 662], [1430, 662], [1450, 704], [1600, 706]], '#8a3f4a', [[686, 8, '#c46a58'], [712, 6, '#5a2838']]);
    // Mesas and a butte standing out in the canyon, in the middle, where a phone
    // held upright sees them: a flat cap, a sheer face and a skirt of fallen rock.
    const mesa = (x, top, wide, foot) => {
      const half = wide / 2, sheer = top + (foot - top) * 0.52;
      const outline = `M${n(x - half * 1.9)} ${foot}L${n(x - half * 1.12)} ${n(sheer)}L${n(x - half)} ${n(top + 6)}L${n(x - half * 0.86)} ${top}` +
        `L${n(x - half * 0.2)} ${top + 3}L${n(x + half * 0.1)} ${top - 2}L${n(x + half * 0.9)} ${top}L${n(x + half)} ${n(top + 9)}L${n(x + half * 1.14)} ${n(sheer)}L${n(x + half * 1.9)} ${foot}z`;
      return path(outline, '#672a3b') +
        // The side toward the sun lit, and a hard band of rock under the cap.
        path(`M${n(x + (x < 800 ? 1 : -1) * half * 0.45)} ${top + 2}L${n(x + (x < 800 ? 1 : -1) * half)} ${n(top + 8)}L${n(x + (x < 800 ? 1 : -1) * half * 1.14)} ${n(sheer)}L${n(x + (x < 800 ? 1 : -1) * half * 0.6)} ${n(sheer)}z`, '#d0705a', ' opacity=".6"') +
        rect(x - half * 1.01, top + 12, wide * 1.02, 5, '#2e101e', ' opacity=".55"') +
        path(`M${n(x - half * 1.12)} ${n(sheer)}L${n(x + half * 1.14)} ${n(sheer)}L${n(x + half * 1.3)} ${n(sheer + 12)}L${n(x - half * 1.28)} ${n(sheer + 12)}z`, '#3a1424', ' opacity=".5"');
    };
    s += mesa(645, 696, 104, 890) + mesa(945, 706, 70, 890) + mesa(1012, 748, 30, 890);
    s += wall([[0, 640], [150, 644], [175, 700], [230, 710], [255, 770], [430, 790], [520, 845], [700, 870], [900, 868], [1100, 850], [1220, 790], [1330, 778], [1352, 690], [1366, 628], [1430, 624], [1446, 694], [1500, 704], [1516, 608], [1600, 604]], '#5c2632', [[662, 14, '#a04a3c'], [714, 8, '#2e101e'], [762, 18, '#8c3c36'], [818, 8, '#2e101e']]);
    // The river, catching the last of the sky.
    s += path('M792 866C850 884 760 900 724 924C668 962 790 974 740 1000L872 1000C900 966 780 956 814 932C850 906 920 890 812 866z', '#f09a66', ' opacity=".12"');
    s += wall([[0, 812], [120, 816], [142, 858], [300, 884], [330, 932], [520, 958], [640, 1000], [960, 1000], [1110, 944], [1280, 926], [1300, 866], [1450, 850], [1470, 800], [1600, 796]], '#2a101c', [[850, 14, '#66262c'], [912, 10, '#55202a']]);
    return { sky: [[0, '#171030'], [0.42, '#4a2350'], [0.6, '#a03f52'], [0.73, '#f08a4e']], s };
  },
};

mkdirSync(out, { recursive: true });
for (const [name, draw] of Object.entries(LANDS)) {
  seed = 7 + name.length * 1009; // the same picture every time
  const { sky, water, s } = draw();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${VIEW}" preserveAspectRatio="xMidYMax slice">` +
    `<defs>${gradient('sky', sky)}${water ? gradient('water', water) : ''}</defs>` +
    `<g transform="translate(0 ${-LIFT})">${rect(0, 0, W, VIEW, 'url(#sky)')}${s}</g></svg>\n`;
  writeFileSync(new URL(`${name}.svg`, out), svg);
  console.log(name, `${(svg.length / 1024).toFixed(0)} KB`);
}
