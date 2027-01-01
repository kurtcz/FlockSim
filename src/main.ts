import './style.css';
import { bakeAhead, prepareGpu, whenDrawn } from './loader';
import { LandWait } from './waiting';
import { DETAILS, Flock, KIND_KEYS, LANDSCAPES, MODE_2D, OFFERED_LANDSCAPES, offeredLandscape, MODE_3D, MODE_KEYS, defaultSettings, defaultsFor, kindDefaults } from './flock';
import { OrbitCamera } from './camera';
import { WheelKind, controlOptions, dragSign } from './controls';
import { RaptorCameras } from './raptor-camera';
import { BIRD_COLOURS, createPanel, loadSettings, saveSettings } from './panel';
import { speciesOf } from './species-mesh';
import { PRESETS, clockHour, cloudsName, nextClouds, rgbFromNumber, skyAt, underClouds } from './sky';
import { SEASONS, autumnIn, nextSeason, springIn, winterIn } from './season';
import { createAbout } from './about';
import { FlockSound } from './sound';

const STORAGE_KEY = 'flocksim.settings';
const CAMERA_HINT_KEY = 'flocksim.cameraHint'; // set once Tab has changed the camera
// Seconds a new flock flies unseen before it is shown, to gather into flocks.
const WARM_UP = 18;
// Each mode keeps its own flock settings while the other one is showing.
const profileKey = (mode: number) => `flocksim.profile.${mode}`;
// And within a mode, each kind of bird keeps its own flocking (KIND_KEYS):
// the plain bird, in the sky's colour or the user's own, is one kind.
const kindName = (colour: number) => BIRD_COLOURS.find((b) => b.colour === colour)?.name;
const kindKey = (mode: number, name: string | undefined) => `flocksim.kind.${mode}.${name ?? 'Plain'}`;
const kept = (key: string) => {
  try {
    return localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
};

function showMessage(text: string): void {
  const el = document.getElementById('message')!;
  el.textContent = text;
  el.hidden = false;
}

async function start(): Promise<void> {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const saved = loadSettings(defaultsFor(defaultSettings.mode), STORAGE_KEY);
  const settings = loadSettings(defaultsFor(saved.mode), STORAGE_KEY);
  settings.landscape = offeredLandscape(settings.landscape);
  // The trees take a while to bake: begun now, they are ready about when the shaders are.
  if (settings.mode === MODE_3D) bakeAhead(settings.season);

  const gpu = await prepareGpu(canvas, settings.mode === MODE_3D ? settings.landscape : -1);
  gpu.device.lost.then((info) => showMessage(`The GPU device was lost: ${info.message}`));

  // The kind whose flocking the settings hold (the Kind menu changes
  // birdColour before it says so).
  let kindColour = settings.birdColour;
  const pick = (from: typeof settings) => Object.fromEntries(KIND_KEYS.map((k) => [k, from[k]])) as unknown as typeof settings;
  // Puts the flocking of the kind being left aside.
  const keepKind = () => saveSettings(pick(settings), kindKey(settings.mode, kindName(kindColour)));
  // Brings back the chosen kind's flocking, as it was last left, or its own defaults.
  const takeKind = () => {
    kindColour = settings.birdColour;
    const name = kindName(kindColour);
    const own = { ...defaultsFor(settings.mode), ...kindDefaults(settings.mode, name) };
    Object.assign(settings, pick(loadSettings(own, kindKey(settings.mode, name))));
  };
  // Settings saved before each kind kept its own: a real bird with the plain
  // bird's untouched flocking takes its own; flocking set by hand stays.
  {
    const plain = defaultsFor(settings.mode);
    if (kept(kindKey(settings.mode, kindName(kindColour))) || KIND_KEYS.every((k) => settings[k] === plain[k])) takeKind();
  }
  let flock = new Flock(gpu, settings);
  // Personal space is as set at the mode's default bird size, and grows and
  // shrinks with the Bird size slider.
  flock.sizeReference = defaultsFor(settings.mode).birdSize;
  flock.growsWorld = true;
  flock.warmUp(WARM_UP);
  let paused = false;
  let toastTimer = 0;
  const toast = document.createElement('div');
  toast.id = 'toast';
  document.body.append(toast);
  const showToast = (text: string, seconds = 1.5) => {
    toast.textContent = text;
    toast.classList.add('shown');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('shown'), seconds * 1000);
  };
  // Moving the camera by hand stops its spin; the panel shows that.
  // Following a bird of prey (see Tab), dragging neither turns it nor hunts.
  const camera = new OrbitCamera(
    canvas,
    () => flock.is3d && !cameras.following,
    () => {
      if (settings.cameraSpin === 0) return;
      settings.cameraSpin = 0;
      panel.refresh();
      saveSettings(settings, STORAGE_KEY);
    },
    // Held still, the pointer hunts the flock instead (see huntRay).
    (hunting) => canvas.classList.toggle('hunting', hunting),
  );
  const cameras = new RaptorCameras(camera);
  // A double-click or double-tap takes the view back where it started, and
  // sets it spinning again.
  camera.onHome = () => {
    camera.home();
    const spin = defaultsFor(settings.mode).cameraSpin;
    if (settings.cameraSpin === 0 && spin > 0) {
      settings.cameraSpin = spin;
      panel.refresh();
      saveSettings(settings, STORAGE_KEY);
    }
    showToast('View: back to the start');
  };
  // With a bird of prey, a drag turns the head to look about, or circles it (the
  // OrbitCamera, which turns the view of the whole flock, is idle then).
  {
    let at: { id: number; x: number; y: number } | null = null;
    canvas.addEventListener('pointerdown', (e) => {
      if (!flock.is3d || !cameras.following || at) return;
      canvas.setPointerCapture(e.pointerId);
      at = { id: e.pointerId, x: e.clientX, y: e.clientY };
      cameras.looking = true;
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!at || e.pointerId !== at.id) return;
      const k = dragSign();
      cameras.lookBy((e.clientX - at.x) * k.x, (e.clientY - at.y) * k.y);
      at.x = e.clientX;
      at.y = e.clientY;
    });
    for (const end of ['pointerup', 'pointercancel'] as const) {
      canvas.addEventListener(end, (e) => {
        if (!at || e.pointerId !== at.id) return;
        at = null;
        cameras.looking = false;
      });
    }
    // So does a trackpad's two-finger swipe, unless the Controls tab gives it something else.
    const wheelKind = new WheelKind();
    canvas.addEventListener('wheel', (e) => {
      if (!flock.is3d || !cameras.following) return;
      e.preventDefault();
      if (e.ctrlKey || !wheelKind.isTrackpad(e) || controlOptions.gestures.swipe !== 'turn') return;
      const k = dragSign();
      cameras.lookBy(-e.deltaX * k.x, -e.deltaY * k.y);
      cameras.lookUntil = performance.now() + 600;
    }, { passive: false });
  }
  // Tab and C, and on a phone, which has no keys, two buttons (see #cameras in
  // style.css): the bird of prey followed, and the angle on it.
  const birdButton = document.createElement('button');
  const angleButton = document.createElement('button');
  birdButton.type = angleButton.type = 'button';
  const cameraButtons = document.createElement('div');
  cameraButtons.id = 'cameras';
  cameraButtons.append(birdButton, angleButton);
  toast.before(cameraButtons); // (so that the style can lift the toast clear of them)
  const showCameraButtons = () => {
    cameraButtons.hidden = !flock.is3d || flock.predatorCount === 0;
    if (cameraButtons.hidden) return;
    angleButton.hidden = !cameras.following;
    const bird = cameras.following ? `Bird ${cameras.index} of ${flock.predatorCount}` : 'Follow a bird';
    if (birdButton.textContent !== bird) birdButton.textContent = bird;
    const angle = `Angle: ${cameras.angleName}`;
    if (angleButton.textContent !== angle) angleButton.textContent = angle;
  };
  const nextCamera = () => {
    clearTimeout(hintTimer);
    try {
      localStorage.setItem(CAMERA_HINT_KEY, '1');
    } catch {
      // private browsing
    }
    showToast(`Camera: ${cameras.next(flock)}`);
    canvas.classList.toggle('orbit', !cameras.following);
  };
  const nextAngle = () => {
    const name = cameras.nextAngle(flock);
    showToast(name ? `Camera: ${name}` : flock.predatorCount > 0 ? 'Press Tab to follow a bird of prey, then C for the angle' : 'No bird of prey to follow', name ? 1.5 : 3);
  };
  birdButton.addEventListener('click', nextCamera);
  angleButton.addEventListener('click', nextAngle);
  // Until Tab has been used, a 3D sky with a bird of prey in it says what it
  // does, after the flock has had a moment to itself (and not on a phone,
  // which has no Tab key).
  let hintTimer = 0;
  const hintCamera = () => {
    clearTimeout(hintTimer);
    if (localStorage.getItem(CAMERA_HINT_KEY) || matchMedia('(hover: none)').matches) return;
    hintTimer = window.setTimeout(() => {
      if (flock.is3d && flock.predatorCount > 0 && !cameras.following && !localStorage.getItem(CAMERA_HINT_KEY)) {
        showToast('Press Tab to follow a bird of prey', 5);
      }
    }, 5000);
  };
  hintCamera();

  const sound = new FlockSound();
  // The sound is of the bird whose colour the flock has.
  const soundBird = () => sound.setBird(BIRD_COLOURS.find(({ colour }) => colour === settings.birdColour)?.name);
  const soundVolumes = () => sound.setVolumes(settings.birdVolume, settings.windVolume);
  soundBird();
  soundVolumes();
  const listen = () => {
    flock.onHear = sound.on ? (h) => sound.hear(h) : null;
  };
  // The speaker shows what is heard: while the browser still holds sound
  // back, it shows off, and pressing it (or M) turns sound on.
  const toggleSound = () => {
    const on = sound.justStarted || !sound.playing;
    sound.setOn(on);
    listen();
    showToast(`Sound: ${on ? 'On' : 'Off'}`);
  };

  // A new flock, gathered first into flocks unless `warm` is false.
  const restart = (warm = true) => {
    flock.destroy();
    flock = new Flock(gpu, settings);
    flock.sizeReference = defaultsFor(settings.mode).birdSize;
    flock.growsWorld = true;
    if (warm) flock.warmUp(WARM_UP);
    listen();
    if (!flock.is3d) cameras.reset();
    canvas.classList.toggle('orbit', flock.is3d && !cameras.following);
    if (import.meta.env.DEV) Object.assign(window, { flock, camera });
  };
  canvas.classList.toggle('orbit', flock.is3d);

  // In 2D, holding the mouse button down (or a finger) makes the pointer a
  // bird of prey that the flock flees. In 3D the camera sees to it: there a
  // drag turns the camera, and a press held still hunts.
  const hunt = (e: PointerEvent) => {
    if (flock.is3d) return;
    if (!(e.buttons & 1)) {
      flock.cursor = null;
      canvas.classList.remove('hunting');
      return;
    }
    const r = canvas.getBoundingClientRect();
    const aspect = r.width / r.height;
    flock.cursor = [((e.clientX - r.left) / r.width * 2 - 1) * aspect, 1 - ((e.clientY - r.top) / r.height) * 2];
    canvas.classList.add('hunting');
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (!flock.is3d) canvas.setPointerCapture(e.pointerId);
    hunt(e);
  });
  canvas.addEventListener('pointermove', hunt);
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    canvas.addEventListener(end, () => {
      if (flock.is3d) return;
      flock.cursor = null;
      canvas.classList.remove('hunting');
    });
  }

  // Puts this mode's settings aside and brings back the other mode's.
  const setMode = (mode: number) => {
    if (mode === settings.mode) return;
    keepKind();
    const keep = (from: typeof settings) => Object.fromEntries(MODE_KEYS.map((k) => [k, from[k]]));
    saveSettings(keep(settings) as unknown as typeof settings, profileKey(settings.mode));
    Object.assign(settings, keep(loadSettings(defaultsFor(mode), profileKey(mode))), { mode });
    takeKind();
    panel.refresh();
    saveSettings(settings, STORAGE_KEY);
    restart();
    hintCamera();
  };

  // A new kind of bird flocks, flies and sounds as that kind does. It comes
  // in as a new flock, already gathered: the old one, spaced for the kind
  // before, could leave a kind that keeps closer too far apart to find one
  // another again.
  const changeKind = () => {
    if (kindName(settings.birdColour) !== kindName(kindColour)) {
      keepKind();
      takeKind();
      restart();
    }
    kindColour = settings.birdColour;
    panel.refresh();
    soundBird();
  };

  const about = createAbout();
  const panel = createPanel(settings, {
    onChange(key) {
      if (key === 'count') restart(false); // shown at once, while its slider moves
      if (key === 'mode') {
        const mode = settings.mode;
        settings.mode = flock.is3d ? MODE_3D : MODE_2D; // setMode compares with the old one
        setMode(mode);
        return;
      }
      if (key === 'birdColour') changeKind();
      if (key === 'birdVolume' || key === 'windVolume') soundVolumes();
      saveSettings(settings, STORAGE_KEY);
    },
    onRestart: () => restart(),
    onReset() {
      Object.assign(settings, defaultsFor(settings.mode));
      // Every kind's flocking goes back to its own defaults too.
      try {
        for (const name of [undefined, ...BIRD_COLOURS.map((b) => b.name)]) localStorage.removeItem(kindKey(settings.mode, name));
      } catch {
        // blocked storage: nothing was kept
      }
      kindColour = settings.birdColour;
      soundBird();
      soundVolumes();
      panel.refresh();
      saveSettings(settings, STORAGE_KEY);
      restart();
    },
    onPause(value) {
      paused = value;
      if (paused) sound.quiet();
    },
    onAbout: () => about.open(),
    onSound: toggleSound,
  });
  sound.onPlaying = () => panel.showSound(sound.playing);
  panel.showSound(sound.playing);
  // Sound left on last time waits for a click or a key.
  if (sound.on && !sound.playing) showToast('Click anywhere for sound', 4);
  listen();

  // In development, `flock.settings` can also be tuned from the console.
  if (import.meta.env.DEV) Object.assign(window, { flock, camera, sound });

  const VIEW_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-', '_', 'Home'];
  const viewKeys = new Set<string>();
  const inControl = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest('input, select, textarea, [role=tablist]');
  const holdView = () => {
    const k = (key: string) => (viewKeys.has(key) ? 1 : 0);
    const turn = k('ArrowLeft') - k('ArrowRight');
    const tilt = k('ArrowDown') - k('ArrowUp');
    const zoom = k('-') + k('_') - k('+') - k('=');
    camera.hold = { turn: cameras.following ? 0 : turn, tilt: cameras.following ? 0 : tilt, zoom: Math.sign(zoom) };
    cameras.hold = { turn: cameras.following ? turn : 0, tilt: cameras.following ? tilt : 0 };
  };
  addEventListener('keyup', (e) => {
    // Shift may come up first, so + can come up as =, and − as _ or the other way.
    const pair = ({ '+': '=', '=': '+', '-': '_', '_': '-' } as Record<string, string>)[e.key];
    if (viewKeys.delete(e.key) || (pair && viewKeys.delete(pair))) holdView();
  });
  addEventListener('blur', () => {
    viewKeys.clear();
    holdView();
  });

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || about.isOpen) return;
    // The arrows turn the 3D view (with a bird of prey, the head, or round it), + and −
    // come closer and stand back, and Home goes back to the first view; not
    // while a slider, a menu or the tabs have the keys.
    if (flock.is3d && !inControl(e.target) && VIEW_KEYS.includes(e.key)) {
      e.preventDefault();
      if (e.key === 'Home') camera.onHome();
      else viewKeys.add(e.key);
      holdView();
      return;
    }
    // Tab changes the camera (3D): the whole flock, then with each bird of prey.
    if (e.key === 'Tab' && !e.shiftKey) {
      if (!flock.is3d) return;
      e.preventDefault();
      nextCamera();
      return;
    }
    // Space on the Games menu opens it, as on any menu.
    if (e.key === ' ' && !(e.target instanceof HTMLElement && e.target.closest('summary'))) {
      e.preventDefault();
      panel.togglePause();
    } else if (e.key === 's' || e.key === 'S') {
      panel.toggleOpen();
    } else if (e.key === 'c' || e.key === 'C') { // the angle on the bird of prey followed
      if (flock.is3d) nextAngle();
    } else if (e.key === 'r' || e.key === 'R') {
      restart();
    } else if ('iIaA'.includes(e.key) && e.key.length === 1) { // I, as on its button; A still works too
      about.open();
    } else if (e.key === 'm' || e.key === 'M') {
      toggleSound();
    } else if (e.key === 'g' || e.key === 'G') {
      location.href = 'falcon3d.html';
    } else if (e.key === 'l' || e.key === 'L') {
      const at = OFFERED_LANDSCAPES.indexOf(settings.landscape);
      settings.landscape = OFFERED_LANDSCAPES[(at + 1) % OFFERED_LANDSCAPES.length];
      panel.refresh();
      saveSettings(settings, STORAGE_KEY);
      showToast(`Landscape: ${LANDSCAPES[settings.landscape]}`);
    } else if (e.key === 'y' || e.key === 'Y') { // the time of year, as T is the time of day
      settings.season = nextSeason(settings.season);
      panel.refresh();
      saveSettings(settings, STORAGE_KEY);
      showToast(`Season: ${SEASONS[settings.season]}`);
    } else if (e.key === 'd' || e.key === 'D') {
      settings.detail = (settings.detail + 1) % DETAILS.length;
      panel.refresh();
      saveSettings(settings, STORAGE_KEY);
      showToast(`Detail: ${DETAILS[settings.detail]}`);
    } else if (e.key === 'w' || e.key === 'W') {
      settings.clouds = nextClouds(settings.clouds);
      panel.refresh();
      saveSettings(settings, STORAGE_KEY);
      showToast(`Clouds: ${cloudsName(settings.clouds, winterIn(settings.season) > 0.5)}`);
    } else if (e.key === 'b' || e.key === 'B') {
      // The plain bird in the sky's colour, then each real bird in the
      // menu's order, then the plain bird again; a colour of the user's own
      // steps on to the first real bird.
      const at = BIRD_COLOURS.findIndex(({ colour }) => colour === settings.birdColour);
      const next = settings.birdColour < 0 ? 0 : at < 0 ? 0 : at + 1;
      settings.birdColour = BIRD_COLOURS[next] && !BIRD_COLOURS[next].hidden ? BIRD_COLOURS[next].colour : -1;
      changeKind();
      saveSettings(settings, STORAGE_KEY);
      showToast(`Kind: ${BIRD_COLOURS[next] && !BIRD_COLOURS[next].hidden ? BIRD_COLOURS[next].name : 'Plain, sky colour'}`);
    } else if (e.key === 't' || e.key === 'T') {
      // Clock, then each named sky in the menu's order, then Clock again; a
      // custom time steps on to the first named sky after it.
      const at = settings.followClock ? -1 : PRESETS.findIndex((p) => p.hour === settings.hour);
      const next = at >= 0 || settings.followClock
        ? at + 1
        : PRESETS.findIndex((p) => (p.hour || 24) > settings.hour);
      if (next < 0 || next >= PRESETS.length) {
        settings.followClock = 1;
      } else {
        settings.followClock = 0;
        settings.hour = PRESETS[next].hour;
      }
      panel.refresh();
      saveSettings(settings, STORAGE_KEY);
      showToast(`Sky: ${settings.followClock ? 'Clock' : PRESETS[next].name}`);
    }
  });

  const landWait = new LandWait(flock.is3d ? settings.landscape : -1);
  let last = performance.now();
  let frames = 0;
  let since = last;
  let treesAhead = -1; // the landscape whose other season's trees are baked ahead, or being so
  const tick = (now: number) => {
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    const hour = settings.followClock ? clockHour() : settings.hour;
    if (flock.is3d) camera.update(dt, settings.cameraSpin);
    camera.world = flock.worldScale;
    const view = flock.is3d ? cameras.view(paused ? 0 : dt, dt, flock) : camera;
    showCameraButtons();
    // Clouds are drawn in 3D only; in 2D the sky stays clear.
    const sky = underClouds(skyAt(hour, flock.is3d ? autumnIn(settings.season) : 0, flock.is3d ? springIn(settings.season) : 0, flock.is3d ? winterIn(settings.season) : 0), flock.is3d ? settings.clouds : 0, flock.is3d ? settings.wind : 0);
    // A real bird of the Kind menu keeps the sky's colour: its plumage gives way to it in the dark (fs_species).
    if (settings.birdColour >= 0 && speciesOf(settings.birdColour) < 0) sky.bird = rgbFromNumber(settings.birdColour);
    sound.setWeather(sky.wind, sky.rain * (1 - winterIn(settings.season)));
    const loading = !!document.querySelector('#loader:not(.done)');
    // (A landscape just chosen is begun only once its loading screen is drawn.)
    if (loading || landWait.look(flock, flock.is3d ? settings.landscape : -1, LANDSCAPES[settings.landscape])) flock.frame(paused ? 0 : dt, sky, view);

    frames++;
    if (now - since >= 500) {
      // All in place: the trees of the other half of the year next, so that winter comes, or goes, at once.
      // (Not on a phone, with less memory: some 75 MB.)
      if (treesAhead !== settings.landscape && !loading && flock.is3d && !flock.awaitsLand && !flock.awaitsTrees && !matchMedia('(pointer: coarse)').matches) {
        treesAhead = settings.landscape;
        void flock.treesAhead().catch(() => {});
      }
      const fps = Math.round((frames * 1000) / (now - since));
      if (settings.followClock) panel.showHour(hour);
      panel.setStats(`${flock.count.toLocaleString('en-US')} birds · ${fps} fps`);
      panel.showDetail(flock.detailLevel);
      frames = 0;
      since = now;
    }
    frame = document.hidden ? 0 : requestAnimationFrame(tick);
  };
  // Nothing runs while the page is hidden (another tab, a minimised window,
  // a phone with the app in the background): browsers only slow the frames
  // down there, some not even that, so the loop stops itself and starts again
  // when the page shows, without counting the time away.
  let frame = requestAnimationFrame(tick);
  whenDrawn(gpu, () => flock);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
    } else if (frame === 0) {
      last = since = performance.now();
      frames = 0;
      frame = requestAnimationFrame(tick);
    }
  });
}

start().catch((err: unknown) => showMessage(err instanceof Error ? err.message : String(err)));
