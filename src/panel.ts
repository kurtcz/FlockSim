// The control panel: a slider for each setting, grouped, with its value beside it.

import { DETAILS, LANDSCAPES, OFFERED_LANDSCAPES, type FlockSettings } from './flock';
import { BIRD_COLOURS } from './species-mesh';
import { createControlsPage, resetControlOptions } from './controls';
import { CLOUD_ORDER, PRESETS, WINDS, clockHour, cloudsName, formatHour, rgbToHex, skyAt } from './sky';
import { SEASONS, SEASON_MENU, seasonDrawn, winterIn } from './season';

type Key = keyof FlockSettings;

interface Control {
  key: Key;
  label: string;
  hint: string;
  min: number;
  max: number;
  digits: number; // decimals shown
  log?: boolean; // logarithmic slider, for ranges over orders of magnitude
  onRelease?: boolean; // apply when the slider is let go, not while dragging
}

// The panel's pages, one tab each, so no page needs scrolling: the flock (its
// kind of bird, which sets how the birds space and sound as well as how they
// look) and its rules; how the birds fly (speed, the edges, hawks); what is
// seen and heard; and the controls: the keys and gestures, and how the
// pointer and the scroll wheel are taken (see controls.ts).
const TABS = ['Flock', 'Flight', 'Scene', 'Controls'] as const;
type Tab = (typeof TABS)[number];

// Rows that are not sliders, placed by name in their group.
type Extra = 'mode' | 'landscape' | 'season' | 'clouds' | 'wind' | 'detail' | 'sky' | 'colour' | StarlingChoice;

const GROUPS: { tab: Tab; title: string; only3d?: boolean; first?: Extra[]; controls: Control[] }[] = [
  {
    tab: 'Flock',
    title: 'Flock',
    first: ['colour'],
    controls: [
      { key: 'count', label: 'Birds', hint: 'How many birds; changing it starts a new flock', min: 500, max: 200_000, digits: 0, log: true, onRelease: true },
      { key: 'birdSize', label: 'Bird size', hint: 'Length of each bird; a real bird is its own size beside a starling of this length', min: 0.003, max: 0.04, digits: 3 },
      { key: 'viewRadius', label: 'View radius', hint: 'How far a bird sees its neighbours', min: 0.01, max: 0.4, digits: 3 },
    ],
  },
  {
    tab: 'Flock',
    title: 'Rules',
    first: ['nearest', 'copyTurns', 'loose', 'level', 'waver', 'arcs', 'roost', 'sight'],
    controls: [
      { key: 'separation', label: 'Separation', hint: 'How hard a bird moves away from birds too close', min: 0, max: 10, digits: 2 },
      { key: 'separationRadius', label: 'Personal space', hint: 'Closer than this, a bird moves away. It grows with the bird’s size', min: 0.002, max: 0.4, digits: 3 },
      { key: 'alignment', label: 'Alignment', hint: 'How quickly a bird matches its neighbours’ heading', min: 0, max: 50, digits: 2 },
      { key: 'cohesion', label: 'Cohesion', hint: 'How strongly a bird steers toward its neighbours’ centre', min: 0, max: 50, digits: 2 },
    ],
  },
  {
    tab: 'Flight',
    title: 'Speed',
    controls: [
      { key: 'minSpeed', label: 'Min speed', hint: 'Slowest a bird flies (screen heights / 2 per second)', min: 0, max: 1, digits: 2 },
      { key: 'maxSpeed', label: 'Max speed', hint: 'Fastest a bird flies', min: 0.02, max: 1, digits: 2 },
    ],
  },
  {
    tab: 'Flight',
    title: 'Edges',
    controls: [
      { key: 'edgeMargin', label: 'Margin', hint: 'Birds start turning back this far inside each edge', min: 0.02, max: 0.5, digits: 2 },
      { key: 'edgeTurn', label: 'Turn', hint: 'How hard birds are pushed back at the edge itself', min: 0, max: 10, digits: 2 },
    ],
  },
  {
    tab: 'Flight',
    title: 'Predators',
    controls: [
      { key: 'predators', label: 'Birds of prey', hint: 'Hawks that hunt the flock. You can hunt too: press and hold on the sky and move the pointer, and the birds flee it. In 3D, keep still after pressing until the pointer turns into a crosshair, then move.', min: 0, max: 5, digits: 0 },
      { key: 'fearRadius', label: 'Fear radius', hint: 'Birds flee a hawk, or your hunting pointer, this close (in 3D the pointer reaches a little less far)', min: 0.05, max: 1.2, digits: 2 },
    ],
  },
  { tab: 'Scene', title: 'View', first: ['mode'], controls: [] },
  {
    tab: 'Scene',
    title: '3D scene',
    only3d: true,
    first: ['landscape', 'season', 'clouds', 'wind', 'detail'],
    controls: [
      { key: 'cameraSpin', label: 'Spin', hint: 'How fast the camera circles the flock, in degrees per second; 0 holds it still. Moving the camera yourself stops it.', min: 0, max: 20, digits: 1 },
    ],
  },
  { tab: 'Scene', title: 'Sky', first: ['sky'], controls: [] },
  {
    tab: 'Scene',
    title: 'Sound',
    controls: [
      { key: 'birdVolume', label: 'Bird calls', hint: 'How loud the birds are; turn the sound on with the speaker above, or M', min: 0, max: 100, digits: 0 },
      { key: 'windVolume', label: 'Wind', hint: 'How loud the gusts of wind are', min: 0, max: 100, digits: 0 },
    ],
  },
];

const TAB_KEY = 'flocksim.panel-tab'; // the page last open

const STEPS = 1000; // slider resolution

export interface PanelHandlers {
  onChange(key: Key): void;
  onRestart(): void;
  onReset(): void;
  onPause(paused: boolean): void;
  onAbout(): void;
  onSound(): void;
}

export interface Panel {
  refresh(): void; // show the current settings
  setStats(text: string): void;
  showHour(hour: number): void; // the time the sky is showing, while it follows the clock
  showDetail(level: number): void; // the detail Auto has picked, 1 to 3 (DETAILS)
  togglePause(): void;
  toggleOpen(): void;
  showSound(on: boolean): void;
}

export function createPanel(settings: FlockSettings, handlers: PanelHandlers): Panel {
  // Folded away at first, so the flock has the whole screen; Settings (or S) opens it.
  const root = el('aside', { id: 'panel', className: 'closed' });
  const header = el('div', { className: 'panel-header' });
  const toggle = el('button', { className: 'panel-toggle', title: 'Show or hide the settings (S)' });
  toggle.textContent = 'Settings';
  const stats = el('span', { className: 'panel-stats' });
  // About lives up here, so it is there with the controls folded away too.
  const info = button('i', 'About FlockSim, and the keys (I)', handlers.onAbout);
  info.className = 'panel-about';
  info.setAttribute('aria-label', 'About FlockSim');
  // Sound too: a speaker, struck through while off.
  const sound = button('', 'Sound on or off (M)', handlers.onSound);
  sound.className = 'panel-sound';
  // The other games, tucked away: Falcon 3D has its own button on the sky.
  const games = el('details', { className: 'panel-games' });
  const gamesLabel = el('summary', {});
  gamesLabel.textContent = 'More';
  gamesLabel.title = 'Other games and experiments';
  const gamesMenu = el('nav', { className: 'panel-games-menu' });
  const gamesHead = el('span', { className: 'panel-games-head' });
  gamesHead.textContent = 'Other games & experiments';
  gamesMenu.append(gamesHead);
  for (const [href, name, note] of [
    ['herding.html', 'Herding', '2D: drive the flock into the ring'],
    ['falcon.html', 'Falcon', '2D: be the bird of prey'],
    ['migration-leader.html', 'Migration: Lead bird', 'prototype'],
    ['migration-swarm.html', 'Migration: Swarm', 'prototype'],
    ['migration-shape.html', 'Migration: Shape', 'prototype'],
  ]) {
    const link = el('a', { href });
    link.append(name, el('small', {}));
    link.lastChild!.textContent = note;
    gamesMenu.append(link);
  }
  games.append(gamesLabel, gamesMenu);
  // Closes again on a click anywhere else.
  document.addEventListener('pointerdown', (e) => {
    if (games.open && !games.contains(e.target as Node)) games.open = false;
  });
  header.append(toggle, stats, games, sound, info);

  const body = el('div', { className: 'panel-body' });
  // The tabs, and a page for each.
  const tabBar = el('div', { className: 'panel-tabs' });
  tabBar.setAttribute('role', 'tablist');
  const pagesBox = el('div', { className: 'panel-pages' });
  const tabs = new Map<Tab, { tab: HTMLButtonElement; page: HTMLDivElement }>();
  for (const name of TABS) {
    const tab = el('button', { type: 'button', id: `panel-tab-${name}` });
    tab.textContent = name;
    tab.setAttribute('role', 'tab');
    const page = el('div', { className: 'panel-page', id: `panel-page-${name}` });
    page.setAttribute('role', 'tabpanel');
    page.setAttribute('aria-labelledby', tab.id);
    tab.setAttribute('aria-controls', page.id);
    tab.addEventListener('click', () => showTab(name));
    tabBar.append(tab);
    pagesBox.append(page);
    tabs.set(name, { tab, page });
  }
  // Left and right arrows move along the tabs, as in any tab list.
  tabBar.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const at = TABS.indexOf(current);
    const next = TABS[(at + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length];
    showTab(next);
    tabs.get(next)!.tab.focus();
  });
  let current: Tab = TABS[0];
  function showTab(name: Tab): void {
    current = name;
    for (const [n, { tab, page }] of tabs) {
      const on = n === name;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      page.hidden = !on;
    }
    try {
      localStorage.setItem(TAB_KEY, name);
    } catch {
      // Blocked storage: the panel opens on the first page next time.
    }
  }
  const mode = createModeControl(settings, handlers);
  const landscape = createLandscapeControl(settings, handlers);
  const season = createSeasonControl(settings, handlers, () => clouds.refresh()); // (Rain is Snow in winter)
  const clouds = createCloudsControl(settings, handlers);
  const wind = createWindControl(settings, handlers);
  const detail = createDetailControl(settings, handlers);
  const colour = createColourControl(settings, handlers);
  const nearest = createStarlingControl('nearest', settings, handlers);
  const copyTurns = createStarlingControl('copyTurns', settings, handlers);
  const loose = createStarlingControl('loose', settings, handlers);
  const level = createStarlingControl('level', settings, handlers);
  const waver = createStarlingControl('waver', settings, handlers);
  const arcs = createStarlingControl('arcs', settings, handlers);
  const roost = createStarlingControl('roost', settings, handlers);
  const sight = createStarlingControl('sight', settings, handlers);
  // A new time of day can bring a new bird colour, which the swatch shows.
  const sky = createSkyControls(settings, {
    ...handlers,
    onChange(key) {
      colour.refresh();
      handlers.onChange(key);
    },
  });
  const rows = new Map<Key, { input: HTMLInputElement; output: HTMLOutputElement; control: Control }>();
  const only3d: HTMLFieldSetElement[] = [];

  for (const group of GROUPS) {
    const fieldset = el('fieldset');
    const legend = el('legend');
    legend.textContent = group.title;
    fieldset.append(legend);
    const extras = { mode: mode.row, landscape: landscape.row, season: season.row, clouds: clouds.row, wind: wind.row, detail: detail.row, colour: colour.row, nearest: nearest.row, copyTurns: copyTurns.row, loose: loose.row, level: level.row, waver: waver.row, arcs: arcs.row, roost: roost.row, sight: sight.row } as const;
    for (const extra of group.first ?? []) {
      if (extra === 'sky') sky.mount(fieldset);
      else fieldset.append(extras[extra]);
    }
    for (const control of group.controls) {
      const label = el('label', { title: control.hint });
      const name = el('span');
      name.textContent = control.label;
      const input = el('input', { type: 'range', min: '0', max: String(STEPS), step: '1' });
      input.setAttribute('aria-label', control.label);
      const output = el('output');
      label.append(name, input, output);
      fieldset.append(label);
      rows.set(control.key, { input, output, control });

      const show = () => (output.textContent = format(fromSlider(control, +input.value), control));
      const apply = () => {
        settings[control.key] = round(fromSlider(control, +input.value), control);
        keepSpeedsOrdered(control.key);
        show();
        handlers.onChange(control.key);
      };
      if (control.onRelease) {
        input.addEventListener('input', show);
        input.addEventListener('change', apply);
      } else {
        input.addEventListener('input', apply);
      }
    }
    if (group.only3d) only3d.push(fieldset);
    tabs.get(group.tab)!.page.append(fieldset);
  }
  // The Controls tab: the options and the list of keys and gestures.
  const controls = createControlsPage('watch');
  tabs.get('Controls')!.page.append(controls.root);

  let saved: string | null = null;
  try {
    saved = localStorage.getItem(TAB_KEY);
  } catch {
    // Blocked storage: start on the first page.
  }
  if (saved === 'Sound') saved = 'Scene'; // the sound's page, before it joined the scene's
  showTab(TABS.find((t) => t === saved) ?? TABS[0]);

  const buttons = el('div', { className: 'panel-buttons' });
  const pause = button('Pause', 'Pause or resume (Space)', () => panel.togglePause());
  buttons.append(
    pause,
    button('Restart', 'Start the birds again (R)', handlers.onRestart),
    button('Defaults', 'Put every setting back to its default, the controls\' options too', () => {
      resetControlOptions();
      controls.refresh();
      handlers.onReset();
    }),
  );
  body.append(tabBar, pagesBox, buttons);
  root.append(header, body);
  document.body.append(root);

  let paused = false;
  toggle.addEventListener('click', () => panel.toggleOpen());

  // Min speed above max speed would leave no valid speed: move the other one along.
  function keepSpeedsOrdered(key: Key): void {
    if (key === 'minSpeed' && settings.maxSpeed < settings.minSpeed) settings.maxSpeed = settings.minSpeed;
    if (key === 'maxSpeed' && settings.minSpeed > settings.maxSpeed) settings.minSpeed = settings.maxSpeed;
    if (key === 'minSpeed' || key === 'maxSpeed') panel.refresh();
  }

  const panel: Panel = {
    refresh() {
      sky.refresh();
      mode.refresh();
      landscape.refresh();
      season.refresh();
      clouds.refresh();
      wind.refresh();
      detail.refresh();
      colour.refresh();
      nearest.refresh();
      copyTurns.refresh();
      loose.refresh();
      level.refresh();
      waver.refresh();
      arcs.refresh();
      roost.refresh();
      sight.refresh();
      for (const fieldset of only3d) fieldset.hidden = settings.mode !== 1;
      for (const { input, output, control } of rows.values()) {
        input.value = String(toSlider(control, settings[control.key]));
        output.textContent = format(settings[control.key], control);
      }
    },
    showDetail(level) {
      detail.show(level);
    },
    showHour(hour) {
      sky.showHour(hour);
      colour.showSwatch();
    },
    setStats(text) {
      stats.textContent = text;
    },
    togglePause() {
      paused = !paused;
      pause.textContent = paused ? 'Resume' : 'Pause';
      handlers.onPause(paused);
    },
    toggleOpen() {
      root.classList.toggle('closed');
    },
    showSound(on) {
      sound.innerHTML = speaker(on);
      sound.setAttribute('aria-label', on ? 'Sound on' : 'Sound off');
      sound.setAttribute('aria-pressed', String(on));
    },
  };
  panel.refresh();
  return panel;
}

// 2D (the sky seen from below) or 3D (a flock in a box, seen by an orbiting camera).
function createModeControl(settings: FlockSettings, handlers: PanelHandlers) {
  const row = el('label', { title: 'Flat sky or a flock in space' });
  row.classList.add('wide');
  const name = el('span');
  name.textContent = 'Mode';
  const menu = el('select');
  menu.setAttribute('aria-label', 'Mode');
  for (const [value, text] of [
    ['0', '2D, from below'],
    ['1', '3D, orbit camera'],
  ]) {
    const o = el('option', { value });
    o.textContent = text;
    menu.append(o);
  }
  row.append(name, menu);
  menu.addEventListener('change', () => {
    settings.mode = +menu.value;
    handlers.onChange('mode');
  });
  return {
    row,
    refresh() {
      menu.value = String(settings.mode);
    },
  };
}

// What lies round the horizon in 3D.
function createSeasonControl(settings: FlockSettings, handlers: PanelHandlers, changed: () => void) {
  const row = el('label', { title: 'The season over the hills and mountains: the leaves, the fields, the snow, the mist and how high the sun climbs (Y)' });
  row.classList.add('wide');
  const name = el('span');
  name.textContent = 'Season';
  const menu = el('select');
  menu.setAttribute('aria-label', 'Season');
  SEASON_MENU.forEach((i) => {
    const o = el('option', { value: String(i), disabled: !seasonDrawn(i) });
    o.textContent = seasonDrawn(i) ? SEASONS[i] : `${SEASONS[i]} (not yet)`;
    menu.append(o);
  });
  row.append(name, menu);
  menu.addEventListener('change', () => {
    settings.season = +menu.value;
    changed();
    handlers.onChange('season');
  });
  return {
    row,
    refresh() {
      menu.value = String(settings.season);
    },
  };
}

function createLandscapeControl(settings: FlockSettings, handlers: PanelHandlers) {
  const row = el('label', { title: 'What lies round the horizon (L)' });
  row.classList.add('wide');
  const name = el('span');
  name.textContent = 'Landscape';
  const menu = el('select');
  menu.setAttribute('aria-label', 'Landscape');
  OFFERED_LANDSCAPES.forEach((i) => {
    const o = el('option', { value: String(i) });
    o.textContent = LANDSCAPES[i];
    menu.append(o);
  });
  row.append(name, menu);
  menu.addEventListener('change', () => {
    settings.landscape = +menu.value;
    handlers.onChange('landscape');
  });
  return {
    row,
    refresh() {
      menu.value = String(settings.landscape);
    },
  };
}

// The choices only starlings have, each between the plain rule and one closer
// to what real ones do.
const STARLING_CHOICES = {
  nearest: {
    name: 'Follows',
    label: 'Whom a starling follows',
    options: ['All in view', 'Nearest seven'],
    title: 'Whom a starling lines up with and draws toward: every bird within its view radius, or, as real starlings do, only its nearest seven, even those further off',
  },
  copyTurns: {
    name: 'Copies',
    label: 'What a starling copies',
    options: ['Headings', 'Headings and turns', 'Turns, with momentum'],
    title: 'What a starling takes from those it follows: which way they fly, or also how they are turning; or, with momentum, they change how fast it turns instead of where it heads, and it goes on turning by itself, so that a turn sweeps through the whole flock as in real ones',
  },
  waver: {
    name: 'Flies',
    label: 'How steadily a starling flies',
    options: ['Steadily', 'Wavering'],
    title: 'How a starling flies: steadily, or wavering a little to either side and now and then veering off, which can start a turn',
  },
  arcs: {
    name: 'Turns',
    label: 'How sharply a starling turns',
    options: ['On the spot', 'In arcs'],
    title: 'How a starling turns: as sharply as it likes, or in an arc, as a real one must',
  },
  loose: {
    name: 'Spacing',
    label: 'How evenly starlings are spaced',
    options: ['Even', 'Loose'],
    only3d: true,
    title: 'How far starlings keep from each other: the same all round, so that they settle into rows; or more on one side, which changes as they fly, so that they are spread unevenly',
  },
  level: {
    name: 'Height',
    label: 'How starlings keep their height',
    options: ['Any', 'Level with others'],
    only3d: true,
    title: 'Whether a starling keeps to the height of those it follows, as climbing and diving cost real ones more than turning aside. With turns that have momentum, the flock then spreads out into a wide, flat sheet',
  },
  roost: {
    name: 'Stays',
    label: 'Where starlings stay',
    options: ['Anywhere', 'Over the roost'],
    title: 'Where starlings fly: anywhere, or, as real ones do at dusk, over the place where they will sleep. Those that leave it are drawn gently back',
  },
  sight: {
    name: 'Strays',
    label: 'What stray starlings do',
    options: ['Fly on', 'Join the largest flock'],
    title: 'What a starling does that is alone, in a small group or at the edge of a flock: it flies on, or heads for the largest mass of birds it sees',
  },
} as const;
type StarlingChoice = keyof typeof STARLING_CHOICES;

function createStarlingControl(key: StarlingChoice, settings: FlockSettings, handlers: PanelHandlers) {
  const choice = STARLING_CHOICES[key];
  const row = el('label', { title: choice.title });
  row.classList.add('wide');
  const name = el('span');
  name.textContent = choice.name;
  const menu = el('select');
  menu.setAttribute('aria-label', choice.label);
  choice.options.forEach((text, i) => {
    const o = el('option', { value: String(i) });
    o.textContent = text;
    menu.append(o);
  });
  row.append(name, menu);
  menu.addEventListener('change', () => {
    settings[key] = +menu.value;
    handlers.onChange(key);
  });
  return {
    row,
    refresh() {
      menu.value = String(settings[key]);
      const starling = BIRD_COLOURS.find((b) => b.name === 'Starling')?.colour;
      const fits = !('only3d' in choice) || settings.mode === 1;
      row.style.display = settings.birdColour === starling && fits ? '' : 'none';
    },
  };
}

// How much of the ground near a low eye is drawn in 3D, and how finely.
function createDetailControl(settings: FlockSettings, handlers: PanelHandlers) {
  const row = el('label', { title: 'How finely the ground is drawn close by, following a bird of prey over Hills or Mountains (D). Low keeps it flat; High asks most of the graphics card; Auto picks as the frame rate allows' });
  row.classList.add('wide');
  const name = el('span');
  name.textContent = 'Detail';
  const menu = el('select');
  menu.setAttribute('aria-label', 'Detail');
  const options = DETAILS.map((text, i) => {
    const o = el('option', { value: String(i) });
    o.textContent = text;
    menu.append(o);
    return o;
  });
  row.append(name, menu);
  menu.addEventListener('change', () => {
    settings.detail = +menu.value;
    handlers.onChange('detail');
  });
  let shown = 0;
  return {
    row,
    refresh() {
      menu.value = String(settings.detail);
    },
    show(level: number) {
      if (level === shown) return;
      shown = level;
      options[0].textContent = `Auto (${DETAILS[level]})`;
    },
  };
}

// How cloudy the 3D sky is.
function createCloudsControl(settings: FlockSettings, handlers: PanelHandlers) {
  const row = el('label', { title: 'A clear sky, a few clouds, many, overcast, rain (in winter, snow), or a storm; the more cloud, the more wind (W)' });
  row.classList.add('wide');
  const name = el('span');
  name.textContent = 'Clouds';
  const menu = el('select');
  menu.setAttribute('aria-label', 'Clouds');
  CLOUD_ORDER.forEach((i) => {
    const o = el('option', { value: String(i) });
    menu.append(o);
  });
  row.append(name, menu);
  menu.addEventListener('change', () => {
    settings.clouds = +menu.value;
    handlers.onChange('clouds');
  });
  return {
    row,
    refresh() {
      const winter = winterIn(settings.season) > 0.5;
      CLOUD_ORDER.forEach((c, n) => {
        menu.options[n].textContent = cloudsName(c, winter);
      });
      menu.value = String(settings.clouds);
    },
  };
}

// How hard the 3D wind blows: as the weather has it, or as chosen.
function createWindControl(settings: FlockSettings, handlers: PanelHandlers) {
  const row = el('label', { title: 'How hard the wind blows: as the weather has it, or calm, a breeze, windy or a gale under any sky. It carries the birds, races the clouds and slants the rain' });
  row.classList.add('wide');
  const name = el('span');
  name.textContent = 'Wind';
  const menu = el('select');
  menu.setAttribute('aria-label', 'Wind');
  WINDS.forEach((w, i) => {
    const o = el('option', { value: String(i) });
    o.textContent = w;
    menu.append(o);
  });
  row.append(name, menu);
  menu.addEventListener('change', () => {
    settings.wind = +menu.value;
    handlers.onChange('wind');
  });
  return {
    row,
    refresh() {
      menu.value = String(settings.wind);
    },
  };
}

// Real birds that flock, for the Kind menu (each drawn in its own
// shape and plumage: see species-mesh.ts).
export { BIRD_COLOURS };

// The kind of bird: a plain one in the colour that goes with the sky (dark by
// day, pale at night), or one of a few real birds, each drawn in its own
// shape, plumage and size. The swatch shows its colour.
function createColourControl(settings: FlockSettings, handlers: PanelHandlers) {
  const SKY = 'sky';
  const row = el('label', { title: 'A plain bird in the colour that goes with the sky, or a real kind of bird, in its own shape, plumage and size, flocking and flying as it does; its Rules and speeds are kept for each kind (B)' });
  row.classList.add('wide');
  const name = el('span');
  name.textContent = 'Kind';
  const controls = el('div', { className: 'colour-controls' });
  const menu = el('select');
  menu.setAttribute('aria-label', 'Kind of bird');
  const option = (value: string, text: string) => {
    const o = el('option', { value });
    o.textContent = text;
    menu.append(o);
    return o;
  };
  option(SKY, 'Plain, sky colour');
  for (const { name, colour, hidden } of BIRD_COLOURS) if (!hidden) option(String(colour), name);
  // A colour saved from before there was this list keeps its own entry.
  const own = option('', 'Plain, your colour');
  const swatch = el('span', { className: 'colour-swatch' });
  swatch.setAttribute('aria-hidden', 'true');
  controls.append(menu, swatch);
  row.append(name, controls);

  menu.addEventListener('change', () => {
    settings.birdColour = menu.value === SKY ? -1 : Number(menu.value);
    refresh();
    handlers.onChange('birdColour');
  });

  function refresh(): void {
    const listed = BIRD_COLOURS.some(({ colour }) => colour === settings.birdColour);
    own.hidden = settings.birdColour < 0 || listed;
    own.value = String(settings.birdColour);
    menu.value = settings.birdColour >= 0 ? String(settings.birdColour) : SKY;
    showSwatch();
  }

  // Only the swatch: this runs twice a second while the sky follows the
  // clock, and touching the menu or its options while it is open can make
  // the browser drop the choice being clicked.
  function showSwatch(): void {
    if (settings.birdColour >= 0) {
      swatch.style.background = '#' + settings.birdColour.toString(16).padStart(6, '0');
    } else {
      const hour = settings.followClock ? clockHour() : settings.hour;
      swatch.style.background = rgbToHex(skyAt(hour).bird);
    }
  }

  return { row, refresh, showSwatch };
}

// The sky menu (Clock or a named time) and a time-of-day slider. Choosing a
// named time or moving the slider stops following the clock.
function createSkyControls(settings: FlockSettings, handlers: PanelHandlers) {
  const CLOCK = 'clock';
  const CUSTOM = 'custom';
  const HOUR_STEPS = 24 * 4; // quarter hours

  const menuRow = el('label', { title: 'Follow your local time, or pick a time of day (T)' });
  const menuName = el('span');
  menuName.textContent = 'Sky';
  const menu = el('select');
  menu.setAttribute('aria-label', 'Sky');
  const option = (value: string, text: string) => {
    const o = el('option', { value });
    o.textContent = text;
    menu.append(o);
  };
  option(CLOCK, 'Clock');
  for (const preset of PRESETS) option(preset.name, preset.name);
  option(CUSTOM, 'Custom');
  menuRow.append(menuName, menu);
  menuRow.classList.add('wide');

  const timeRow = el('label', { title: 'Time of day the sky shows' });
  const timeName = el('span');
  timeName.textContent = 'Time';
  const time = el('input', { type: 'range', min: '0', max: String(HOUR_STEPS), step: '1' });
  time.setAttribute('aria-label', 'Time');
  const timeOut = el('output');
  timeRow.append(timeName, time, timeOut);

  const changed = (key: Key) => handlers.onChange(key);
  menu.addEventListener('change', () => {
    if (menu.value === CLOCK) {
      settings.followClock = 1;
    } else if (menu.value !== CUSTOM) {
      settings.followClock = 0;
      settings.hour = PRESETS.find((p) => p.name === menu.value)!.hour;
    } else {
      settings.followClock = 0;
    }
    refresh();
    changed('followClock');
  });
  time.addEventListener('input', () => {
    settings.followClock = 0;
    settings.hour = (+time.value / HOUR_STEPS) * 24;
    refresh();
    changed('hour');
  });

  function showHour(hour: number): void {
    time.value = String(Math.round((hour / 24) * HOUR_STEPS) % (HOUR_STEPS + 1));
    timeOut.textContent = formatHour(hour);
  }

  function refresh(): void {
    if (settings.followClock) {
      menu.value = CLOCK;
      showHour(clockHour());
    } else {
      menu.value = PRESETS.find((p) => p.hour === settings.hour)?.name ?? CUSTOM;
      showHour(settings.hour);
    }
  }

  return {
    mount(fieldset: HTMLFieldSetElement) {
      fieldset.append(menuRow, timeRow);
    },
    refresh,
    showHour,
  };
}

function fromSlider(c: Control, t: number): number {
  const f = t / STEPS;
  return c.log ? c.min * Math.pow(c.max / c.min, f) : c.min + (c.max - c.min) * f;
}

function toSlider(c: Control, v: number): number {
  const clamped = Math.min(c.max, Math.max(c.min, v));
  const f = c.log ? Math.log(clamped / c.min) / Math.log(c.max / c.min) : (clamped - c.min) / (c.max - c.min);
  return Math.round(f * STEPS);
}

function round(v: number, c: Control): number {
  if (c.key === 'count') {
    // Round bird counts to two significant figures: 12,000 rather than 12,184.
    const unit = Math.pow(10, Math.max(0, Math.floor(Math.log10(v)) - 1));
    return Math.round(v / unit) * unit;
  }
  return +v.toFixed(c.digits);
}

function format(v: number, c: Control): string {
  return c.key === 'count' ? round(v, c).toLocaleString('en-US') : v.toFixed(c.digits);
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
): HTMLElementTagNameMap[K] {
  return Object.assign(document.createElement(tag), props);
}

function speaker(on: boolean): string {
  const waves = on
    ? '<path d="M10.5 5.5a3.5 3.5 0 0 1 0 5M12.5 3.5a6.5 6.5 0 0 1 0 9" />'
    : '<path d="M10.5 5.5l4 5M14.5 5.5l-4 5" />';
  return `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2 6h2.5L8 3v10L4.5 10H2z" fill="currentColor" />${waves}</svg>`;
}

function button(text: string, title: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', { type: 'button', title });
  b.textContent = text;
  b.addEventListener('click', onClick);
  return b;
}

// Reads saved settings, keeping only known keys with usable numbers.
export function loadSettings(defaults: FlockSettings, storageKey: string): FlockSettings {
  const settings = { ...defaults };
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}') as Record<string, unknown>;
    for (const key of Object.keys(defaults) as Key[]) {
      const value = saved[key];
      if (typeof value === 'number' && Number.isFinite(value)) settings[key] = value;
    }
  } catch {
    // Unreadable or blocked storage: start from the defaults.
  }
  return settings;
}

export function saveSettings(settings: FlockSettings, storageKey: string): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(settings));
  } catch {
    // Storage may be full or blocked; the settings still apply for this visit.
  }
}
