import './style.css';
import './herding.css';
import './falcon.css';
import { prepareGpu, whenDrawn } from './loader';
import { DETAILS, Flock, LANDSCAPES, MODE_3D, defaultsFor, kindSize, type Falcon, type FlockSettings } from './flock';
import { WheelKind, allowTilt, canTilt, createControlsPage, dragSign, falconOptions, resetFalconOptions } from './controls';
import { OrbitCamera, Rig, type Vec3 } from './camera';
import { Head } from './raptor-camera';
import { BIRD_COLOURS, loadSettings, saveSettings } from './panel';
import { speciesOf } from './species-mesh';
import { CLOUDS, CLOUD_ORDER, PRESETS, WINDS, clockHour, nextClouds, rgbFromNumber, skyAt, underClouds } from './sky';
import { FlockSound } from './sound';
import { Thermals } from './thermals';

// Falcon 3D: Falcon flown in three dimensions, over the sea, the hills and
// the mountains, from one sunset to the next.
// The arrows steer (left and right turn, up and down climb and sink) and
// Space dives: only a dive catches, and it lasts as long as there is height
// to spend on it, the steeper the faster. As in Falcon, a bird in the thick
// of the flock is safe: split one off first. Tab changes the camera: behind the
// falcon, through its eyes, or the landing page's view of the whole flock.
// As on the landing page, T changes the time of day and W the clouds.

interface Level {
  goal: number; // birds to catch
  seconds: number;
  birds: number;
  crowd: number; // the most neighbours a bird may have and still be caught
  stars: [number, number]; // seconds within which a round wins three stars, and two
  hour: number; // the sun sets at 19.6
  prey: Prey; // the birds it hunts: ones that live over its land (docs/ideas-world-and-predators.md)
  // Rivals hunting the same flock, flown by the GPU: falcons over the sea,
  // where hawks don't hunt, and hawks over land.
  rivals?: number;
  // Its eye for prey: how far off its heading (radians) and how far away a
  // bird it can catch is ringed, and how fast a dive turns to it (radians a second).
  aim: { cone: number; range: number; homing: number };
  jink: number; // how hard a bird about to be struck dodges (see flock.wgsl)
  // Over the hills the sun raises thermals, whatever sky the player looks at.
  land?: 'Hills' | 'Mountains';
  clouds?: number; // the sky it opens with (an index into CLOUDS), rather than the player's own
  wind?: number; // and its wind (an index into WINDS), likewise
  until?: number; // the hour it has become as the clock runs out: the light changes as it is flown
  gusts?: number; // how hard the wind throws the falcon about, 0 to 1
  heat?: number; // how many times as fast flapping to climb tires its wings
  airOnly?: boolean; // only rising air rests them
  // What `goal` counts: the birds caught if left out; else only those from a
  // high dive; the combo to reach; or the points to score.
  rule?: 'high' | 'combo' | 'points';
  tip?: string; // said on its briefing: what is new
  misses?: number; // how many dives at a ringed bird may catch nothing: one more loses
}

// The birds to hunt. Bigger birds fly faster and further apart in the flock's
// rules, by their size; here their speed is `pace` times a starling's instead,
// so that the falcon can catch them all. `together` is how closely they
// keep in step and to the flock's middle, beside a starling.
type Prey = 'Starling' | 'Rook' | 'Jackdaw' | 'Swift' | 'Pigeon' | 'Gull';
const PREY: Record<Prey, { one: string; many: string; pace: number; together: number }> = {
  Starling: { one: 'starling', many: 'starlings', pace: 1, together: 1 },
  Rook: { one: 'rook', many: 'rooks', pace: 0.85, together: 0.8 },
  Jackdaw: { one: 'jackdaw', many: 'jackdaws', pace: 0.95, together: 0.8 },
  Swift: { one: 'swift', many: 'swifts', pace: 1.05, together: 0.9 },
  Pigeon: { one: 'pigeon', many: 'pigeons', pace: 1, together: 0.9 },
  Gull: { one: 'gull', many: 'gulls', pace: 0.8, together: 0.7 },
};

// Free flight: no clock, goal or stars; the player picks the flock's size and
// how many rivals hunt it too, and hunts or just flies as they like.
const FREE_SIZES = [{ name: 'Small', birds: 1200 }, { name: 'Medium', birds: 2400 }, { name: 'Large', birds: 4000 }];
const FREE_RIVALS = ['None', 'One', 'Two'];
const FREE_LANDSCAPES = ['Sea', 'Hills', 'Mountains'];
// The birds to choose from over each: those that live there, the most at home first.
const FREE_PREY: Record<string, Prey[]> = {
  Sea: ['Starling', 'Gull'],
  Hills: ['Starling', 'Rook', 'Jackdaw', 'Pigeon'],
  Mountains: ['Swift', 'Jackdaw'],
};
const FREE_KEY = 'flocksim.falcon3d.free';
const freeChoice = (() => {
  try {
    const c = JSON.parse(localStorage.getItem(FREE_KEY) ?? '{}');
    return {
      size: FREE_SIZES[c.size] ? c.size : 1,
      hawks: FREE_RIVALS[c.hawks] ? c.hawks : 0,
      landscape: FREE_LANDSCAPES[c.landscape] ? c.landscape : 0,
      prey: typeof c.prey === 'string' ? c.prey as string : '',
    };
  } catch {
    return { size: 1, hawks: 0, landscape: 0, prey: '' };
  }
})();
// The bird chosen, if it lives over the land chosen; else the first that does.
const freePrey = (): Prey => {
  const here = FREE_PREY[FREE_LANDSCAPES[freeChoice.landscape]];
  return here.find((name) => name === freeChoice.prey) ?? here[0];
};
const freeLevel = (): Level => ({
  goal: 0, seconds: 0, birds: FREE_SIZES[freeChoice.size].birds, crowd: 4, stars: [0, 0], hour: 19.3,
  prey: freePrey(), rivals: freeChoice.hawks, aim: { cone: 0.22, range: 0.65, homing: 1.5 }, jink: 1.6,
});

const LEVELS: Level[] = [
  // Sunset at sea
  { goal: 4, seconds: 90, prey: 'Starling', birds: 1200, crowd: 5, stars: [35, 60], hour: 19.2, aim: { cone: 0.25, range: 0.7, homing: 1.7 }, jink: 1.5 },
  { goal: 5, seconds: 100, prey: 'Starling', birds: 1600, crowd: 5, stars: [45, 70], hour: 19.3, aim: { cone: 0.22, range: 0.65, homing: 1.6 }, jink: 1.6 },
  { goal: 6, seconds: 100, prey: 'Starling', birds: 2000, crowd: 4, stars: [50, 75], hour: 19.42, aim: { cone: 0.2, range: 0.6, homing: 1.5 }, jink: 1.7 },
  { goal: 6, seconds: 100, prey: 'Starling', birds: 2000, crowd: 4, stars: [50, 75], hour: 19.52, rivals: 1, aim: { cone: 0.18, range: 0.55, homing: 1.2 }, jink: 1.8 },
  { goal: 7, seconds: 120, prey: 'Starling', birds: 2400, crowd: 4, stars: [85, 110], hour: 19.68, rivals: 2, aim: { cone: 0.17, range: 0.55, homing: 1.1 }, jink: 1.8 },
  // Warm air
  { goal: 4, tip: 'Climbing tires you fast here. Circle in the rising specks to climb for free.', seconds: 140, prey: 'Starling', birds: 1600, crowd: 5, stars: [70, 105], hour: 12, land: 'Hills', clouds: 1, heat: 1.5, aim: { cone: 0.22, range: 0.65, homing: 1.6 }, jink: 1.6 },
  { goal: 5, seconds: 150, prey: 'Jackdaw', birds: 2000, crowd: 4, stars: [80, 115], hour: 13.5, land: 'Hills', clouds: 1, heat: 2, rivals: 1, aim: { cone: 0.2, range: 0.6, homing: 1.4 }, jink: 1.7 },
  { goal: 3, rule: 'high', seconds: 150, prey: 'Pigeon', birds: 2000, crowd: 4, stars: [85, 120], hour: 14.5, land: 'Hills', clouds: 1, heat: 1.5, aim: { cone: 0.2, range: 0.6, homing: 1.4 }, jink: 1.7 },
  { goal: 3, rule: 'combo', seconds: 150, prey: 'Starling', birds: 2200, crowd: 4, stars: [70, 110], hour: 14.8, land: 'Hills', clouds: 3, heat: 1.5, rivals: 1, aim: { cone: 0.2, range: 0.6, homing: 1.4 }, jink: 1.7 },
  { goal: 7, tip: 'Stamina comes back only in rising air.', seconds: 180, prey: 'Rook', birds: 2400, crowd: 4, stars: [125, 155], hour: 15.5, until: 17, land: 'Hills', clouds: 1, heat: 2, airOnly: true, rivals: 1, aim: { cone: 0.18, range: 0.55, homing: 1.2 }, jink: 1.8 },
  // The ridge
  { goal: 4, tip: 'The wind rises where it meets a slope: ride it up for free.', seconds: 140, prey: 'Swift', birds: 1600, crowd: 5, stars: [70, 105], hour: 7, until: 8, land: 'Mountains', clouds: 0, wind: 3, heat: 1.5, aim: { cone: 0.22, range: 0.65, homing: 1.6 }, jink: 1.6 },
  { goal: 900, rule: 'points', seconds: 150, prey: 'Swift', birds: 2000, crowd: 4, stars: [80, 115], hour: 8.5, land: 'Mountains', clouds: 1, wind: 3, heat: 1.5, aim: { cone: 0.2, range: 0.6, homing: 1.4 }, jink: 1.7 },
  { goal: 6, seconds: 150, prey: 'Swift', birds: 2200, crowd: 4, stars: [95, 125], hour: 10, land: 'Mountains', clouds: 3, wind: 3, heat: 2, rivals: 1, aim: { cone: 0.2, range: 0.6, homing: 1.4 }, jink: 1.7 },
  { goal: 4, misses: 5, seconds: 150, prey: 'Swift', birds: 2200, crowd: 4, stars: [80, 115], hour: 11.5, land: 'Mountains', clouds: 1, wind: 3, heat: 1.5, rivals: 1, aim: { cone: 0.2, range: 0.6, homing: 1.4 }, jink: 1.7 },
  { goal: 6, tip: 'Stamina comes back only in rising air.', seconds: 180, prey: 'Swift', birds: 2400, crowd: 4, stars: [125, 155], hour: 12.5, land: 'Mountains', clouds: 2, wind: 4, heat: 2, airOnly: true, rivals: 2, aim: { cone: 0.18, range: 0.55, homing: 1.2 }, jink: 1.8 },
  // The storm
  { goal: 5, tip: 'Gusts push you off your line: steer against them.', seconds: 110, prey: 'Starling', birds: 1800, crowd: 5, stars: [60, 85], hour: 14, clouds: 2, wind: 3, gusts: 0.5, aim: { cone: 0.22, range: 0.65, homing: 1.6 }, jink: 1.6 },
  { goal: 3, rule: 'combo', seconds: 130, prey: 'Starling', birds: 2000, crowd: 4, stars: [60, 95], hour: 15, clouds: 5, wind: 3, gusts: 0.5, aim: { cone: 0.22, range: 0.65, homing: 1.6 }, jink: 1.6 },
  { goal: 4, rule: 'high', seconds: 140, prey: 'Starling', birds: 2200, crowd: 4, stars: [75, 105], hour: 16, clouds: 5, wind: 3, gusts: 0.6, rivals: 1, aim: { cone: 0.22, range: 0.65, homing: 1.6 }, jink: 1.6 },
  { goal: 1500, rule: 'points', seconds: 130, prey: 'Starling', birds: 2200, crowd: 4, stars: [75, 105], hour: 16.5, clouds: 4, wind: 4, gusts: 1, rivals: 1, aim: { cone: 0.2, range: 0.6, homing: 1.4 }, jink: 1.7 },
  { goal: 8, seconds: 160, prey: 'Starling', birds: 2600, crowd: 4, stars: [115, 140], hour: 17.5, until: 19, clouds: 4, wind: 4, gusts: 1, rivals: 2, aim: { cone: 0.18, range: 0.55, homing: 1.2 }, jink: 1.8 },
  // Last light
  { goal: 5, tip: 'The rising specks fade with the sun. Then ride the wind up the slopes.', seconds: 140, prey: 'Jackdaw', birds: 2000, crowd: 4, stars: [80, 110], hour: 17.5, until: 19.3, land: 'Hills', clouds: 1, wind: 3, heat: 1.5, aim: { cone: 0.2, range: 0.6, homing: 1.4 }, jink: 1.7 },
  { goal: 5, misses: 5, seconds: 150, prey: 'Swift', birds: 2200, crowd: 4, stars: [90, 120], hour: 18.6, until: 19.8, land: 'Mountains', clouds: 1, wind: 3, heat: 1.5, rivals: 1, aim: { cone: 0.2, range: 0.6, homing: 1.4 }, jink: 1.7 },
  { goal: 4, rule: 'combo', seconds: 150, prey: 'Starling', birds: 2400, crowd: 4, stars: [80, 115], hour: 19.3, until: 20.3, clouds: 1, rivals: 1, aim: { cone: 0.2, range: 0.6, homing: 1.4 }, jink: 1.7 },
  { goal: 1600, rule: 'points', seconds: 160, prey: 'Rook', birds: 2400, crowd: 4, stars: [105, 135], hour: 19.6, until: 20.8, land: 'Hills', clouds: 0, wind: 3, heat: 1.5, rivals: 2, aim: { cone: 0.18, range: 0.55, homing: 1.2 }, jink: 1.8 },
  { goal: 12, tip: 'The last hunt: from sunset into the night.', seconds: 240, prey: 'Starling', birds: 4000, crowd: 4, stars: [165, 205], hour: 19, until: 22, clouds: 1, rivals: 2, aim: { cone: 0.18, range: 0.55, homing: 1.2 }, jink: 1.8 },
];

// The levels come in chapters, each bringing in one thing. A chapter is
// open from the start, or once the level `after` is won.
const CHAPTERS: { name: string; where: string; first: number; after?: number }[] = [
  { name: 'Sunset at sea', where: 'just off the coast', first: 0 },
  { name: 'Warm air', where: 'over the hills', first: 5 },
  { name: 'The ridge', where: 'in the mountains', first: 10 },
  { name: 'The storm', where: 'over a rough sea', first: 15, after: 12 },
  { name: 'Last light', where: 'as night falls', first: 20, after: 17 },
];
const chapterOf = (i: number) => CHAPTERS.filter((c) => c.first <= i).at(-1)!;

// The score. A catch soon after another builds a combo, which multiplies its
// points; one from a dive begun high above it earns more; and a bird only
// just missed keeps the combo going a little longer.
const POINTS = 100;
const HIGH_DIVE = 0.55; // world units the dive falls before it catches
const HIGH_POINTS = 50;
const CLOSE = 0.2; // how near a missed bird came
const CLOSE_POINTS = 25;
const CLOSE_KEEPS = 5; // seconds it adds
const TIME_POINTS = 5; // for each second left on the clock
const COMBO_TIME = 15; // seconds a combo waits for the next catch
const COMBO_TIME_LAND = 22; // where the way back up is longer
const COMBO_TIME_GOAL = 22; // over the sea, where the combo is the goal
const COMBO_MOST = 5;
const MISS_FALLS = 0.2; // world units a dive falls, at a ringed bird, to count as a miss
const WORD_COMES = 0.4; // seconds after a dive by which word of a catch has come
const GUST = 0.16; // world units a second the hardest gust carries the falcon

// The tutorial's flight: a smaller flock, and birds easier to aim at and catch.
const PRACTICE: Level = {
  goal: 1, seconds: 0, prey: 'Starling', birds: 1000, crowd: 6, stars: [0, 0], hour: 19.2, aim: { cone: 0.28, range: 0.8, homing: 1.9 }, jink: 1.2,
};
const PRAISE = 1.2; // seconds each lesson's tick shows before the next

// The flight, in world units (the flock's box is 3 wide and 2 tall) and
// seconds. The flock flies at 0.14 to 0.3, fleeing up to about 0.55.
// The player flies a hawk or a falcon, each in its own way. A hawk's broad
// wings turn it tightly and lift it well, but its dive is slower;
// a falcon's pointed ones make it fast, and fastest in a long, steep dive,
// but it turns wide and climbing slows it more.
type BirdKind = 'hawk' | 'falcon';
interface Flight {
  cruise: number; // speed, gliding level
  dive: number; // diving, before `drop`: reached from DIVE_SLOPE down
  drop: number; // how much faster a dive straight down would be
  turn: number; // radians a second, gliding
  diveTurn: number; // diving
  climb: number; // radians up or down the arrows tip it
  climbLoss: number; // how much of its speed climbing straight up would cost it
  // Its wings' strength: flapping to climb tires them, as it does a real
  // bird; flying level rests them slowly, gliding down or diving faster.
  climbTime: number; // seconds of its steepest climb that tire them out
  levelRest: number; // seconds flying level that rest them fully
  glideRest: number; // and gliding down or diving
}
const FLIGHTS: Record<BirdKind, Flight> = {
  hawk: { cruise: 0.38, dive: 0.78, drop: 0.4, turn: 2.2, diveTurn: 1.6, climb: 0.7, climbLoss: 0.22, climbTime: 7, levelRest: 14, glideRest: 6 },
  falcon: { cruise: 0.44, dive: 0.9, drop: 0.65, turn: 1.7, diveTurn: 1.1, climb: 0.55, climbLoss: 0.35, climbTime: 6, levelRest: 12, glideRest: 5 },
};
const BIRD_NAMES: Record<BirdKind, string> = { hawk: 'Hawk', falcon: 'Falcon' };
// What the briefing says of each.
const BIRD_WAYS: Record<BirdKind, string> = {
  hawk: 'Turns tightly and climbs well, but dives slower.',
  falcon: 'Dives the fastest, but turns wide and climbs slowly.',
};
// Each on the hunt, for its button: the hawk charging, its broad wings
// thrown up and its talons reaching ahead; the falcon in a dive, its pointed
// wings folded back. The falcon is drawn level, and tipped down to dive.
const BIRD_PICTURES: Record<BirdKind, { box: string; tip: string; path: string }> = {
  hawk: {
    box: '0 2 100 86',
    tip: '',
    path: 'M50 62C34 56 22 46 16 34L26 22C40 28 54 36 64 46zM23.3 27.2C18.8 19.6 15.4 11.5 17 6C19.6 8.4 24.2 17.2 28.7 24.8zM21.6 29.9C14.9 22.9 9.1 15.1 9 9C12.3 11 19.6 19.2 26.4 26.1zM20 32.2C12.1 26.6 5.1 20 4 14C7.6 15.4 16.1 22.1 24 27.8zM18.5 34.6C10.4 31.1 2.9 26.4 1 21C4.6 21.4 13.4 25.9 21.5 29.4zM19 37.8C11 36 3.5 32.9 1 28C4.3 27.7 13.1 30.3 21 32.2zM22.5 41.7C15.3 40.9 8.1 39.6 5 35C8.1 31.5 16.3 31.5 23.5 32.3zM27.3 45.7C20.5 46.1 13.7 46.1 10 42C12.3 38.1 19.9 36.7 26.7 36.3zM32.2 49.6C26.2 51.2 20.1 52.3 16 49C17.3 44.7 23.8 42 29.8 40.4zM37.7 54.4C32.5 56.4 27.1 58 23 55C23.6 50.7 29.1 47.6 34.3 45.6zM44 59.3C39.6 61.3 35 62.9 31 60C31.1 55.8 35.6 52.7 40 50.7zM56 46C55 34 60 26 66 19L76 26C77 34 75 41 71 47zM65 24.3C65 16.2 64.5 8.2 66 4C69.5 6.7 71 15.6 71 23.7zM67.1 23.4C69.4 15.6 71.3 7.6 74 4C76.5 7.6 75.3 16.7 72.9 24.6zM69.3 23.7C73.6 16.8 77.5 9.8 81 7C82.5 11.1 79 19.5 74.7 26.3zM70.8 25C76.6 19.9 82 14.5 86 13C86.4 17.3 81 24 75.2 29zM68.7 27.7C74.3 23.7 80.1 20.1 85 21C84.8 25.1 78.9 30.3 73.3 34.3zM68.2 32.4C73 30 78 28 82 30C81.6 33.8 76.6 37.2 71.8 39.6zM40 68C46 54 58 44 68 44C76 45 80 50 78 58C74 66 64 72 54 73C46 73 42 71 40 68zM64 46C70 41 78 40 82.5 42.5C85.5 44.2 87 46.5 87 49C89.5 51 90 54 88.2 57.5C87.4 55.6 86 55 84.3 55.4C82 58.5 78 61 72 62zM48.5 69.7C36.5 71.3 24.4 72.5 18 70C22.1 66.4 35.5 63.9 47.5 62.3zM49 70.6C36.2 74.2 23.3 77.4 16 76C20 71.8 34.2 67 47 63.4zM50.5 71.4C38.9 76.6 27.2 81.5 20 81C23.1 76.3 35.9 69.8 47.5 64.6zM52.2 71C43 77.8 33.6 84.3 27 85C28.7 80 38.6 71.8 47.8 65zM54.5 71.8C47.7 77.8 40.6 83.5 35 84C35.6 79.5 42.7 72.2 49.5 66.2zM62.2 60.5C70.2 64.5 78 69 80 75C75.2 77.1 65.8 73.5 57.8 69.5zM69.6 54.1C77.6 57.3 85.4 60.8 88 66C83.7 68 74.4 65.1 66.4 61.9zM76.7 72C82.2 70.2 87.8 69.4 91 71C89 71.8 82.7 73.2 77.3 75zM77.4 72C83.2 72.7 88.7 74.2 91 77C88.8 76.9 82.4 75.6 76.6 75zM78.1 72.5C81.9 75.3 85 78.8 85 82C83.5 81 79.7 77.4 75.9 74.5zM84.7 63C89.8 61.2 95 60.4 98 62C96.1 62.8 90.3 64.2 85.3 66zM85.4 63C91.2 63.7 96.7 65.2 99 68C96.8 67.9 90.4 66.6 84.6 66zM86.1 63.5C89.9 66.3 93 69.8 93 73C91.5 72 87.7 68.4 83.9 65.5z',
  },
  falcon: {
    box: '8 -24 84 96',
    tip: 'rotate(44 52 32)',
    path: 'M99 35C98.5 32.5 97.3 31 95.5 30C94 25.5 90 22.8 85 22.5C78 20 70 19.5 62 21C52 22.5 44 24.5 37 26L18 25.5C16.5 28.5 16.5 32 18 35L37 36C45 39 54 41.5 63 41.5C73 41.5 81 40 87.5 37.5C90.5 37 93 36.3 95.3 36C96.6 36.2 97.3 37 97.5 38.2C98.8 37.5 99.3 36.3 99 35zM83 26C82 16 77 10.5 69 9.5C50 8.5 28 9 6 8.5C20 14 34 18 47 22L60 29zM60 32L48 40C35 44.5 22 50 9 58C30 55 50 54.5 69 53.5C78 52.5 83 45 83 34z',
  },
};
const DIVE = 0.85; // a dive's speed, for how strongly it looks and feels fast
const STOOP = 0.45; // radians down a dive with no bird ringed tips it, unless ↑ or ↓ is held
const DIVE_TIPS = 0.15; // and at least this far for a ringed bird, until it has its speed; else straight at it
const PITCH_RATE = 1.4; // radians a second it can tip up or down
const EASE = 2; // how quickly it picks up or loses speed (a second)
const REACH = 0.11; // how close it catches a bird
// A bird counts as caught only close to its line (CATCH_SIDE in flock.wgsl).
// Close behind one the player has steered after, it swerves over into it.
const SWERVE_FROM = 0.35; // world units from the bird
const SWERVE = 0.3; // how fast it slides over at most, world units a second
const SWERVE_LEAN = 0.6; // radians it leans over at that
const COOLDOWN = 1.2;
// A caught bird is snatched to its feet in GRAB seconds (as in flock.wgsl). It
// flings them forward, leaning over to the side the bird was on, then lets them
// hang below it, carrying the bird till it is gone (CARRY in common.wgsl).
const GRAB = 0.15;
const CARRY = 2.5; // as in common.wgsl: until then its feet are out, and it looks for no other bird
const STRIKE_OUT = 0.12;
const STRIKE_HOLDS = 0.4; // seconds from the catch (as holds_out in common.wgsl)
const STRIKE_IN = 0.45; // and to draw them in from then
const STRIKE_LEAN = 0.45; // radians
const GRAB_SHOWS = 1.5; // seconds the last catch of a level is seen before its card
// Slow motion, on the clock on the wall: at each catch, time drops for a moment.
const SLOW_PACE = 1 / 3;
const SLOW_HOLDS = 0.55;
const SLOW_EASES = 0.35;
// The catch that wins a level is seen from beside the bird: how long, how soon
// the camera is there, and how fast time runs by then.
const CINEMA = 3.2;
const CINEMA_SWING = 0.5;
const CINEMA_GRACE = 0.5; // keys and clicks this soon were still meant for the flight
const cinemaPace = (t: number) => 0.15 + 0.15 * smooth((t - 0.3) / 0.3) + 0.3 * smooth((t - 1.4) / 0.6);
// A dive is paid for in height, not time: only falling gives it speed.
// Levelled out, or down over the water, it coasts on the speed it has, and is
// over once that is spent.
const DIVE_SLOPE = 0.3; // the sine of the slope from which a dive reaches its speed
const DIVE_FALLS = 0.1; // falling at least this steeply, it is diving
const DIVE_COASTS = 1.25; // or while still this much faster than it cruises
const RESTED = 0.3; // its wings, tired out, climb again only from here
const CLIMBING = 0.05; // the sine of the slope from which it flaps to climb
// The zoom climb: pulling up out of a dive, it swings its speed back into
// height, steeply and without a wingbeat, as a real falcon throws up. Climbing
// slows it as gravity would; flying level, the air slows it more gently.
const ZOOM_PITCH = 1.0; // the steepest it zooms up, in radians (some 57 degrees)
const ZOOM_FULL = 0.35; // of its cruising speed above it: from here it zooms freely
const GRAVITY = 1.0; // speed lost each second climbing straight up
const DRAG = 0.3; // of its speed above cruising, lost each second
const CROWD_HINT = 2.5;
// Where it may fly: over the sea, which lies SEA below the middle of the
// flock's box; no higher than CEILING; and within ROAM of the middle, turning
// back from SOFT on.
const SEA = -1.5;
const FLOOR = SEA + 0.05;
// Over land, its hills, trees and rocks stand up to this many of the
// landing page's eye heights above the sea's level (RELIEF_TOP in
// birds.wgsl), and it flies above the highest of them.
const RELIEF_TOP = 0.2;
const CEILING = 1.7;
const CLOUD_BASE = 1.95; // where the thermals' cumuli float, a little above the ceiling
const ROAM = 2.8;
const SOFT = 2.2;
const BANK = 0.75; // radians it banks at its sharpest turn
// Its eye for prey: the GPU finds the best bird to catch nearly straight
// ahead of it (see Hearing.prey and Level.aim), ringed on the page, and a
// dive the player steers turns to it, no faster than the level lets it, for
// as long as the sighting is fresh. The homing only mends a near miss: with
// no hand on the falcon, there is none.
const SIGHTING = 0.3; // seconds
const NEXT_BIRD = 0.6; // seconds from losing sight of one bird in a dive to marking the next
const HAND_HOLDS = 0.88; // how much less hard birds dodge a dive that is steered after them
const HAND_LASTS = 1.5; // the help stays this long after the hand is still, at most (seconds)
const HAND_MOVES = 3; // how much a moving hand counts for: a third of the way over, all of it
const HAND_NEAR = 0.05; // the bird this near its nose (radians), which way it is steered counts for less
const HAND_OFF = 0.3; // the bird this far off its nose (radians), the help fades its fastest
const HAND_REACH = 0.4; // how much further it reaches for a bird steered after
const HAND_GAINS = 7; // how fast steering after the bird brings the help (per second)
const HAND_LOSES = 9; // and steering away from it loses it

// The settings button's cog: a ring with eight teeth, 24 across.
const COG = 'M9.2 4.6L10.0 0.7L14.0 0.7L14.8 4.6A7.9 7.9 0 0 1 15.3 4.8L18.6 2.6L21.4 5.4L19.2 8.7A7.9 7.9 0 0 1 19.4 9.2L23.3 10.0L23.3 14.0L19.4 14.8A7.9 7.9 0 0 1 19.2 15.3L21.4 18.6L18.6 21.4L15.3 19.2A7.9 7.9 0 0 1 14.8 19.4L14.0 23.3L10.0 23.3L9.3 19.4A7.9 7.9 0 0 1 8.7 19.2L5.4 21.4L2.6 18.6L4.8 15.3A7.9 7.9 0 0 1 4.6 14.8L0.7 14.0L0.7 10.0L4.6 9.3A7.9 7.9 0 0 1 4.8 8.7L2.6 5.4L5.4 2.6L8.7 4.8A7.9 7.9 0 0 1 9.2 4.6ZM12 8.1a3.9 3.9 0 1 0 0 7.8a3.9 3.9 0 1 0 0 -7.8Z';
const COG_PICTURE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="${COG}"/></svg>`;

// The cameras, which Tab goes through in turn.
type CameraMode = 'behind' | 'eye' | 'overview';
const CAMERAS: { mode: CameraMode; name: string }[] = [
  { mode: 'behind', name: 'Behind the falcon' },
  { mode: 'eye', name: 'Through its eyes' },
  { mode: 'overview', name: 'The whole flock' },
];
const SWITCH_TIME = 0.7; // seconds to move from one camera to the next
const DEG = Math.PI / 180;

const STORAGE_KEY = 'flocksim.settings';
const BEST_KEY = 'flocksim.falcon3d.level';
const STARS_KEY = 'flocksim.falcon3d.stars';
const SCORES_KEY = 'flocksim.falcon3d.scores'; // the best score on each level
const CAMERA_KEY = 'flocksim.falcon3d.camera';
const LEARNT_KEY = 'flocksim.falcon3d.tutorial'; // the tutorial has been flown to its end
const BIRD_KEY = 'flocksim.falcon3d.bird'; // which bird the player flies
const SLOW_KEY = 'flocksim.falcon3d.slow-motion'; // '1' or '0', once chosen
const SETTINGS_TAB_KEY = 'flocksim.falcon3d.settings-tab'; // the settings' page last open

const starsFor = (L: Level, time: number) => (time <= L.stars[0] ? 3 : time <= L.stars[1] ? 2 : 1);
const starText = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);
const loadNumbers = (key: string): number[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown;
    return Array.isArray(saved) ? saved.map((n) => Number(n) || 0) : [];
  } catch {
    return [];
  }
};
const loadStars = () => loadNumbers(STARS_KEY);
// Whether level i can be flown: any won, the one after a level won, and a
// chapter's first, once its `after`, if any, is won.
const isOpen = (i: number, stars = loadStars()) => {
  const best = Number(localStorage.getItem(BEST_KEY)) || 0; // kept by earlier versions, and the cheat
  const won = (n: number) => (stars[n] ?? 0) > 0 || n < best;
  const { first, after } = chapterOf(i);
  return won(i) || won(i - 1) || (i === first && (after === undefined || won(after)));
};
// The level to go on with: the first open one not won yet.
const nextUp = () => {
  const stars = loadStars();
  const i = LEVELS.findIndex((_, n) => isOpen(n, stars) && !stars[n]);
  return i < 0 ? LEVELS.length - 1 : i;
};
const store = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // private browsing
  }
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') => {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = text;
  return e;
};
const clock = (s: number) => {
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
const pointsText = (n: number) => n.toLocaleString('en');
const birdsText = (n: number, prey: Prey) => `${n} ${n === 1 ? PREY[prey].one : PREY[prey].many}`;

// Vectors.
const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const mixV = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
const angleTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

// Where a camera is and which way it looks.
interface Pose {
  eye: Vec3;
  ahead: Vec3;
  up: Vec3;
  fov: number;
}

async function start(): Promise<void> {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const gpu = await prepareGpu(canvas);
  gpu.device.lost.then((info) => showMessage(`The GPU device was lost: ${info.message}`));

  const saved = loadSettings(defaultsFor(MODE_3D), STORAGE_KEY);
  const settings: FlockSettings = {
    ...defaultsFor(MODE_3D),
    birdVolume: saved.birdVolume,
    windVolume: saved.windVolume,
    clouds: saved.clouds,
    wind: saved.wind,
    detail: saved.detail,
    landscape: LANDSCAPES.indexOf('Sea'),
    followClock: 0,
    predators: 1, // the falcon, and any rivals
  };

  let bird: BirdKind = localStorage.getItem(BIRD_KEY) === 'hawk' ? 'hawk' : 'falcon';
  const flight = () => FLIGHTS[bird];
  let cameraIndex = Math.max(0, CAMERAS.findIndex(({ mode }) => mode === localStorage.getItem(CAMERA_KEY)));
  const mode = () => CAMERAS[cameraIndex].mode;
  const orbit = new OrbitCamera(canvas, () => mode() === 'overview', () => {});
  // The sea lies as far below the landing page's camera as it first looks
  // as it does there; the other cameras fly over it nearer or further.
  const eyeHeight = orbit.eye[1] - SEA;
  // How low the falcon and the cameras may go: just over the sea, or over the land's highest.
  let floor = FLOOR;
  // Over land, rising air to soar in (none over the sea).
  const thermals = new Thermals(FLOOR, CEILING);
  let soaring = false; // in rising air, this frame
  let toldOfLift = false; // the toast that says so, once a flight
  let overLand = false;
  let levelClouds: number | null = null; // the level's own sky, until the player picks another
  const cloudsNow = () => levelClouds ?? settings.clouds;
  let levelWind: number | null = null; // and its own wind
  const windNow = () => levelWind ?? settings.wind;
  let toldOfSlope = false;
  let toldOfStamina = false;
  let toldOfTired = false;
  // How fast the wind rises up the land's slopes at x, y, z (updraught.ts).
  const slopeLift = (x: number, y: number, z: number) =>
    overLand ? (flock?.updraught?.liftAt(x, y, z, LANDSCAPES[settings.landscape] === 'Hills', flock.wind, eyeHeight, SEA, CEILING) ?? 0) : 0;
  const rig = new Rig();
  const sound = new FlockSound();
  sound.stealthy = true;
  sound.setVolumes(settings.birdVolume, settings.windVolume);

  // The HUD, the cards, the camera's name, and a ring round the falcon when it is far off.
  const hud = el('div', 'herd-hud');
  const hudLevel = el('span', 'herd-level');
  const hudLevelText = document.createTextNode('');
  const hudStars = el('span', 'herd-stars');
  const hudCaught = el('span', 'herd-share');
  const hudTime = el('span', 'herd-time');
  const bar = el('div', 'herd-bar');
  const barFill = el('div', 'herd-bar-fill');
  bar.append(barFill);
  const barLabel = el('span', 'falcon-bar-label', 'Caught');
  // Its stamina: climbing spends it, flying level or gliding restores it.
  const wingMeter = el('div', 'herd-meter falcon-wings');
  const wingFill = el('div', 'herd-meter-fill');
  wingMeter.append(wingFill);
  const wingLabel = el('span', 'falcon-bar-label', 'Stamina');
  hudLevel.append(hudLevelText, hudStars);
  // The combo, and how long it still waits for the next catch.
  const comboMeter = el('div', 'herd-meter falcon-combo');
  const comboFill = el('div', 'herd-meter-fill');
  comboMeter.append(comboFill);
  const comboLabel = el('span', 'falcon-bar-label', 'Combo');
  const hudCaughtText = document.createTextNode('');
  const hudScore = el('span', 'falcon-score');
  hudCaught.append(hudCaughtText, hudScore);
  hud.append(hudLevel, hudCaught, hudTime, barLabel, bar, wingLabel, wingMeter, comboLabel, comboMeter);
  const hint = el('div', 'falcon-hint');
  hint.hidden = true;
  // In rising air: how much of its lift there is here, and the way to its middle.
  const airBox = el('div', 'falcon-air');
  const airArrow = el('span', 'falcon-air-arrow', '↑');
  const airText = el('span', 'falcon-air-text');
  const airMeter = el('div', 'herd-meter');
  const airFill = el('div', 'herd-meter-fill');
  airMeter.append(airFill);
  airBox.append(airArrow, airText, airMeter);
  airBox.hidden = true;
  const lessonBox = el('div', 'falcon-lesson'); // what the tutorial asks for now
  lessonBox.setAttribute('role', 'status');
  lessonBox.hidden = true;
  const ring = el('div', 'falcon-target');
  const lock = el('div', 'falcon-lock');
  lock.hidden = true;
  const cameraLabel = el('button', 'falcon-camera');
  cameraLabel.title = 'Change the camera (Tab)';
  cameraLabel.hidden = true;
  const card = el('div', 'herd-card');
  card.hidden = true;
  const home = el('a', 'herd-home', '← FlockSim');
  home.href = './';
  // A dive's rush of air: streaks of it flying past, the edges darkening.
  const rush = el('canvas', 'falcon-rush');
  const rushPen = rush.getContext('2d');
  // Steering with the pointer: a faint mark at the middle of the view and a
  // line from it to the pointer. On a touchscreen: a stick where the thumb
  // comes down, and buttons to dive and to pause.
  const aim = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  aim.classList.add('falcon-aim');
  aim.innerHTML = '<circle r="5"/><line/><circle class="tip" r="3"/>';
  const [aimMiddle, aimLine, aimTip] = Array.from(aim.children) as SVGElement[];
  const stickBase = el('div', 'falcon-stick');
  const stickKnob = el('div', 'falcon-stick-knob');
  stickBase.append(stickKnob);
  stickBase.hidden = true;
  const touchBar = el('div', 'falcon-touch');
  const diveButton = el('button', 'falcon-dive', 'Dive');
  diveButton.title = 'Hold to dive';
  const pauseButton = el('button', 'falcon-pause', '❚❚');
  pauseButton.title = 'Pause (Esc)';
  pauseButton.setAttribute('aria-label', 'Pause');
  touchBar.append(diveButton);
  touchBar.hidden = true;
  pauseButton.hidden = true;
  const settingsButton = el('button', 'falcon-settings');
  settingsButton.innerHTML = COG_PICTURE;
  settingsButton.title = 'Settings (S)';
  settingsButton.setAttribute('aria-label', 'Settings');
  settingsButton.hidden = true;
  const skipLabel = el('div', 'falcon-skip');
  skipLabel.hidden = true;
  document.body.append(skipLabel, rush, aim, stickBase, ring, lock, hud, lessonBox, hint, airBox, cameraLabel, touchBar, pauseButton, settingsButton, card, home);

  let level = nextUp();
  let free = false; // flying freely, rather than a level
  let learning = false; // the tutorial: a free flight with lessons
  let lesson = 0;
  let praised = 0; // seconds the lesson's tick still shows, before the next
  const current = () => (learning ? PRACTICE : free ? freeLevel() : LEVELS[level]);
  let flock: Flock | null = null;
  let playing = false;
  let left = 0;
  let caught = 0;
  let lastCatch = 0;
  let swerving = 0; // how far it leans into its swerve at a bird
  let grabbed = -Infinity; // when it last caught a bird (`flown`)
  let grabSide = 0; // and to which side of it the bird was: 1 its left, -1 its right
  let onContact: (() => void) | null = null; // what shows once that bird is in its feet
  // Slow motion at a catch, off to begin with where the device asks for less motion.
  const slowChosen = localStorage.getItem(SLOW_KEY);
  let slowMotion = slowChosen ? slowChosen === '1' : !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let sinceCatch = Infinity; // real seconds
  // The winning catch, seen from the side: for how long now (real seconds),
  // from which side (1 its left, -1 its right), and which way it flies, eased.
  let cinema: { t: number; side: number; dir: Vec3 } | null = null;
  let lastCrowd = 0;
  let score = 0;
  let combo = 0; // catches in a row, each soon after the last
  let comboLeft = 0; // seconds it still waits
  let bestCombo = 0;
  let divedFrom = 0; // how high the dive began, or last peaked
  let nearest = Infinity; // how near the ringed bird has come, this dive
  let missedAt = Infinity; // when a near miss counts, unless word of a catch comes first
  let high = 0; // the birds caught from high dives
  let missed = 0; // the dives at a ringed bird that caught nothing
  let striking = false; // this dive has had a bird ringed, and caught none yet
  let emptyAt = Infinity; // when it counts as missed, unless word of a catch comes first
  // How far along the level's goal is.
  const reached = (L: Level) => (L.rule === 'high' ? high : L.rule === 'combo' ? bestCombo : L.rule === 'points' ? score : caught);
  const reachedText = (L: Level) => {
    if (L.rule === 'high') return `${high} of ${L.goal} high dives`;
    if (L.rule === 'combo') return `Combo ${combo} of ${L.goal}`;
    if (L.rule === 'points') return `${pointsText(score)} of ${pointsText(L.goal)}`;
    if (L.misses !== undefined) return `${caught} of ${L.goal} · ${Math.max(L.misses - missed, 0)} spare`;
    return `${caught} of ${L.goal} caught`;
  };
  const comboTime = () => (overLand ? COMBO_TIME_LAND : !free && current().rule === 'combo' ? COMBO_TIME_GOAL : COMBO_TIME);
  let hinted = -Infinity;
  let wings = 1; // its wings' strength, 0 to 1
  let steered = [0, 0]; // the steer and climb of the step before
  let hand = 0; // how much the player has steered this dive, of late, 0 to 1: it brings the homing
  let tired = false; // tired out: it can't climb until they are RESTED
  let played = 0;
  let hour = LEVELS[0].hour; // the level's
  let skyHour: number | 'clock' | null = null; // the sky T chose instead, if any
  const skyNow = () => (skyHour === null ? hour : skyHour === 'clock' ? clockHour() : skyHour);
  let toastTimer = 0;
  const toast = el('div', '');
  toast.id = 'toast';
  document.body.append(toast);
  const showToast = (text: string, seconds = 1.5) => {
    toast.textContent = text;
    toast.classList.add('shown');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('shown'), seconds * 1000);
  };

  // The falcon: which way it heads (yaw, round the y axis; pitch, up from
  // level), how fast, how fast it is turning, and how far it banks.
  const falcon: Falcon = { pos: [0, 0, 0], vel: [0, 0, 0], phase: 0, diving: false, stoop: true, reach: REACH, crowd: 0, cooldown: COOLDOWN };
  let yaw = 0;
  let pitch = 0;
  let speed = FLIGHTS.hawk.cruise;
  let turning = 0;
  let bank = 0;
  let dived = 0; // 0 to 1, eased, for the cameras
  // Motes in the air about the falcon, still in the world: flying past them
  // they streak by, the faster the longer.
  const motes: Vec3[] = [];
  let flown = 0; // seconds, all told
  // The bird it has its eye on: which way it lies (as yaw and pitch), how far, and when seen.
  let prey: { at: Vec3; seen: number } | null = null;
  // The bird it has its eye on: which way it is, and how far.
  const sighted = () => {
    if (!prey || flown - prey.seen >= SIGHTING) return null;
    const [x, y, z] = add(prey.at, falcon.pos as Vec3, -1);
    return { yaw: Math.atan2(z, x), pitch: Math.atan2(y, Math.hypot(x, z)), distance: Math.hypot(x, y, z), at: prey.at };
  };
  const keys = new Set<string>();
  // The pointer's steer and climb, -1 to 1 each (right and up), while it
  // steers; how the dive is held other than with Space; and whether the
  // keys have taken over from the pointer, until it next moves.
  const stick = { x: 0, y: 0, on: false };
  const diveBy = new Set<string>(); // 'mouse', 'touch', 'button'
  let keysLead = false;
  // Looking about: the head, the pointer or finger whose drag turns it, and
  // until when a trackpad's swipe holds it turned.
  const head = new Head();
  let looker: { id: number; x: number; y: number; mouse: boolean } | null = null;
  let lookUntil = 0;
  let mousePressed = false; // a mouse button went down on the view
  const letGo = () => {
    keys.clear();
    diveBy.clear();
    stick.on = false;
    thumb = null;
    looker = null;
    mousePressed = false;
    stickBase.hidden = true;
  };
  const diveHeld = () => keys.has(' ') || diveBy.size > 0;
  const heading = (): Vec3 => [Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), Math.cos(pitch) * Math.sin(yaw)];

  // The cameras' own state: each looks the way the falcon flies, lagging a little.
  let behindDir: Vec3 = [1, 0, 0];
  let eyeDir: Vec3 = [1, 0, 0];
  let from: Pose | null = null; // while moving from one camera to the next: where it started
  let moved = 1; // and how far along it is, 0 to 1
  let pose: Pose = { eye: orbit.eye, ahead: [0, 0, -1], up: [0, 1, 0], fov: 50 * DEG };

  const placeFalcon = () => {
    // In from the side away from the sun, toward the flock with the sun beyond it.
    const sun = skyAt(hour).light.dir;
    const toSun = Math.atan2(sun[2], sun[0]);
    yaw = toSun + (Math.random() - 0.5) * 0.6;
    falcon.pos = [-Math.cos(yaw) * 2.3, 0.5, -Math.sin(yaw) * 2.3];
    pitch = 0;
    speed = flight().cruise;
    turning = 0;
    bank = 0;
    falcon.vel = heading().map((v) => v * speed);
    behindDir = heading();
    eyeDir = heading();
  };

  const setUp = () => {
    const L = current();
    hour = L.hour;
    const land = free && !learning ? FREE_LANDSCAPES[freeChoice.landscape] : L.land ?? 'Sea';
    levelClouds = L.clouds ?? null;
    levelWind = L.wind ?? null;
    settings.landscape = LANDSCAPES.indexOf(land);
    const { pace, together } = PREY[L.prey];
    const usual = defaultsFor(MODE_3D);
    settings.birdColour = BIRD_COLOURS.find(({ name }) => name === L.prey)!.colour;
    settings.minSpeed = usual.minSpeed * pace / kindSize(L.prey);
    settings.maxSpeed = usual.maxSpeed * pace / kindSize(L.prey);
    settings.alignment = usual.alignment * together;
    settings.cohesion = usual.cohesion * together;
    sound.setBird(L.prey);
    floor = land === 'Sea' ? FLOOR : SEA + RELIEF_TOP * eyeHeight + 0.05;
    thermals.reset(land !== 'Sea', floor);
    toldOfLift = false;
    overLand = land !== 'Sea';
    toldOfSlope = false;
    toldOfStamina = learning; // a lesson tells of it
    toldOfTired = false;
    endCinema();
    from = null;
    sinceCatch = Infinity;
    flock?.destroy();
    flock = new Flock(gpu, { ...settings, count: L.birds, predators: 1 + (L.rivals ?? 0), hour });
    flock.falcon = falcon;
    flock.paleOverSea = true;
    flock.playerFalcon = bird === 'falcon';
    flock.rivalsAre(land === 'Sea' ? 'falcon' : 'hawk'); // as the briefing says
    flock.watchPredators = (L.rivals ?? 0) > 0;
    rivalCaught.fill(0);
    falcon.crowd = L.crowd;
    falcon.aim = L.aim.cone;
    falcon.range = L.aim.range;
    falcon.jink = L.jink;
    falcon.diving = false;
    falcon.fold = 0;
    placeFalcon();
    flock.onHear = (h) => {
      if (sound.on) sound.hear(h);
      // A bird missed in a dive: a moment passes before the ring marks another.
      const hunted = prey;
      const other = h.prey && prey && diveHeld() && flown - prey.seen < NEXT_BIRD && Math.hypot(...add(h.prey.at, prey.at, -1)) > 0.15;
      prey = h.prey && !other && h.prey.distance < current().aim.range ? { at: h.prey.at, seen: flown } : prey;
      if (h.caught > caught) {
        const more = h.caught - caught;
        caught = h.caught;
        if (h.caughtWhen > lastCatch) {
          lastCatch = h.caughtWhen;
          grabbed = flown - Math.max(0, Math.min((flock?.flown ?? 0) - h.caughtWhen, GRAB)); // the word comes a little late
          grabSide = 0;
          if (hunted) {
            const d = add(hunted.at, falcon.pos as Vec3, -1);
            const [x, , z] = heading();
            if (Math.hypot(...d) < 0.4) grabSide = Math.max(-1, Math.min(1, (d[0] * z - d[2] * x) / 0.05));
          }
          onContact = null;
          if (playing) {
            for (let i = 0; i < more; i++) scoreCatch();
            sinceCatch = 0;
            if (slowMotion && !cinema && !learning && !free && reached(current()) >= current().goal) startCinema();
          }
        }
      }
      // Its feet full, it has its eye on no other bird until they are tucked away.
      if (flown - grabbed < CARRY) prey = null;
      if (h.crowdedWhen > lastCrowd) {
        lastCrowd = h.crowdedWhen;
        if (playing && played - hinted > CROWD_HINT) {
          hinted = played;
          showHint('Too many together to pick one out: split one off');
        }
      }
    };
    left = L.seconds;
    played = 0;
    caught = 0;
    lastCatch = 0;
    grabbed = -Infinity;
    onContact = null;
    plumes.length = 0;
    lastCrowd = 0;
    score = combo = comboLeft = bestCombo = 0;
    nearest = missedAt = emptyAt = Infinity;
    high = missed = 0;
    striking = false;
    hinted = -Infinity;
    wings = 1;
    tired = false;
    hint.hidden = true;
    lessonBox.hidden = true;
    hud.classList.remove('stamina');
    hudLevelText.data = learning ? 'Tutorial' : free ? 'Free flight' : `Level ${level + 1}`;
    hud.classList.toggle('free', free);
    hud.classList.toggle('learning', learning);
    if (import.meta.env.DEV) Object.assign(window, { flock, sound, thermals });
  };

  // The catch that wins the level: the falcon flies on by itself, seen from
  // the side the light falls on.
  const startCinema = () => {
    const [x, , z] = heading();
    const sun = skyAt(skyNow()).light.dir;
    const lit = (sun[0] * z - sun[2] * x) / Math.hypot(x, z);
    cinema = { t: 0, side: Math.abs(lit) > 0.1 ? Math.sign(lit) : grabSide < 0 ? -1 : 1, dir: heading() };
    from = { ...pose };
    moved = 0;
    letGo();
    hint.hidden = true;
    toast.classList.remove('shown');
    skipLabel.textContent = touching() ? 'Tap to skip' : 'Any key to skip';
    document.body.classList.add('falcon-cinema');
  };
  const endCinema = () => {
    if (!cinema) return;
    cinema = null;
    from = { ...pose };
    moved = 0;
    document.body.classList.remove('falcon-cinema');
  };
  const cinemaOver = () => {
    endCinema();
    won();
  };
  // Any key, click or tap skips it. A press skips once it is let go, or its
  // click would land on the card that comes up.
  let skipping = false;
  const skippable = () => cinema !== null && playing;
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (skippable()) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat && cinema!.t > CINEMA_GRACE) cinemaOver();
    } else if (e.repeat && !playing && (e.key === ' ' || e.key === 'Enter') && (e.target as HTMLElement).closest?.('button')) {
      e.preventDefault(); // still held from the flight: not meant for the card's button
    }
  }, { capture: true });
  addEventListener('pointerdown', (e) => {
    skipping = skippable() && cinema!.t > CINEMA_GRACE;
    if (skippable() && !(e.target as HTMLElement).closest?.('a')) e.stopPropagation();
  }, { capture: true });
  addEventListener('pointerup', (e) => {
    // A second finger's tap makes no click.
    if (!e.isPrimary && skipping && skippable()) cinemaOver();
  });
  addEventListener('click', () => {
    if (skipping && skippable()) cinemaOver();
    skipping = false;
  });

  // Where a point in the world is on the page, or null behind the camera.
  const onPage = (at: Vec3): [number, number] | null => {
    const r = canvas.getBoundingClientRect();
    const m = rig.viewProj(r.width / r.height || 1);
    const x = m[0] * at[0] + m[4] * at[1] + m[8] * at[2] + m[12];
    const y = m[1] * at[0] + m[5] * at[1] + m[9] * at[2] + m[13];
    const w = m[3] * at[0] + m[7] * at[1] + m[11] * at[2] + m[15];
    if (w <= 0.01) return null;
    return [r.left + (x / w * 0.5 + 0.5) * r.width, r.top + (0.5 - y / w * 0.5) * r.height];
  };

  // A catch, or a near one, and what it earned, rising where the falcon is.
  const burst = (text: string, more = '') => {
    const at = onPage(falcon.pos as Vec3);
    const r = canvas.getBoundingClientRect();
    document.querySelector('.falcon-burst')?.remove(); // the one before, still showing
    const b = el('div', 'falcon-burst', text);
    if (more) b.append(el('small', '', more));
    // Whole on the page, and clear of what is along its top, also once it has risen.
    const top = Math.max(hud.getBoundingClientRect().bottom, airBox.getBoundingClientRect().bottom) + 70;
    b.style.left = `${at ? Math.min(Math.max(at[0], r.left + 100), r.right - 100) : r.left + r.width / 2}px`;
    b.style.top = `${Math.max(at ? at[1] - 90 : r.top + r.height * 0.4, top)}px`;
    if (cinema) {
      // The bird fills the middle, a wing up to the top: below it.
      b.style.left = `${r.left + r.width / 2}px`;
      b.style.top = `${r.top + r.height * 0.86}px`;
    }
    card.before(b); // under a card that comes up
    b.addEventListener('animationend', () => b.remove());
  };
  const scoreCatch = () => {
    nearest = missedAt = emptyAt = Infinity;
    striking = false;
    if (learning) {
      onContact = () => burst('Caught!');
      return;
    }
    combo = Math.min(combo + 1, COMBO_MOST);
    bestCombo = Math.max(bestCombo, combo);
    comboLeft = comboTime();
    const fromHigh = divedFrom - falcon.pos[1] > HIGH_DIVE;
    if (fromHigh) high++;
    const points = (POINTS + (fromHigh ? HIGH_POINTS : 0)) * combo;
    score += points;
    const earned = [`+${points}`, combo > 1 ? `Combo ×${combo}` : '', fromHigh ? 'High dive' : current().rule === 'high' ? 'Too low to count' : ''].filter(Boolean).join(' · ');
    onContact = () => burst('Caught!', earned);
  };
  // The combo runs down; and a dive that came close, and caught nothing, counts a little.
  const stepScore = (dt: number) => {
    if (learning) return;
    comboLeft = Math.max(comboLeft - dt, 0);
    if (comboLeft === 0) combo = 0;
    if (flown >= emptyAt) {
      emptyAt = Infinity;
      missed++;
      const { misses } = current();
      if (misses !== undefined && !free) showToast(missed > misses ? 'Missed' : `Missed: ${misses - missed} to spare`);
    }
    if (flown < missedAt) return;
    missedAt = Infinity;
    score += CLOSE_POINTS;
    if (combo > 0) comboLeft = Math.min(comboLeft + CLOSE_KEEPS, comboTime());
    burst('So close!', `+${CLOSE_POINTS}`);
  };
  let hintTimer = 0;
  const showHint = (text: string, ms = 2000) => {
    hint.textContent = text;
    hint.hidden = false;
    clearTimeout(hintTimer);
    hintTimer = window.setTimeout(() => {
      hint.hidden = true;
    }, ms);
  };

  const switchCamera = () => setCamera((cameraIndex + 1) % CAMERAS.length);
  const setCamera = (i: number) => {
    if (i === cameraIndex) return;
    from = { ...pose };
    moved = 0;
    cameraIndex = i;
    store(CAMERA_KEY, mode());
    if (mode() === 'overview') {
      // Back where the landing page first looks from.
      orbit.yaw = 0.6;
      orbit.pitch = -0.35;
      orbit.zoomed = 3.4;
    }
    behindDir = heading();
    eyeDir = heading();
    head.reset();
    looker = null;
    showCameraLabel();
  };
  const showCameraLabel = () => {
    // The key only where there is likely one to press (see falcon.css).
    cameraLabel.replaceChildren(el('span', 'falcon-key', 'Tab · '), CAMERAS[cameraIndex].name.replace('the falcon', `the ${bird}`));
  };
  cameraLabel.addEventListener('click', () => {
    switchCamera();
    cameraLabel.blur();
  });
  showCameraLabel();

  const show = (title: string, lines: string[], buttons: [string, () => void][], above?: HTMLElement) => {
    card.classList.remove('wide', 'controls');
    cardShown = null;
    inSettings = null;
    hud.style.visibility = '';
    card.replaceChildren(el('h1', '', title), ...lines.map((t) => el('p', '', t)));
    const row = el('div', 'herd-buttons');
    for (const [label, act] of buttons) {
      const b = el('button', '', label);
      b.addEventListener('click', act);
      row.append(b);
    }
    if (above) card.append(above);
    card.append(row);
    card.hidden = false;
    playing = false;
    letGo();
    hint.hidden = true;
    (row.firstElementChild as HTMLButtonElement | null)?.focus();
  };

  // In the card's top corners: the settings, and the way back to the levels.
  const addCorners = (shown: () => void, back?: () => void) => {
    const cog = el('button', 'falcon-corner cog');
    cog.innerHTML = COG_PICTURE;
    cog.title = 'Settings (S)';
    cog.setAttribute('aria-label', 'Settings');
    cog.addEventListener('click', () => settingsCard(shown));
    card.prepend(cog);
    if (!back) return;
    const b = el('button', 'falcon-corner back', '‹ Levels');
    b.addEventListener('click', back);
    card.prepend(b);
  };

  const CHEAT = 'unlock';
  let typed = '';
  let unlocked = false;
  addEventListener('keydown', (e) => {
    if (e.key.length !== 1) return;
    typed = (typed + e.key.toLowerCase()).slice(-CHEAT.length);
    if (typed !== CHEAT) return;
    store(BEST_KEY, String(LEVELS.length - 1));
    unlocked = true;
    if (card.classList.contains('wide')) levels();
  });

  const levels = () => {
    learning = false;
    setUp();
    cardShown = levels;
    inSettings = null;
    card.classList.remove('controls');
    const stars = loadStars();
    const total = stars.reduce((a, n) => a + (n || 0), 0);
    card.replaceChildren(el('h1', '', 'Falcon 3D'), el('p', 'herd-total', `${total} of ${3 * LEVELS.length} ★`));
    const learnt = localStorage.getItem(LEARNT_KEY) !== null || total > 0;
    const learnButton = el('button', learnt ? 'falcon-free' : 'falcon-free first', learnt ? 'Tutorial' : 'New here? Start with the tutorial');
    learnButton.addEventListener('click', tutorial);
    if (!learnt) card.append(learnButton);
    let grid = el('div', '');
    let focus: HTMLButtonElement | null = null;
    LEVELS.forEach((_, i) => {
      const chapter = CHAPTERS.find((c) => c.first === i);
      const open = unlocked || isOpen(i, stars);
      if (chapter) {
        grid = el('div', 'herd-levels');
        const name = el('h2', '', chapter.name);
        if (!open) name.append(el('span', 'falcon-locked', ` · win level ${chapter.after! + 1} to open`));
        card.append(name, grid);
      }
      const b = el('button', '');
      b.append(el('span', 'herd-level-number', String(i + 1)), el('span', 'herd-level-stars', open ? starText(stars[i] ?? 0) : '🔒'));
      b.disabled = !open;
      b.title = open ? `Level ${i + 1}` : `Win level ${chapter?.after !== undefined ? chapter.after + 1 : i} to open it`;
      b.addEventListener('click', () => {
        level = i;
        free = false;
        brief();
      });
      if (open && (i === nextUp() || !focus)) focus = b;
      grid.append(b);
    });
    const freeButton = el('button', 'falcon-free', 'Free flight');
    freeButton.title = 'No clock and no goal: hunt, or just fly';
    freeButton.addEventListener('click', () => {
      free = true;
      freeBrief();
    });
    const row = el('div', 'falcon-more');
    row.append(freeButton);
    if (learnt) row.append(learnButton);
    card.append(row);
    addCorners(levels);
    card.classList.add('wide');
    card.hidden = false;
    hud.style.visibility = 'hidden';
    playing = false;
    letGo();
    (learnt ? focus as HTMLButtonElement | null : learnButton)?.focus();
  };
  const play = () => {
    card.hidden = true;
    cardShown = null;
    inSettings = null;
    playing = true;
    // Tilt starts from how the device is held now. iOS asks again on each
    // visit, and only from a tap, as Start or Go on is.
    tiltZero = null;
    if (tilting()) void allowTilt();
  };

  // The pointer. A mouse (or a pen) steers by where it is from the middle of
  // the view, and its button held dives; away from the page, the bird flies
  // level. A finger steers by how far it has moved from where it came down,
  // and a second finger, or the Dive button, dives. The right button's drag
  // and a trackpad's swipe look about. The settings can change what each does
  // (falconOptions.gestures). In the overview a drag
  // turns the camera instead (see OrbitCamera).
  const DEAD = 0.08; // the middle that steers nothing
  const REACH_MOUSE = 0.38; // of the smaller of the page's sides, from the middle, to steer fully
  const REACH_TOUCH = 56; // px, the thumb moves to steer fully
  const shape = (v: number) => {
    const k = Math.max(0, Math.abs(v) - DEAD) / (1 - DEAD);
    return Math.sign(v) * Math.min(1, k * falconOptions.sensitivity);
  };
  let thumb: { id: number; x: number; y: number } | null = null;
  const startLook = (e: PointerEvent) => {
    looker = { id: e.pointerId, x: e.clientX, y: e.clientY, mouse: e.pointerType !== 'touch' };
    try { canvas.setPointerCapture(e.pointerId); } catch { /* gone already */ }
  };
  const endLook = () => {
    // The pointer ends up wherever the drag took it: it steers again once it moves.
    if (looker?.mouse) keysLead = true;
    looker = null;
  };
  // What the mouse's buttons now held do. A second button pressed or let go
  // while another is down comes as a move, so moves ask too.
  const mouseButtons = (e: PointerEvent) => {
    const g = falconOptions.gestures;
    const held = mousePressed && steering() ? [e.buttons & 1 ? g.press : 'none', e.buttons & 2 ? g.right : 'none'] : [];
    if (held.includes('dive')) diveBy.add('mouse');
    else diveBy.delete('mouse');
    if (!held.includes('look')) {
      if (looker?.mouse) endLook();
    } else if (!looker) startLook(e);
  };
  const wheelKind = new WheelKind();
  canvas.addEventListener('wheel', (e) => {
    if (!steering()) return;
    e.preventDefault();
    if (e.ctrlKey || !wheelKind.isTrackpad(e) || falconOptions.gestures.swipe !== 'look') return;
    const k = dragSign();
    head.lookBy(-e.deltaX * k.x, -e.deltaY * k.y);
    lookUntil = performance.now() + 600;
  }, { passive: false });

  // Tilt to steer (the Controls tab's Tilt steers). How the device is tipped
  // gives which way up is, on the screen: across it (x, right), up it (y)
  // and out of it (z). Tipped like a steering wheel, up leans across the
  // screen: that turns. Leaning the top toward you or away climbs or sinks,
  // from where it was held at the start (tiltZero).
  const TILT_TURN = 25 * DEG; // tipped this far, it turns fully
  const TILT_CLIMB = 20 * DEG; // and leant this far, climbs or sinks fully
  let tiltZero: number | null = null;
  let tiltSeen = false;
  const tilting = () => canTilt && falconOptions.tilt;
  addEventListener('deviceorientation', (e) => {
    if (!tilting() || e.beta === null || e.gamma === null) return;
    tiltSeen = true;
    const b = e.beta * DEG;
    const g = e.gamma * DEG;
    // Up, in the device's own frame (x right, y to its top, z out of the screen).
    const ux = -Math.sin(g) * Math.cos(b);
    const uy = Math.sin(b);
    const uz = Math.cos(g) * Math.cos(b);
    // Turned to the screen as it is shown, upright or on its side.
    const a = ((screen.orientation?.angle ?? (window as { orientation?: number }).orientation ?? 0) * Math.PI) / 180;
    const sx = ux * Math.cos(a) - uy * Math.sin(a);
    const sy = ux * Math.sin(a) + uy * Math.cos(a);
    const lean = Math.atan2(uz, sy);
    if (tiltZero === null) tiltZero = lean;
    if (!steering() || thumb) return;
    const turn = Math.asin(Math.max(-1, Math.min(1, -sx)));
    stick.x = shape(turn / TILT_TURN);
    // Its top leant away from you flattens it (lean grows): that sinks, as a stick pushed forward.
    stick.y = shape(-(lean - tiltZero) / TILT_CLIMB);
    stick.on = true;
    keysLead = false;
  });
  let mouseAt: { x: number; y: number } | null = null;
  const steering = () => playing && !cinema && mode() !== 'overview';
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'touch') mouseButtons(e);
    if (looker && e.pointerId === looker.id) {
      const k = dragSign();
      head.lookBy((e.clientX - looker.x) * k.x, (e.clientY - looker.y) * k.y);
      looker.x = e.clientX;
      looker.y = e.clientY;
      if (looker.mouse) mouseAt = { x: e.clientX, y: e.clientY };
      return;
    }
    if (e.pointerType === 'touch') {
      if (falconOptions.gestures.finger !== 'steer') return;
      if (!thumb || e.pointerId !== thumb.id) return;
      const dx = e.clientX - thumb.x;
      const dy = e.clientY - thumb.y;
      const r = Math.hypot(dx, dy);
      const k = r > REACH_TOUCH ? REACH_TOUCH / r : 1;
      stickKnob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
      stick.x = shape(dx / REACH_TOUCH);
      stick.y = shape(-dy / REACH_TOUCH);
      stick.on = true;
      keysLead = false;
      return;
    }
    if (mouseAt && Math.hypot(e.clientX - mouseAt.x, e.clientY - mouseAt.y) > 4) keysLead = false;
    mouseAt = { x: e.clientX, y: e.clientY };
    if (falconOptions.gestures.move !== 'steer') {
      stick.on = false;
      return;
    }
    const half = Math.min(innerWidth, innerHeight) * REACH_MOUSE;
    stick.x = shape((e.clientX - innerWidth / 2) / half);
    stick.y = shape(-(e.clientY - innerHeight / 2) / half);
    stick.on = true;
  });
  canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'touch') return;
    mouseAt = null;
    stick.on = false;
    mousePressed = false;
    diveBy.delete('mouse');
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (!steering()) return;
    if (e.pointerType === 'touch') {
      showTouch(true);
      const { finger, second } = falconOptions.gestures;
      if (!thumb && !(tilting() && tiltSeen)) {
        thumb = { id: e.pointerId, x: e.clientX, y: e.clientY };
        if (finger === 'look' && !looker) startLook(e);
        if (finger !== 'steer') return;
        try { canvas.setPointerCapture(e.pointerId); } catch { /* gone already */ }
        stickBase.style.left = `${e.clientX}px`;
        stickBase.style.top = `${e.clientY}px`;
        stickKnob.style.transform = '';
        stickBase.hidden = false;
        stick.x = stick.y = 0;
        stick.on = true;
      } else if (second === 'dive') {
        // A second finger, or any while tilt steers.
        diveBy.add('touch');
      } else if (second === 'look' && !looker) {
        startLook(e);
      }
    } else {
      mousePressed = true;
      mouseButtons(e);
    }
  });
  const lift = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') {
      mousePressed = false;
      mouseButtons(e);
      return;
    }
    if (looker && e.pointerId === looker.id) {
      endLook();
      if (e.pointerId !== thumb?.id) return;
    }
    if (thumb && e.pointerId === thumb.id) {
      // The thumb off the glass: level flight again.
      thumb = null;
      stickBase.hidden = true;
      stick.on = false;
    } else {
      diveBy.delete('touch');
    }
  };
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  diveButton.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { diveButton.setPointerCapture(e.pointerId); } catch { /* gone already */ }
    diveBy.add('button');
  });
  for (const end of ['pointerup', 'pointercancel'] as const) diveButton.addEventListener(end, () => diveBy.delete('button'));
  pauseButton.addEventListener('click', () => {
    if (playing) pause();
  });
  // The touch buttons, once a finger has been seen (or from the start, on a
  // page with no mouse to hover).
  const showTouch = (on: boolean) => {
    touchBar.hidden = !on;
    document.body.classList.toggle('falcon-touching', on);
  };
  showTouch(matchMedia('(hover: none)').matches);
  addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') showTouch(false);
    else if (e.pointerType === 'touch') showTouch(true);
  }, { capture: true });
  const drawAim = () => {
    const shown = steering() && stick.on && !keysLead && !thumb && !looker?.mouse && mouseAt !== null;
    aim.style.display = shown ? '' : 'none';
    const flying = playing && !cinema;
    pauseButton.hidden = !flying || touchBar.hidden;
    settingsButton.hidden = !flying;
    cameraLabel.hidden = !flying;
    skipLabel.hidden = !cinema || !playing;
    // Dive, only while flying: not under a card.
    touchBar.style.visibility = flying ? '' : 'hidden';
    if (!shown || !mouseAt) return;
    const cx = innerWidth / 2;
    const cy = innerHeight / 2;
    aimMiddle.setAttribute('cx', String(cx));
    aimMiddle.setAttribute('cy', String(cy));
    aimLine.setAttribute('x1', String(cx));
    aimLine.setAttribute('y1', String(cy));
    aimLine.setAttribute('x2', String(mouseAt.x));
    aimLine.setAttribute('y2', String(mouseAt.y));
    aimTip.setAttribute('cx', String(mouseAt.x));
    aimTip.setAttribute('cy', String(mouseAt.y));
    aim.classList.toggle('still', stick.x === 0 && stick.y === 0);
    aim.classList.toggle('diving', falcon.diving);
  };

  // The settings, on a card of their own, pausing the game: the controls
  // (the options, and every key and gesture), the sound, and the scene.
  // `back` is the card it came from, or the game, to go on with.
  type SettingsTab = 'Controls' | 'Sound' | 'Scene';
  const SETTINGS_TABS: SettingsTab[] = ['Controls', 'Sound', 'Scene'];
  let settingsTab: SettingsTab = SETTINGS_TABS.find((t) => t === localStorage.getItem(SETTINGS_TAB_KEY)) ?? 'Controls';
  let cardShown: (() => void) | null = null; // the card on show that settings can come back to
  let inSettings: (() => void) | null = null; // in the settings: the way back
  let refreshSettings = () => {};
  const settingsCard = (back: () => void, backLabel = 'Back') => {
    const body = el('div', 'falcon-settings-body');
    const tabBar = el('div', 'falcon-tabs');
    tabBar.setAttribute('role', 'tablist');
    const pages = el('div', '');
    body.append(tabBar, pages);

    const controls = createControlsPage('falcon');
    const option = (label: string, control: HTMLElement, hint = '', className = 'wide') => {
      const r = el('label', className);
      r.title = hint;
      r.append(el('span', '', label), control);
      return r;
    };
    const menu = (label: string, names: string[], at: number, pick: (i: number) => void, hint = '') => {
      const m = el('select', '');
      names.forEach((n, i) => {
        const o = el('option', '', n);
        o.value = String(i);
        m.append(o);
      });
      m.value = String(at);
      m.addEventListener('change', () => pick(+m.value));
      return option(label, m, hint);
    };
    const slider = (label: string, value: number, set: (v: number) => void, hint: string) => {
      const r = el('input', '');
      r.type = 'range';
      r.min = '0';
      r.max = '100';
      r.value = String(value);
      const out = el('output', '', String(value));
      r.addEventListener('input', () => {
        out.textContent = r.value;
        set(+r.value);
      });
      const row = option(label, r, hint, '');
      row.append(out);
      return row;
    };

    // The sound: its volumes are the landing page's, as the speaker is the same.
    const soundPage = el('fieldset', '');
    const soundBox = el('input', '');
    soundBox.type = 'checkbox';
    soundBox.addEventListener('change', () => sound.setOn(soundBox.checked));
    const saveVolumes = () => {
      sound.setVolumes(settings.birdVolume, settings.windVolume);
      saveSettings({ ...loadSettings(defaultsFor(MODE_3D), STORAGE_KEY), birdVolume: settings.birdVolume, windVolume: settings.windVolume }, STORAGE_KEY);
    };
    soundPage.append(
      option('Sound on', soundBox, 'The birds\' calls, the wind and the rush of a dive (M)', 'check'),
      slider('Bird calls', settings.birdVolume, (v) => { settings.birdVolume = v; saveVolumes(); }, 'How loud the birds are'),
      slider('Wind', settings.windVolume, (v) => { settings.windVolume = v; saveVolumes(); }, 'How loud the wind and a dive\'s rush are'),
    );

    // The scene: the camera, the sky and the clouds.
    const scenePage = el('fieldset', '');
    const skies = ["The level's own", ...PRESETS.map((p) => p.name), 'Clock'];
    const skyAtNow = () => (skyHour === null ? 0 : skyHour === 'clock' ? skies.length - 1 : 1 + PRESETS.findIndex((p) => p.hour === skyHour));
    const cloudOrder = CLOUD_ORDER;
    scenePage.append(
      menu('Camera', CAMERAS.map((c) => c.name.replace('the falcon', `the ${bird}`)), cameraIndex, (i) => setCamera(i), 'Which camera to fly with (Tab)'),
      menu('Time of day', skies, skyAtNow(), (i) => {
        skyHour = i === 0 ? null : i === skies.length - 1 ? 'clock' : PRESETS[i - 1].hour;
      }, 'The sky of the level, or another (T)'),
      menu('Weather', cloudOrder.map((c) => CLOUDS[c]), cloudOrder.indexOf(cloudsNow()), (i) => setClouds(cloudOrder[i]), 'The clouds, and rain (W)'),
      menu('Wind', WINDS, windNow(), (i) => setWind(i), 'How hard the wind blows: as the weather has it, or as strong as you choose'),
      menu('Detail', DETAILS, settings.detail, (i) => setDetail(i), 'How much is drawn: less for a smoother flight, more for a finer view'),
    );

    const page: Record<SettingsTab, HTMLElement> = { Controls: controls.root, Sound: soundPage, Scene: scenePage };
    const slowBox = el('input', '');
    slowBox.type = 'checkbox';
    slowBox.checked = slowMotion;
    slowBox.addEventListener('change', () => {
      slowMotion = slowBox.checked;
      store(SLOW_KEY, slowMotion ? '1' : '0');
    });
    scenePage.append(option('Slow motion at a catch', slowBox, 'Time slows for a moment at each catch, and the one that wins a level is seen from the side', 'check'));

    const tabs = new Map<SettingsTab, HTMLButtonElement>();
    const showTab = (t: SettingsTab) => {
      settingsTab = t;
      store(SETTINGS_TAB_KEY, t);
      for (const [n, b] of tabs) {
        b.setAttribute('aria-selected', String(n === t));
        b.tabIndex = n === t ? 0 : -1;
      }
      pages.replaceChildren(page[t]);
    };
    for (const t of SETTINGS_TABS) {
      const b = el('button', '', t);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.addEventListener('click', () => showTab(t));
      tabBar.append(b);
      tabs.set(t, b);
    }
    tabBar.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const i = SETTINGS_TABS.indexOf(settingsTab) + (e.key === 'ArrowRight' ? 1 : -1);
      const next = SETTINGS_TABS[(i + SETTINGS_TABS.length) % SETTINGS_TABS.length];
      showTab(next);
      tabs.get(next)!.focus();
      e.stopPropagation();
    });
    refreshSettings = () => {
      soundBox.checked = sound.on;
      controls.refresh();
    };
    refreshSettings();
    showTab(settingsTab);

    show('Settings', [], [
      [backLabel, back],
      ['Defaults', () => {
        resetFalconOptions();
        controls.refresh();
      }],
    ], body);
    card.classList.add('controls');
    inSettings = back;
  };
  const openSettings = () => {
    if (inSettings) return;
    if (playing) settingsCard(play, 'Go on');
    else if (cardShown) settingsCard(cardShown);
  };
  settingsButton.addEventListener('click', () => {
    settingsButton.blur();
    openSettings();
  });
  // The choice of bird, each with its picture; choosing one briefs again.
  const birdChoice = () => {
    const row = el('div', 'falcon-birds');
    for (const kind of ['hawk', 'falcon'] as BirdKind[]) {
      const b = el('button', kind === bird ? 'chosen' : '');
      b.setAttribute('aria-pressed', String(kind === bird));
      const { box: viewBox, tip, path } = BIRD_PICTURES[kind];
      b.innerHTML = `<svg viewBox="${viewBox}" aria-hidden="true"><path transform="${tip}" d="${path}"/></svg>`;
      b.append(el('span', '', BIRD_NAMES[kind]));
      b.addEventListener('click', () => {
        if (kind === bird) return;
        bird = kind;
        store(BIRD_KEY, bird);
        showCameraLabel();
        brief();
      });
      row.append(b);
    }
    const box = el('div', '');
    box.append(row, el('p', 'falcon-ways', BIRD_WAYS[bird] + (bird === 'hawk' && !overLand ? ' Over the sea, a falcon is more at home.' : '')));
    return box;
  };
  // A row of choices, one of them chosen, for the free flight's briefing.
  const choiceRow = (label: string, names: string[], chosen: number, pick: (i: number) => void) => {
    const row = el('div', 'falcon-choice');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', label);
    row.append(el('span', '', label));
    names.forEach((name, i) => {
      const b = el('button', i === chosen ? 'chosen' : '', name);
      b.setAttribute('aria-pressed', String(i === chosen));
      b.addEventListener('click', () => {
        if (i === chosen) return;
        pick(i);
        store(FREE_KEY, JSON.stringify(freeChoice));
        freeBrief();
        (card.querySelector(`[aria-label="${label}"] button:nth-of-type(${i + 1})`) as HTMLButtonElement | null)?.focus();
      });
      row.append(b);
    });
    return row;
  };
  const freeBrief = () => {
    setUp();
    const here = FREE_PREY[FREE_LANDSCAPES[freeChoice.landscape]];
    const above = el('div', '');
    above.append(
      birdChoice(),
      choiceRow('Flock', FREE_SIZES.map((f) => f.name), freeChoice.size, (i) => { freeChoice.size = i; }),
      choiceRow('Rivals', FREE_RIVALS, freeChoice.hawks, (i) => { freeChoice.hawks = i; }),
      choiceRow('Over', FREE_LANDSCAPES, freeChoice.landscape, (i) => { freeChoice.landscape = i; }),
      choiceRow('Birds', here.map((name) => name + 's'), here.indexOf(freePrey()), (i) => { freeChoice.prey = here[i]; }),
    );
    show('Free flight', [
      'No clock and no goal: hunt, or just fly.',
    ], [
      ['Start', play],
    ], above);
    addCorners(freeBrief, levels);
    cardShown = freeBrief;
  };
  // What a level asks for, on its briefing.
  const goalText = (L: Level) => {
    const within = `within ${clock(L.seconds)}`;
    if (L.rule === 'high') return `Catch ${birdsText(L.goal, L.prey)} ${within}, each from a high dive: climb well above the flock first.`;
    if (L.rule === 'combo') return `Build a combo of ${L.goal} ${within}: catch again before the yellow bar runs out.`;
    if (L.rule === 'points') return `Score ${pointsText(L.goal)} points ${within}. Combos and high dives earn more.`;
    return `Catch ${birdsText(L.goal, L.prey)} ${within}${L.misses !== undefined ? `, with at most ${L.misses} missed dives` : ''}.`;
  };
  const brief = () => {
    if (learning) {
      tutorial();
      return;
    }
    if (free) {
      freeBrief();
      return;
    }
    const L = LEVELS[level];
    setUp();
    const best = loadStars()[level] ?? 0;
    const bestScore = loadNumbers(SCORES_KEY)[level] ?? 0;
    show(`Level ${level + 1}`, [
      goalText(L),
      ...(L.tip ? [L.tip] : []),
      ...(L.rivals ? [`${L.rivals === 1 ? `A ${L.land ? 'hawk' : 'falcon'} hunts` : `Two ${L.land ? 'hawks' : 'falcons'} hunt`} the same flock.`] : []),
      `★★★ within ${clock(L.stars[0])}, ★★ within ${clock(L.stars[1])}.` + (best ? ` Your best: ${starText(best)}${bestScore ? `, ${pointsText(bestScore)} points` : ''}` : ''),
    ], [
      ['Start', play],
    ], birdChoice());
    addCorners(brief, levels);
    cardShown = brief;
  };
  // The tutorial: a flight with no clock and a lesson at a time, each done by
  // doing it.
  const touching = () => document.body.classList.contains('falcon-touching');
  let turnedLeft = 0; // radians, this lesson
  let turnedRight = 0;
  let rested = 0; // seconds gliding, this lesson
  let ringed = 0; // seconds with a bird in the ring, this lesson
  let caughtBefore = 0; // the birds caught before this lesson
  const LESSONS: { text: () => string; done: () => boolean; stamina?: boolean }[] = [
    {
      text: () => (touching() ? 'Steer: slide your thumb left, then right.' : 'Steer: move the mouse left, then right. Or press ← and →.'),
      done: () => turnedLeft > 0.4 && turnedRight > 0.4,
    },
    {
      text: () => `Climb: ${touching() ? 'slide your thumb' : 'move the mouse'} ${falconOptions.invertClimb ? 'down' : 'up'}${touching() ? '' : ', or press ↑'}. It uses up stamina, the green bar.`,
      done: () => wings < 0.65 || falcon.pos[1] > CEILING - 0.45,
      stamina: true,
    },
    {
      text: () => 'Glide: fly level, or gently down, and the stamina comes back.',
      done: () => rested > 2 && wings > 0.85,
      stamina: true,
    },
    {
      text: () => 'Aim: from above the flock, point at a bird on its own until a gold ring marks it.',
      done: () => ringed > 0.5,
    },
    {
      text: () => `Catch it: ${touching() ? 'hold Dive' : falconOptions.gestures.press === 'dive' ? 'hold the mouse button or Space' : 'hold Space'} to dive, and keep steering after the bird as it dodges.`,
      done: () => caught > caughtBefore,
    },
  ];
  const showLesson = () => {
    turnedLeft = turnedRight = rested = ringed = praised = 0;
    caughtBefore = caught;
    const L = LESSONS[lesson];
    lessonBox.textContent = L.text();
    lessonBox.classList.remove('done');
    lessonBox.hidden = false;
    hud.classList.toggle('stamina', !!L.stamina);
  };
  const tutorial = () => {
    free = learning = true;
    lesson = 0;
    setUp();
    // The pointer doesn't steer in the view of the whole flock.
    if (mode() === 'overview') setCamera(CAMERAS.findIndex((c) => c.mode === 'behind'));
    hud.style.visibility = '';
    card.classList.remove('wide', 'controls');
    showLesson();
    play();
  };
  const teach = (dt: number) => {
    if (praised > 0) {
      praised -= dt;
      if (praised > 0) return;
      lesson++;
      if (lesson < LESSONS.length) showLesson();
      else taught();
      return;
    }
    if (turning < 0) turnedLeft -= turning * dt;
    else turnedRight += turning * dt;
    if (Math.sin(pitch) < CLIMBING) rested += dt;
    if (sighted()) ringed += dt;
    if (!LESSONS[lesson].done()) return;
    praised = PRAISE;
    lessonBox.textContent = `✓ ${['Well steered', 'Good climb', 'Rested', 'On target', 'Caught!'][lesson]}`;
    lessonBox.classList.add('done');
  };
  const taught = () => {
    store(LEARNT_KEY, '1');
    lessonBox.hidden = true;
    show('Ready to hunt', [
      'Birds in the thick of the flock are safe: go for those on their own.',
      touching() ? 'The button at the bottom right changes the camera.' : 'Tab changes the camera, T the time of day, W the clouds. Drag with the right button to look around.',
    ], [
      [`Level ${level + 1}`, () => {
        free = learning = false;
        brief();
      }],
      ['Again', tutorial],
      ['Levels', levels],
    ]);
  };
  const scoreLine = () => `${pointsText(score)} points${bestCombo > 1 ? `, best combo ×${bestCombo}` : ''}.`;
  const won = () => {
    const time = played;
    const last = level === LEVELS.length - 1;
    const stars = starsFor(LEVELS[level], time);
    const all = loadStars();
    const before = all[level] ?? 0;
    const better = stars > before;
    if (better) {
      all[level] = stars;
      store(STARS_KEY, JSON.stringify(Array.from(all, (n) => n ?? 0)));
    }
    score += Math.floor(Math.max(left, 0)) * TIME_POINTS;
    const scores = loadNumbers(SCORES_KEY);
    const bestScore = scores[level] ?? 0;
    if (score > bestScore) {
      scores[level] = score;
      store(SCORES_KEY, JSON.stringify(Array.from(scores, (n) => n ?? 0)));
    }
    const opens = before === 0 ? CHAPTERS.find((c) => c.after === level) : undefined;
    show(last ? 'The sky is yours' : 'Well flown!', [
      starText(stars) + (better && before > 0 ? ' · new best' : ''),
      `Level ${level + 1}: ${birdsText(caught, current().prey)} caught in ${clock(time)}.`,
      scoreLine() + (bestScore === 0 ? '' : score > bestScore ? ' New best!' : ` Your best: ${pointsText(bestScore)}.`),
      ...(opens ? [`New levels: ${opens.name}, ${opens.where}.`] : []),
      ...(stars < 3 ? [`${starText(stars + 1)} within ${clock(LEVELS[level].stars[3 - stars - 1])}.`] : []),
      ...(last ? [`All levels: ${all.reduce((a, n) => a + (n || 0), 0)} of ${3 * LEVELS.length} stars.`] : []),
    ], last
      ? [['Levels', levels], ['Play again', brief]]
      : [['Next level', () => { level++; brief(); }], ['Play again', brief], ['Levels', levels]]);
  };
  const lost = () => {
    const L = LEVELS[level];
    const got = L.rule === 'high' ? `${birdsText(high, current().prey)} caught from high dives; ${L.goal} needed.`
      : L.rule === 'combo' ? `Your best combo was ${bestCombo}; ${L.goal} needed.`
      : L.rule === 'points' ? `${pointsText(L.goal)} points needed.`
      : `${birdsText(caught, current().prey)} caught; ${L.goal} needed.`;
    show(left > 0 ? 'Too many misses' : "Time's up", [got, scoreLine()], [
      ['Try again', brief],
      ['Levels', levels],
    ]);
  };
  const pause = () => {
    show('Paused', [learning ? `Tutorial: step ${lesson + 1} of ${LESSONS.length}.` : free ? `Flying for ${clock(played)}, ${birdsText(caught, current().prey)} caught.` : `${clock(left)} left.`], [['Go on', play], ['Start over', brief], ['Levels', levels], ['Settings', () => settingsCard(pause)]]);
    cardShown = pause;
  };
  // The clouds, kept with the landing page's settings, as it keeps them.
  const setClouds = (c: number) => {
    settings.clouds = c;
    levelClouds = null;
    saveSettings({ ...loadSettings(defaultsFor(MODE_3D), STORAGE_KEY), clouds: settings.clouds }, STORAGE_KEY);
  };
  const setWind = (w: number) => {
    settings.wind = w;
    levelWind = null;
    saveSettings({ ...loadSettings(defaultsFor(MODE_3D), STORAGE_KEY), wind: settings.wind }, STORAGE_KEY);
  };
  // The detail, kept with the landing page's settings too, and drawn at once.
  const setDetail = (d: number) => {
    settings.detail = d;
    if (flock) flock.settings.detail = d;
    saveSettings({ ...loadSettings(defaultsFor(MODE_3D), STORAGE_KEY), detail: settings.detail }, STORAGE_KEY);
  };

  const STEER_KEYS = ['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '];
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if ((e.target as HTMLElement | null)?.closest?.('select, input')) {
      if (e.key !== 'Escape') return;
    }
    if (key === 'm') {
      sound.setOn(sound.justStarted || !sound.playing);
      refreshSettings();
    } else if (key === 's') {
      if (inSettings) inSettings();
      else openSettings();
    } else if (e.key === 'Tab' && !e.shiftKey && playing) {
      e.preventDefault();
      switchCamera();
    } else if (key === 't') {
      // The level's own sky, then each named sky, then the clock, then the level's again.
      const at = skyHour === null ? -1 : skyHour === 'clock' ? PRESETS.length : PRESETS.findIndex((p) => p.hour === skyHour);
      const next = at + 1;
      skyHour = next < PRESETS.length ? PRESETS[next].hour : next === PRESETS.length ? 'clock' : null;
      showToast(`Sky: ${skyHour === null ? "The level's own" : skyHour === 'clock' ? 'Clock' : PRESETS[next].name}`);
    } else if (key === 'w') {
      setClouds(nextClouds(cloudsNow()));
      showToast(`Clouds: ${CLOUDS[settings.clouds]}`);
    } else if (e.key === 'Escape' && inSettings) {
      inSettings();
    } else if (e.key === 'Escape' && playing) {
      pause();
    } else if (STEER_KEYS.includes(key) && playing) {
      e.preventDefault();
      keys.add(key);
      if (key !== ' ') keysLead = true;
    }
  });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());

  // The falcon's flight. It turns and tips no faster than it can, picks up
  // or loses speed gradually, levels out by itself, and is turned back from
  // the edges of where it may fly and pulled up off the sea.
  const fly = (dt: number) => {
    const held = (...k: string[]) => k.some((key) => keys.has(key));
    const flying = playing && !cinema; // by the player's hand
    const folding = flying && diveHeld(); // it means to dive, and tips down to
    const diving = folding && (Math.sin(pitch) < -DIVE_FALLS || speed > DIVE_COASTS * flight().cruise);
    if (diving && !falcon.diving) {
      divedFrom = falcon.pos[1];
      nearest = missedAt = Infinity;
      striking = false;
    } else if (!diving && falcon.diving) {
      if (nearest < CLOSE) missedAt = flown + WORD_COMES;
      if (striking && divedFrom - falcon.pos[1] > MISS_FALLS) emptyAt = flown + WORD_COMES;
      striking = false;
    }
    if (diving) divedFrom = Math.max(divedFrom, falcon.pos[1]);
    falcon.diving = diving;
    // Diving, it keeps its eye on a bird that jinks off its line, if the
    // player steers after it: the ring holds over a wider cone.
    falcon.aim = diving ? Math.min(2 * current().aim.cone, 0.5) : current().aim.cone;
    flown += dt;
    const target = diving ? sighted() : null;
    if (target) nearest = Math.min(nearest, target.distance);
    if (target && flying) striking = true;
    // From the moment it folds its wings it keeps to one bird.
    const marked = folding ? sighted() : null;
    falcon.lock = marked?.at ?? null;
    dived += ((diving ? 1 : 0) - dived) * Math.min(3 * dt, 1);
    const [x, y, z] = falcon.pos;

    // Turning: left is toward smaller yaw.
    const steerKeys = (held('arrowleft') ? 1 : 0) - (held('arrowright') ? 1 : 0);
    const climbKeys = (held('arrowup') ? 1 : 0) - (held('arrowdown') ? 1 : 0);
    const pointing = stick.on && !keysLead && !looker?.mouse && !cinema && mode() !== 'overview';
    const steer = steerKeys || (pointing ? -stick.x : 0);
    const f = flight();
    const rate = diving ? f.diveTurn : f.turn;
    let wantTurn = -steer * rate;
    const out = Math.hypot(x, z);
    if (out > SOFT) {
      // Far out, it is turned back toward the middle, the further out the harder.
      const back = angleTo(yaw, Math.atan2(-z, -x));
      if (Math.abs(back) > 0.25) wantTurn = mix(wantTurn, Math.sign(back) * f.turn, smooth((out - SOFT) / (ROAM - SOFT)));
    }
    // Climbing and sinking, as the player asks.
    const climb = climbKeys || (pointing ? stick.y * (falconOptions.invertClimb ? -1 : 1) : 0);
    // The homing helps a hand that steers after the ringed bird, and for a
    // while after: a dive just held flies where it was pointed, and one
    // steered away from the bird, or to and fro, loses the help.
    const moved = [steer - steered[0], climb - steered[1]];
    steered = [steer, climb];
    if (!target) hand = Math.max(hand - dt / HAND_LASTS, 0);
    else {
      const ex = -angleTo(yaw, target.yaw); // where the bird is from its nose: left, and up
      const ey = target.pitch - pitch;
      const e = Math.max(Math.hypot(ex, ey), HAND_NEAR);
      const toward = (steer * ex + climb * ey) / e;
      const nudge = steerKeys || climbKeys ? 0 : Math.max((moved[0] * ex + moved[1] * ey) / e, 0);
      hand += (toward > 0.2 ? HAND_GAINS * (toward - 0.2) : toward < -0.2 ? HAND_LOSES * toward : 0) * dt;
      // With the bird dead ahead there is nothing to steer: the help stays.
      hand += (toward > 0 ? HAND_MOVES * nudge : 0) - dt / HAND_LASTS * Math.min(Math.hypot(ex, ey) / HAND_OFF, 1);
      hand = Math.max(0, Math.min(1, hand));
    }
    const homing = current().aim.homing * Math.min(1.5 * hand, 1);
    // Steered after, a bird can't shake it off so well.
    falcon.jink = current().jink * (1 - HAND_HOLDS * hand);
    falcon.reach = REACH * (1 + HAND_REACH * hand);
    if (target) wantTurn += Math.max(-homing, Math.min(homing, angleTo(yaw, target.yaw) * 6));
    turning += (wantTurn - turning) * Math.min(5 * dt, 1);
    yaw += turning * dt;
    bank += (-turning / f.turn * BANK - bank) * Math.min(4 * dt, 1);
    falcon.bank = bank; // drawn rolled into the turn, as the hawks are

    // Fast, it can zoom up steeply on its speed.
    const zoom = smooth((speed - f.cruise) / (ZOOM_FULL * f.cruise));
    const steepest = mix(f.climb, ZOOM_PITCH, zoom);
    // Diving, a little climb only lifts the stoop a little.
    let wantPitch = climb !== 0 ? (diving ? mix(-STOOP, Math.sign(climb) * f.climb, Math.abs(climb)) : climb * (climb > 0 ? steepest : f.climb)) : folding ? (marked ? Math.min(marked.pitch, speed > DIVE_COASTS * f.cruise ? ZOOM_PITCH : -DIVE_TIPS) : -STOOP) : 0;
    if (target && homing > 0) wantPitch = pitch + Math.max(-homing * dt, Math.min(homing * dt, target.pitch - pitch)) + climb * PITCH_RATE * dt;
    // Its wings tired out, it can only fly level or glide down, or zoom up on its speed.
    if (tired) wantPitch = Math.min(wantPitch, ZOOM_PITCH * zoom);
    if (y > CEILING - 0.4) wantPitch = Math.min(wantPitch, -0.25 * smooth((y - CEILING + 0.4) / 0.3));
    // Low over the ground, it pulls up.
    if (y < floor + 0.4 && wantPitch < 0.1) wantPitch = mix(wantPitch, 0.1, smooth((floor + 0.4 - y) / 0.35));
    pitch += Math.max(-PITCH_RATE * dt, Math.min(PITCH_RATE * dt, wantPitch - pitch));

    // Climbing, it flaps, which tires its wings, the steeper the faster;
    // flying level rests them, gliding down or diving more quickly. Zooming
    // up on its speed, it hardly beats them.
    const rise = Math.sin(pitch);
    // In rising air it soars: it rests its wings as if gliding, and rises with the air.
    const upSlope = slopeLift(x, y, z);
    const lift = thermals.liftAt(x, y, z) + upSlope;
    soaring = lift > 0.03;
    if (flying && upSlope > 0.08 && !toldOfSlope) {
      toldOfSlope = true;
      showToast('Slope lift: the wind rises up the slope here. Turn into it to hang there', 3.5);
    } else if (flying && lift - upSlope > 0.08 && !toldOfLift) {
      toldOfLift = true;
      showToast('Rising air: circle round its middle, where the arrow points, to climb for free', 3.5);
    }
    const flapping = flying && rise > CLIMBING && zoom < 1;
    if (flapping) {
      wings = Math.max(wings - (dt / f.climbTime) * (current().heat ?? 1) * (rise / Math.sin(f.climb)) * (1 - zoom), 0);
      if (wings === 0) tired = true;
      if (tired && !toldOfTired) {
        toldOfTired = true;
        showToast(current().airOnly ? 'Out of stamina: find rising air' : 'Out of stamina: glide', 3);
      } else if (wings < 0.6 && !toldOfStamina) {
        toldOfStamina = true;
        showToast(current().airOnly ? 'Only rising air restores stamina' : 'Glide to regain stamina', 3);
      }
    } else if (playing && (soaring || !current().airOnly)) {
      wings = Math.min(wings + dt / (diving || soaring || rise < -CLIMBING ? f.glideRest : f.levelRest), 1);
      if (tired && wings >= RESTED) tired = false;
    }
    falcon.flapping = flapping && !diving && zoom < 0.5;

    const own = f.cruise * (1 - f.climbLoss * Math.max(rise, 0));
    const want = diving ? mix(own, f.dive * (1 + f.drop * Math.max(-rise, 0)), Math.min(Math.max(-rise, 0) / DIVE_SLOPE, 1)) : own;
    if (speed > want) {
      // Faster than it flies on its own wings: climbing, gravity takes its
      // speed, and the air takes a little more, until it flies as it would.
      speed = Math.max(speed - (GRAVITY * Math.max(rise, 0) + DRAG * (speed - want)) * dt, want);
    } else speed += (want - speed) * Math.min(EASE * dt, 1);
    const dir = heading();
    let pos: Vec3 = add([x, y, z], dir, speed * dt);
    pos[1] += lift * dt;
    let leaning = 0;
    if (target && target.distance < SWERVE_FROM) {
      const to = target.at.map((v, i) => v - pos[i]);
      const ahead = to[0] * dir[0] + to[1] * dir[1] + to[2] * dir[2];
      const side = to.map((v, i) => v - dir[i] * ahead) as Vec3;
      const off = Math.hypot(...side);
      if (ahead > 0 && off > 1e-4) {
        const most = SWERVE * Math.min(1.5 * hand, 1);
        const pace = Math.min(most, off * 10);
        pos = add(pos, side, (pace * dt) / off);
        leaning = (-Math.sign(angleTo(yaw, target.yaw)) * SWERVE_LEAN * (pace / SWERVE) * Math.hypot(side[0], side[2])) / off;
      }
    }
    swerving += (leaning - swerving) * Math.min(8 * dt, 1);
    // The gusts carry it downwind, now harder, now hardly at all.
    const gusts = current().gusts ?? 0;
    if (playing && gusts > 0 && flock) {
      const [wx, wz] = flock.wind;
      const w = Math.hypot(wx, wz);
      const blows = smooth(0.5 + 0.5 * Math.sin(played * 0.7) + 0.35 * Math.sin(played * 1.9 + 1));
      if (w > 0) pos = add(pos, [wx / w, 0.25 * Math.sin(played * 2.6), wz / w], GUST * gusts * blows * dt);
    }
    if (pos[1] < floor) {
      pos[1] = floor;
      pitch = Math.max(pitch, 0);
    } else if (pos[1] > CEILING) {
      pos[1] = CEILING;
      pitch = Math.min(pitch, 0);
    }
    const r = Math.hypot(pos[0], pos[2]);
    if (r > ROAM) pos = [pos[0] / r * ROAM, pos[1], pos[2] / r * ROAM];
    falcon.pos = pos;
    falcon.vel = heading().map((v) => v * speed);
    falcon.stoop = diving && pitch < -0.15;
    // Stooping, its wings fold back (as the hawks' do; see fold in flock.wgsl).
    falcon.fold = (falcon.fold ?? 0) + ((falcon.stoop ? 1 : 0) - (falcon.fold ?? 0)) * Math.min(4 * dt, 1);
    const since = flown - grabbed;
    falcon.strike = smooth(since / STRIKE_OUT) * (1 - smooth((since - STRIKE_HOLDS) / STRIKE_IN));
    falcon.bank = bank + swerving + STRIKE_LEAN * grabSide * falcon.strike;
    falcon.caught = lastCatch;
    falcon.ownEyes = !cinema && mode() === 'eye';
    if (onContact && since >= GRAB) {
      onContact();
      onContact = null;
      sound.cry(0, true); // not before: it dives in silence
      shedPlumes();
    }
    // A rival's catch leaves a few feathers too, once the bird is in its feet.
    for (let k = 1; flock && k < flock.predatorCount; k++) {
      const rival = flock.predatorAt(k);
      if (!rival || rival.caught <= rivalCaught[k] || flock.flown - rival.caught < GRAB) continue;
      rivalCaught[k] = rival.caught;
      shedPlumes(rival.pos, rival.vel);
    }
    for (const f of plumes) {
      f.age += dt;
      const slow = Math.exp(-3 * dt);
      f.vel = [f.vel[0] * slow, (f.vel[1] + 0.06) * slow - 0.06, f.vel[2] * slow]; // they sink slowly
      f.at = add(f.at, f.vel, dt);
    }
    while (plumes.length && plumes[0].age > PLUME_LASTS) plumes.shift();
    falcon.phase = (falcon.phase + Math.PI * 2 * (diving ? 3.2 : 2.2) * dt) % (Math.PI * 2);
  };

  // A few feathers, knocked out of a bird as it is taken, left in the air.
  const PLUME_LASTS = 1.6;
  const plumes: { at: Vec3; vel: Vec3; age: number; turn: number; spin: number; size: number }[] = [];
  const rivalCaught = [0, 0, 0, 0, 0]; // when each bird of prey last caught one
  const shedPlumes = (at = add(falcon.pos as Vec3, heading(), falcon.ownEyes ? 0.12 : 0.03), flying = falcon.vel as Vec3) => {
    const any = () => Math.random() * 2 - 1;
    for (let i = 0; i < 9; i++) {
      const vel = add(flying.map((v) => v * (0.75 + 0.3 * Math.random())) as Vec3, [any(), any(), any()], 0.22);
      plumes.push({ at, vel, age: 0, turn: Math.random() * 6.3, spin: any() * 5, size: 0.008 + 0.007 * Math.random() });
    }
  };
  const drawPlumes = (pen: CanvasRenderingContext2D, height: number) => {
    for (const f of plumes) {
      const p = onPage(f.at);
      const d = add(f.at, pose.eye, -1);
      const along = d[0] * pose.ahead[0] + d[1] * pose.ahead[1] + d[2] * pose.ahead[2];
      if (!p || along < 0.04) continue;
      const long = Math.min(f.size * height / 2 / Math.tan(pose.fov / 2) / along, cinema ? 80 : 40);
      pen.save();
      pen.translate(p[0], p[1]);
      pen.rotate(f.turn + f.spin * f.age);
      pen.scale(1, 0.55 + 0.45 * Math.sin(f.age * 7 + f.turn)); // it flutters
      pen.globalAlpha = 0.9 * (1 - smooth((f.age - 0.8) / (PLUME_LASTS - 0.8)));
      pen.fillStyle = '#e9dcc3';
      pen.beginPath();
      pen.moveTo(-long / 2, 0);
      pen.quadraticCurveTo(0, -long * 0.32, long / 2, 0);
      pen.quadraticCurveTo(0, long * 0.16, -long / 2, 0);
      pen.fill();
      pen.restore();
    }
  };

  // Each camera's pose this frame.
  const banked = (dir: Vec3, roll: number): Vec3 => {
    const side = norm([dir[2], 0, -dir[0]]); // the falcon's left
    const up = norm(add([0, 1, 0], dir, -dir[1])); // up, square to dir
    return norm(add(up.map((v) => v * Math.cos(roll)) as Vec3, side, Math.sin(roll)));
  };
  // Diving, the air buffets it: a shake, faster than its wings, the stronger
  // the faster it goes (-1 to 1 each way, at full speed).
  const buffet = (): Vec3 => {
    const k = dived * Math.min(speed / DIVE, 1.3);
    const t = flown;
    return [k * (Math.sin(t * 23) + Math.sin(t * 37 + 1)) / 2, k * (Math.sin(t * 29 + 2) + Math.sin(t * 41)) / 2, k * Math.sin(t * 31 + 4)];
  };
  // `real` is the time that passed on the wall, more than dt in slow motion.
  const poseFor = (dt: number, real: number): Pose => {
    if (!looker && performance.now() > lookUntil) head.ease(real);
    const dir = heading();
    const at = falcon.pos as Vec3;
    if (cinema) {
      // From the side, a little below and in front, drifting forward and closer.
      cinema.dir = norm(mixV(cinema.dir, dir, 1 - Math.exp(-6 * dt)));
      const [x, , z] = cinema.dir;
      const ahead = norm([x, 0, z]);
      const side: Vec3 = [ahead[2] * cinema.side, 0, -ahead[0] * cinema.side];
      const t = smooth(cinema.t / CINEMA);
      const eye = add(add(add(at, side, 0.33 - 0.12 * t), ahead, 0.14 + 0.06 * t), [0, 1, 0], -0.07 + 0.015 * t);
      eye[1] = Math.max(eye[1], floor);
      return { eye, ahead: norm(add(add(at, [0, 1, 0], 0.03 - 0.045 * t), eye, -1)), up: [0, 1, 0], fov: (48 - 8 * t) * DEG };
    }
    switch (mode()) {
      case 'behind': {
        behindDir = norm(mixV(behindDir, dir, 1 - Math.exp(-3.5 * dt)));
        const back = 0.55 - 0.15 * dived;
        const eye = add(add(at, behindDir, -back), [0, 1, 0], 0.13 - 0.04 * dived);
        const ahead = head.turned(norm(add(add(at, behindDir, 0.6), eye, -1)));
        return { eye: add(eye, buffet(), 0.004), ahead, up: banked(ahead, bank * 0.5 * head.lean + 0.012 * buffet()[0]), fov: (56 + 24 * dived) * DEG };
      }
      case 'eye': {
        eyeDir = norm(mixV(eyeDir, dir, 1 - Math.exp(-10 * dt)));
        const ahead = head.turned(eyeDir);
        return { eye: add(add(at, dir, 0.03), buffet(), 0.002), ahead, up: banked(ahead, bank * 0.8 * head.lean + 0.015 * buffet()[0]), fov: (68 + 22 * dived) * DEG };
      }
      default: {
        orbit.update(real, 3);
        const eye = orbit.eye;
        return { eye, ahead: norm(eye.map((v) => -v) as Vec3), up: [0, 1, 0], fov: 50 * DEG };
      }
    }
  };
  const moveCamera = (dt: number, real: number) => {
    const goal = poseFor(dt, real);
    if (from && moved < 1) {
      moved = Math.min(moved + real / (cinema ? CINEMA_SWING : SWITCH_TIME), 1);
      const t = smooth(moved);
      pose = {
        eye: mixV(from.eye, goal.eye, t),
        ahead: norm(mixV(from.ahead, goal.ahead, t)),
        up: norm(mixV(from.up, goal.up, t)),
        fov: from.fov + (goal.fov - from.fov) * t,
      };
    } else {
      pose = goal;
      from = null;
    }
    // Behind the falcon, the camera stays above the ground too.
    const overview = !cinema && mode() === 'overview';
    if (!overview && pose.eye[1] < floor) pose = { ...pose, eye: [pose.eye[0], floor, pose.eye[2]] };
    rig.eye = pose.eye;
    rig.ahead = pose.ahead;
    rig.up = pose.up;
    rig.fov = pose.fov;
    rig.near = overview ? Math.max(0.05, orbit.distance - 4) : 0.01;
    rig.far = overview ? orbit.distance + 6 : 10;
    rig.distance = overview ? orbit.distance : 3.4;
    rig.boxAlpha = overview ? orbit.boxAlpha : 0;
    // The arrow gives way to the aim's dot only while the pointer steers: not
    // under a card, nor with the pointer set to do nothing.
    canvas.style.cursor = overview ? 'grab' : playing && falconOptions.gestures.move === 'steer' ? 'none' : 'default';
    if (flock) {
      // Through its eyes, the falcon itself is not drawn.
      const near = Math.hypot(...([0, 1, 2].map((k) => pose.eye[k] - falcon.pos[k]) as Vec3));
      flock.hideFalcon = near < 0.06;
      flock.sea = [pose.eye[0] / eyeHeight, pose.eye[2] / eyeHeight, Math.max(pose.eye[1] - SEA, 0.003) / eyeHeight];
      // The thermals' cumuli, their flat bases a little above the ceiling.
      const cu = flock.cumulus;
      cu.fill(0);
      cu[0] = (CLOUD_BASE - SEA) / eyeHeight;
      let n = 0;
      for (const [x, z, wide, grown] of thermals.cumuli()) {
        if (n >= 5) break;
        cu.set([x / eyeHeight, z / eyeHeight, wide / eyeHeight, grown], 4 + n * 4);
        n++;
      }
      cu[1] = n;
    }
  };

  const step = (real: number) => {
    const L = current();
    // In slow motion everything slows, the clock too; only the cameras' moves don't.
    let pace = 1;
    if (playing && cinema) {
      pace = cinemaPace(cinema.t);
      cinema.t += real;
    } else if (playing && slowMotion) {
      pace = mix(SLOW_PACE, 1, smooth((sinceCatch - SLOW_HOLDS) / SLOW_EASES));
      sinceCatch += real;
    }
    const dt = real * pace;
    if (playing) {
      // Its goal reached, the clock stops, and the last catch is seen before the card.
      const done = !learning && !free && reached(L) >= L.goal;
      if (!done) {
        left -= dt;
        played += dt;
      }
      if (L.until !== undefined) hour = mix(L.hour, L.until, Math.min(played / L.seconds, 1));
      if (!done) stepScore(dt);
      if (learning) teach(dt);
      else if (free) { /* no end */ } else if (done) {
        if (cinema) {
          if (cinema.t > CINEMA) cinemaOver();
        } else if (flown - grabbed > GRAB_SHOWS) won();
      }
      else if (L.misses !== undefined && missed > L.misses) lost();
      else if (left <= 0) lost();
    }
    // The flock flies on behind the cards, and the falcon glides about.
    const sky = underClouds(skyAt(skyNow()), cloudsNow(), windNow());
    thermals.weather(!free && L.land ? underClouds(skyAt(hour), L.clouds ?? 1, L.wind) : sky);
    thermals.step(dt);
    fly(dt);
    moveCamera(dt, real);
    if (flock) {
    // A real bird of the Kind menu keeps the sky's colour: its plumage gives way to it in the dark (fs_species).
    if (settings.birdColour >= 0 && speciesOf(settings.birdColour) < 0) sky.bird = rgbFromNumber(settings.birdColour);
      sound.setWeather(sky.wind, sky.rain);
      flock.frame(dt, sky, rig);
    }
  };

  const MOTES = 110;
  const drawRush = () => {
    if (!rushPen) return;
    const w = innerWidth;
    const h = innerHeight;
    const ratio = Math.min(devicePixelRatio, 2);
    if (rush.width !== Math.round(w * ratio) || rush.height !== Math.round(h * ratio)) {
      rush.width = Math.round(w * ratio);
      rush.height = Math.round(h * ratio);
    }
    rushPen.setTransform(ratio, 0, 0, ratio, 0, 0);
    rushPen.clearRect(0, 0, w, h);
    // What the thermals carry up, circling.
    if (thermals.active) {
      const eye = pose.eye;
      for (const [at, shows] of thermals.specks(eye)) {
        const p = onPage(at);
        if (!p || p[0] < -4 || p[1] < -4 || p[0] > w + 4 || p[1] > h + 4) continue;
        const off = Math.hypot(at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]);
        const a = shows * 0.8 * (1 - smooth((off - 2.8) / 1.7)) * smooth(off / 0.08);
        if (a < 0.02) continue;
        // Dark, as seeds and insects are against the sky and the fields.
        rushPen.fillStyle = `rgba(52, 40, 30, ${a.toFixed(3)})`;
        const size = Math.max(1.4, Math.min(3.5, 1.6 / off));
        rushPen.fillRect(p[0] - size / 2, p[1] - size / 2, size, size);
      }
    }
    drawPlumes(rushPen, h);
    const strength = mode() === 'overview' || !playing || cinema ? 0 : dived * Math.min(speed / DIVE, 1.3);
    rush.style.setProperty('--rush', strength.toFixed(3));
    sound.rush(strength);
    if (strength < 0.02) return;
    const eye = pose.eye;
    const ahead = pose.ahead;
    const side = norm([ahead[2], 0, -ahead[0]]);
    const up = norm(add([0, 1, 0], ahead, -ahead[1]));
    const vel = falcon.vel as Vec3;
    while (motes.length < MOTES) motes.push([NaN, 0, 0]); // placed below
    rushPen.lineCap = 'round';
    for (let i = 0; i < motes.length; i++) {
      let m = motes[i];
      const d = add(m, eye, -1);
      const along = d[0] * ahead[0] + d[1] * ahead[1] + d[2] * ahead[2];
      if (!(along > 0.06) || Math.hypot(...d) > 1.5) {
        // Behind us now, or never placed: a new one ahead, in the view.
        const far = 0.25 + Math.random() * 1.1;
        const spread = far * 0.75;
        m = motes[i] = add(add(add(eye, ahead, far), side, (Math.random() * 2 - 1) * spread), up, (Math.random() * 2 - 1) * spread * 0.7);
        continue; // drawn from the next frame, so it does not pop in streaked
      }
      const a = onPage(m);
      const b = onPage(add(m, vel, 0.07));
      if (!a || !b) continue;
      const near = 1 - Math.min(along / 1.4, 1);
      const fadeIn = Math.min((1.35 - along) / 0.3, 1); // far ones come in softly
      rushPen.strokeStyle = `rgba(255, 238, 222, ${(0.45 * strength * near * fadeIn).toFixed(3)})`;
      rushPen.lineWidth = 0.6 + 1.6 * near;
      rushPen.beginPath();
      rushPen.moveTo(a[0], a[1]);
      rushPen.lineTo(b[0], b[1]);
      rushPen.stroke();
    }
  };

  const SLOPE_FULL = 0.2; // world units a second of slope wind that fill the bar
  const drawAir = () => {
    const [x, y, z] = falcon.pos;
    const near = playing ? thermals.around(x, y, z) : null;
    const upSlope = playing ? slopeLift(x, y, z) : 0;
    const onSlope = upSlope > 0.03 && upSlope > (near ? thermals.liftAt(x, y, z) : 0);
    airBox.hidden = (!near && !onSlope) || !!cinema;
    if (airBox.hidden) return;
    const middle = !onSlope && near!.middle;
    airBox.classList.toggle('middle', middle);
    airArrow.hidden = onSlope || middle;
    airText.textContent = onSlope ? 'Slope wind' : middle ? 'Middle of the rising air' : near!.fill > 0.02 ? 'Rising air' : 'Rising air nearby';
    airFill.style.width = `${(onSlope ? Math.min(upSlope / SLOPE_FULL, 1) : near!.fill) * 100}%`;
    if (airArrow.hidden) return;
    // As seen from the camera: up is ahead.
    const [ax, , az] = pose.ahead;
    const [tx, tz] = near!.to;
    airArrow.style.transform = `rotate(${Math.atan2(tz * ax - tx * az, tx * ax + tz * az)}rad)`;
  };

  levels();

  let last = performance.now();
  const tick = (now: number) => {
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    step(dt);
    const L = current();
    hudStars.textContent = free ? '' : starText(starsFor(L, played));
    hudCaughtText.data = learning ? `Step ${Math.min(lesson + 1, LESSONS.length)} of ${LESSONS.length}` : free ? `${caught} caught` : reachedText(L);
    barLabel.textContent = L.rule ? 'Goal' : 'Caught';
    hudScore.textContent = learning || L.rule === 'points' ? '' : ` · ${pointsText(score)}`;
    comboLabel.textContent = combo > 0 ? `Combo ×${combo}` : 'Combo';
    comboLabel.classList.toggle('on', combo > 1);
    comboFill.style.width = `${(comboLeft / comboTime()) * 100}%`;
    hudTime.textContent = learning ? '' : clock(free ? played : left);
    hudTime.classList.toggle('short', playing && !free && left < 10);
    barFill.style.width = `${Math.min((L.rule === 'combo' ? combo : reached(L)) / L.goal, 1) * 100}%`;
    wingFill.style.width = `${(wings * 100).toFixed(1)}%`;
    wingMeter.classList.toggle('spent', tired);
    wingMeter.classList.toggle('low', !tired && wings < 0.25);
    wingMeter.classList.toggle('soaring', playing && soaring);
    wingLabel.classList.toggle('tired', tired);
    drawAir();
    drawRush();
    drawAim();
    // Seen from afar, a ring round the falcon, so it isn't lost among the birds.
    const at = mode() === 'overview' && !cinema ? onPage(falcon.pos as Vec3) : null;
    ring.hidden = !at;
    if (at) {
      ring.style.left = `${at[0]}px`;
      ring.style.top = `${at[1]}px`;
      ring.classList.toggle('diving', falcon.diving);
    }
    // The bird it has its eye on.
    const eyeOn = sighted();
    const at2 = eyeOn ? onPage(eyeOn.at) : null;
    lock.hidden = !at2 || !playing || !!cinema;
    if (at2) {
      lock.style.left = `${at2[0]}px`;
      lock.style.top = `${at2[1]}px`;
      lock.classList.toggle('diving', falcon.diving);
    }
    frame = document.hidden ? 0 : requestAnimationFrame(tick);
  };
  let frame = requestAnimationFrame(tick);
  whenDrawn(gpu);
  let tuning = false;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
      if (playing && !tuning) pause();
    } else if (frame === 0) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  });

  if (import.meta.env.DEV) {
    Object.assign(window, {
      falconGame: {
        falcon,
        keys,
        get caught() { return caught; },
        get prey() { return sighted(); },
        get camera() { return mode(); },
        get ahead() { return pose.ahead; },
        get yaw() { return yaw; },
        set yaw(a: number) { yaw = a; },
        get pitch() { return pitch; },
        set pitch(a: number) { pitch = a; },
        slopeLift,
        thermals,
        onPage,
        scoreCatch,
        get cinema() { return cinema?.t ?? null; },
        get flown() { return flown; },
        get playing() { return playing; },
        get lift() { const [x, y, z] = falcon.pos; return slopeLift(x, y, z); },
        get level() { return level; },
        get wings() { return wings; },
        get score() { return { score, combo, bestCombo, high, missed }; },
        get reached() { return reached(current()); },
        get hour() { return hour; },
        get lesson() { return learning ? lesson : -1; },
        set level(n: number) { level = n; brief(); },
        start() { (card.querySelector('.herd-buttons button') as HTMLButtonElement | null)?.click(); },
        // Plays on at 60 frames a second, for tuning with a bot: steer(t) is called each frame.
        async advance(seconds: number, steer?: (t: number) => void) {
          tuning = true;
          for (let k = 0; k < seconds * 60 && playing; k++) {
            steer?.(played);
            step(1 / 60);
            if (k % 6 === 5) await gpu.device.queue.onSubmittedWorkDone();
          }
          tuning = false;
          return { caught, played, playing };
        },
      },
    });
  }
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function showMessage(text: string): void {
  const m = document.getElementById('message')!;
  m.textContent = text;
  m.hidden = false;
}

start().catch((err: unknown) => showMessage(err instanceof Error ? err.message : String(err)));
