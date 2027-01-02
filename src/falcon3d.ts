import './style.css';
import { createAbout } from './about';
import { Plunge, type PlungeWorld, type Waters } from './plunge';
import { Raft, type Waters as Swimmers } from './raft';
import { HARE_HIGH as HARE_TALL } from './hare-mesh';
import { marshAt, marshHeight, marshHides, marshOpen } from './marsh-map';
import './herding.css';
import { padChoose, padMove, readPad, type Way } from './gamepad';
import './falcon.css';
import { LAND_WAIT, bakeAhead, prepareGpu, whenDrawn } from './loader';
import { WaitBar } from './wait-bar';
import { note, startDiagnostics } from './diag';
import { DETAILS, Flock, type FlockGroup, LANDSCAPES, MODE_3D, OFFERED_LANDSCAPES, PREDATOR_SIZE_3D, defaultsFor, kindSize, type Falcon, type FlockSettings } from './flock';
import { WheelKind, allowTilt, canTilt, createControlsPage, dragSign, falconOptions, resetFalconOptions, type Aim } from './controls';
import { OVER_SEA, OrbitCamera, Rig, type Vec3 } from './camera';
import { Flyby, Head, OUTSIDE, outsideView } from './raptor-camera';
import { BIRD_COLOURS, loadSettings, saveSettings } from './panel';
import { Wet } from './wet';
import { RAPTORS, beatRate, climbRest, raptor, type RaptorId } from './raptors';
import { GROUND_SIZE, Rests, groundThere, sillsOf, type Rest } from './rests';
import type { Sills } from './perches';
import { skerryHeight } from './skerry';
import { speciesOf } from './species-mesh';
import { CLOUD_ORDER, PRESETS, WINDS, clockHour, cloudsName, nextClouds, rgbFromNumber, skyAt, underClouds } from './sky';
import { AUTUMN, SEASONS, SEASONS_DRAWN, SPRING, WINTER, autumnIn, nextSeason, seasonDrawn, springIn, winterIn } from './season';
import { FlockSound } from './sound';
import { agedRipples, rippleShape, splashOn, type Ripple } from './ripples';
import { Cliffs, SEA_BREEZE } from './cliffs';
import { Thermals } from './thermals';

// Falcon 3D: Falcon flown in three dimensions, over the sea, the hills and
// the mountains, from one sunset to the next.
// The arrows steer (left and right turn, up and down climb and sink) and
// Space attacks, which is when it catches. It dives on a bird below it, for
// as long as there is height to spend on it, the steeper the faster; and if
// its kind does so, it sprints after one about level with it, for as long as
// its wings last. A ring marks only birds it could get to. As in Falcon, a
// bird in the thick of the flock is safe: split one off first. Tab changes the
// camera: behind the falcon, through its eyes, or the landing page's view of
// the whole flock.
// As on the landing page, T changes the time of day and W the clouds.

// Birds feeding or resting on the ground, to be come at unseen (see stalk).
// `goal` counts the approaches that end in a catch.
interface Flush {
  bird: RaptorId; // lent for the level: winning it opens nothing
  sees?: number; // how far off they see, times as far as SEES
  unawares?: number; // and how near it must be when they do, or they get away
  wide?: number; // how far out from the middle they feed, if not FLUSH_WIDE
  lookouts?: number; // how many stand at the edge, heads up, facing out
  second?: number; // the share of them feeding in the next field, past a hedge
}

// A hunt for one hare on its own (see moveHare): where it may sit, and how it
// runs, as shares of the usual.
interface Hare {
  spots: [number, number][]; // each with ground near it to hide behind
  dash?: number; // how fast it dashes
  turns?: number; // how long it holds each leg of its zigzag
  tires?: number; // a ptarmigan's: seconds of flight till it is slow
  drops?: number; // and after how many it drops into the snow again, if it can
}

interface Level {
  raft?: Swimmers; // the prey sits on the sea, taken with the white-tailed eagle (raft.ts)
  fish?: Waters; // the prey is fish, taken from a lake with the osprey (plunge.ts); `goal` is in points
  flush?: Flush;
  hare?: Hare; // the prey is one hare, and everything is drawn and flown to its size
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
  rival?: RaptorId; // the kind they are, where not that
  // Its eye for prey: how far off its heading (radians) and how far away a
  // bird it can catch is ringed, and how fast a dive turns to it (radians a second).
  aim: { cone: number; range: number; homing: number };
  jink: number; // how hard a bird about to be struck dodges (see flock.wgsl)
  // Over the hills the sun raises thermals, whatever sky the player looks at.
  land?: 'Hills' | 'Mountains' | 'Coast' | 'Canyon' | 'Marsh';
  clouds?: number; // the sky it opens with (an index into CLOUDS), rather than the player's own
  wind?: number; // and its wind (an index into WINDS), likewise
  season?: number; // an index into SEASONS; summer if left out
  until?: number; // the hour it has become as the clock runs out: the light changes as it is flown
  gusts?: number; // how hard the wind throws the falcon about, 0 to 1
  veers?: number; // how far the wind swings off the cliffs and back (radians)
  heat?: number; // how many times as fast flapping to climb tires its wings
  airOnly?: boolean; // only rising air rests them
  // What `goal` counts: the birds caught if left out; else only those from a
  // high dive, only those run down in a sprint, or only those taken by a sprint
  // from beneath; the combo to reach; or the
  // points to score.
  rule?: 'high' | 'chase' | 'below' | 'combo' | 'points';
  lent?: RaptorId; // the kind it is flown with, only for the level: winning it opens nothing
  tip?: string; // said on its briefing: what is new
  misses?: number; // how many attacks on a ringed bird may catch nothing: one more loses
}

// The kind of bird of prey that hunts against the player over a land.
const rivalOver = (land: string): RaptorId => (land === 'Sea' || land === 'Coast' || land === 'Canyon' ? 'falcon' : 'hawk');
const rivalIn = (L: Level): RaptorId => L.rival ?? rivalOver(L.land ?? 'Sea');

// The birds to hunt. Bigger birds fly faster and further apart in the flock's
// rules, by their size; here their speed is `pace` times a starling's instead,
// so that the falcon can catch them all. `together` is how closely they
// keep in step and to the flock's middle, beside a starling; `share` is how
// many birds there are for each of a level's or free flight's: five swifts, and gulls
// a tenth, being so big that the full number fills the box from wall to wall.
type Prey = 'Starling' | 'Rook' | 'Jackdaw' | 'Swift' | 'Sparrow' | 'Pigeon' | 'Gull' | 'Ptarmigan' | 'Woodpigeon' | 'White-throated swift' | 'Coot' | 'Young coot' | 'Eider';
const PREY: Record<Prey, { one: string; many: string; pace: number; together: number; share?: number; parties?: number }> = {
  Starling: { one: 'starling', many: 'starlings', pace: 1, together: 1 },
  Rook: { one: 'rook', many: 'rooks', pace: 0.85, together: 0.8 },
  Jackdaw: { one: 'jackdaw', many: 'jackdaws', pace: 0.95, together: 0.8 },
  Swift: { one: 'swift', many: 'swifts', pace: 1.05, together: 0.9, share: 5, parties: 12 }, // (they hunt and scream about in parties, not one flock)
  Sparrow: { one: 'sparrow', many: 'sparrows', pace: 0.95, together: 1, parties: 6 }, // (a village's flocks, each keeping to itself)
  Pigeon: { one: 'pigeon', many: 'pigeons', pace: 1, together: 0.9 },
  Gull: { one: 'gull', many: 'gulls', pace: 0.8, together: 0.7, share: 1 / 10 },
  Woodpigeon: { one: 'woodpigeon', many: 'woodpigeons', pace: 1, together: 0.9 },
  'White-throated swift': { one: 'white-throated swift', many: 'white-throated swifts', pace: 1.05, together: 0.9, share: 5, parties: 12 },
  Coot: { one: 'coot', many: 'coots', pace: 1, together: 1 }, // (on the water, see raft.ts)
  'Young coot': { one: 'young coot', many: 'young coots', pace: 1, together: 1 },
  Eider: { one: 'eider', many: 'eiders', pace: 1, together: 1 },
  Ptarmigan: { one: 'ptarmigan', many: 'ptarmigan', pace: 1, together: 1 }, // (one, hunted as the hare is)
};

// Where a flock of `count` starts: together, or in its parties about the middle,
// each small enough that a bird has some fifteen others in sight (a starling
// sees 0.108 world units, the others as much further as they are bigger).
function startGroups(count: number, prey: Prey): FlockGroup[] {
  const n = PREY[prey].parties ?? 1;
  const radius = 0.108 * kindSize(prey) * Math.cbrt(count / n / 15);
  const turn = Math.random() * Math.PI * 2;
  return Array.from({ length: n }, (_, k) => {
    const a = turn + (k / n) * Math.PI * 2;
    const out = n > 1 ? Math.max(PARTY_OUT, (1.5 * n * radius) / Math.PI) : 0; // (far enough round that they start apart)
    // Each flies round the middle, not away from it.
    return { x: Math.cos(a) * out, y: 0.3, z: Math.sin(a) * out, radius, tall: Math.min(radius, 0.4), heading: a + Math.PI / 2 };
  });
}

// Seconds each landscape takes to be made once the page is open (see WaitBar).
const LAND_TAKES: Record<string, number> = {
  'Hills first': 8.2, 'Sea first': 2.5, 'Mountains first': 8, 'City first': 5, 'None first': 1.5, 'Coast first': 8.5, 'Canyon first': 10.7, 'Marsh first': 8,
  Hills: 7.4, Sea: 0.6, Mountains: 6.2, City: 2.8, None: 0.5, Coast: 6.6, Canyon: 8, Marsh: 5,
};

// Free flight: no clock, goal or stars; the player picks the flock's size and
// how many rivals hunt it too, and hunts or just flies as they like.
const FREE_SIZES = [{ name: 'Small', birds: 1200 }, { name: 'Medium', birds: 2400 }, { name: 'Large', birds: 4000 }];
const FREE_RIVALS = ['None', 'One', 'Two'];
// (Saved by their place here: a new one goes at the end.)
const FREE_LANDSCAPES = ['Sea', 'Hills', 'Mountains', 'Coast', 'Canyon', 'Marsh'].filter((name) => OFFERED_LANDSCAPES.includes(LANDSCAPES.indexOf(name)));
// The birds to choose from over each: those that live there, the most at home first.
const FREE_PREY: Record<string, Prey[]> = {
  Sea: ['Starling', 'Gull'],
  Hills: ['Starling', 'Rook', 'Jackdaw', 'Pigeon', 'Swift'],
  Mountains: ['Swift', 'Jackdaw'],
  Coast: ['Jackdaw', 'Pigeon', 'Starling', 'Gull'], // the first two nest in the cliffs
  Canyon: ['White-throated swift', 'Pigeon'], // both nest in the walls
  Marsh: ['Starling', 'Swift', 'Jackdaw', 'Rook'], // roosting in the reeds, and hunting insects over them
};
const FREE_KEY = 'flocksim.falcon3d.free';
const freeChoice = (() => {
  try {
    const c = JSON.parse(localStorage.getItem(FREE_KEY) ?? '{}');
    if (c.bird === 'osprey') Object.assign(c, { bird: undefined, prey: 'Fish', landscape: FREE_LANDSCAPES.indexOf('Mountains') });
    return {
      size: FREE_SIZES[c.size] ? c.size : 1,
      hawks: FREE_RIVALS[c.hawks] ? c.hawks : 0,
      landscape: FREE_LANDSCAPES[c.landscape] ? c.landscape : 0,
      season: seasonDrawn(c.season) ? c.season : 0,
      prey: typeof c.prey === 'string' ? c.prey as string : '',
      // Kept apart from the levels' choice.
      bird: RAPTORS.find(({ id }) => id === c.bird)?.id,
      // The hour of the sky, or the clock's; the free flight's own evening if null.
      sky: (typeof c.sky === 'number' || c.sky === 'clock' ? c.sky : null) as number | 'clock' | null,
      // Where and what, before the fisher took over: another bird goes back there.
      before: (FREE_LANDSCAPES[c.before?.landscape] && typeof c.before.prey === 'string' ? c.before : undefined) as { landscape: number; prey: string } | undefined,
    };
  } catch {
    return { size: 1, hawks: 0, landscape: 0, season: 0, prey: '', bird: undefined as RaptorId | undefined, sky: null as number | 'clock' | null, before: undefined as { landscape: number; prey: string } | undefined };
  }
})();
// Its own sky there is the day's: at sunset the lake lies in shadow, and the fish with it.
const FISH_HOUR = PRESETS.find((p) => p.name === 'Day')!.hour;

const fishText = (points: number) => `${points} ${points === 1 ? 'point' : 'points'} of fish`;

// What the hare's levels share: the eagle lent, one hare to take, and how far
// off it sees (times HARE_SIGHT of what a bird would) and lets the eagle be.
function hareHunt(sees: number, unawares: number) {
  return { goal: 1, flush: { bird: 'eagle' as const, sees, unawares }, seconds: 180, prey: 'Gull' as const, birds: 1, crowd: 9, land: 'Mountains' as const, clouds: 0, wind: 0, aim: { cone: 0.3, range: 0.4, homing: 1.1 }, jink: 1.2 };
}

// And the ptarmigan's: the gyrfalcon lent, one white bird on the snow.
function fowlHunt() {
  return { goal: 1, flush: { bird: 'gyrfalcon' as const, sees: 1, unawares: 1 }, seconds: 180, prey: 'Ptarmigan' as const, birds: 1, crowd: 9, land: 'Mountains' as const, season: WINTER, clouds: 0, wind: 0, aim: { cone: 0.3, range: 0.6, homing: 1.3 }, jink: 1.2 };
}

// What Winter storm's levels share: the white-tailed eagle lent, birds on a
// rough winter sea, and one of them to take.
function winterStorm(raft: Swimmers) {
  return { raft, goal: 1, flush: { bird: 'seaeagle' as const }, seconds: 180, prey: 'Eider' as const, birds: raft.birds, crowd: 9, season: WINTER, aim: { cone: 0.3, range: 0.6, homing: 1.3 }, jink: 1.2 };
}

// A level of the plunge: fish, at the hare hunt's scale.
function fishHunt(swims = 1, glare = 0, ruffled = 0) {
  return { fish: { swims, glare, ruffled }, lent: 'osprey' as const, prey: 'Gull' as const, birds: 1, crowd: 9, land: 'Mountains' as const, season: AUTUMN, aim: { cone: 0.3, range: 0.4, homing: 1.1 }, jink: 1.2 };
}

// Reedbed's prey: coots on the pools of the marsh, hunted low over the reeds by a marsh harrier.
function marshHunt(raft: Swimmers, prey: Prey) {
  return { raft, goal: 1, flush: { bird: 'harrier' as const }, seconds: 180, prey, birds: raft.birds, crowd: 9, land: 'Marsh' as const, aim: { cone: 0.3, range: 0.6, homing: 1.5 }, jink: 1.2 };
}

const LEVELS: Level[] = [
  // Sunset at sea: winter, when the starlings gather to roost
  { goal: 4, seconds: 90, prey: 'Starling', birds: 1200, crowd: 5, stars: [30, 50], hour: 19.1, season: WINTER, aim: { cone: 0.25, range: 0.7, homing: 1.7 }, jink: 1.5 },
  { goal: 5, seconds: 100, prey: 'Starling', birds: 1800, crowd: 5, stars: [40, 60], hour: 19.25, season: WINTER, aim: { cone: 0.22, range: 0.65, homing: 1.6 }, jink: 1.6 },
  { goal: 5, misses: 5, tip: 'Choose one at the edge of the flock, and do not let go of it.', seconds: 120, prey: 'Starling', birds: 2000, crowd: 4, stars: [50, 75], hour: 19.4, season: WINTER, aim: { cone: 0.2, range: 0.6, homing: 1.5 }, jink: 1.7 },
  { goal: 6, seconds: 100, prey: 'Starling', birds: 2000, crowd: 4, stars: [45, 65], hour: 19.52, season: WINTER, rivals: 1, aim: { cone: 0.18, range: 0.55, homing: 1.2 }, jink: 1.8 },
  { goal: 7, seconds: 120, prey: 'Starling', birds: 2400, crowd: 4, stars: [70, 95], hour: 19.6, until: 20, season: WINTER, rivals: 2, aim: { cone: 0.17, range: 0.55, homing: 1.1 }, jink: 1.8 },
  // Unseen: birds on the ground.
  { goal: 1, flush: { bird: 'goshawk', sees: 0.85, unawares: 0.75 }, tip: 'Come in low behind the hedges and trees: they hide you.', seconds: 150, prey: 'Starling', birds: 260, crowd: 9, stars: [30, 70], hour: 7.5, land: 'Hills', season: AUTUMN, clouds: 1, wind: 0, aim: { cone: 0.3, range: 0.9, homing: 1.9 }, jink: 1.2 },
  { goal: 2, flush: { bird: 'goshawk', sees: 0.7, unawares: 0.75, lookouts: 7 }, tip: 'Lookouts stand at the edge, heads up. Pass the nearest one behind a hedge, or out of the sun.', seconds: 200, prey: 'Rook', birds: 100, crowd: 9, stars: [60, 110], hour: 9.5, land: 'Hills', season: AUTUMN, clouds: 1, wind: 0, aim: { cone: 0.3, range: 0.9, homing: 1.9 }, jink: 1.2 },
  { goal: 2, flush: { bird: 'goshawk' }, tip: 'Come out of the low sun: they cannot look into it.', seconds: 180, prey: 'Starling', birds: 260, crowd: 9, stars: [55, 100], hour: 8, land: 'Hills', season: AUTUMN, clouds: 1, wind: 0, aim: { cone: 0.3, range: 0.9, homing: 1.9 }, jink: 1.2 },
  { goal: 2, flush: { bird: 'goshawk', sees: 1.15, wide: 0.36 }, tip: 'A big flock has many eyes, and they see you sooner. Stay behind cover all the way in.', seconds: 200, prey: 'Woodpigeon', birds: 420, crowd: 9, stars: [60, 110], hour: 11, land: 'Hills', season: AUTUMN, clouds: 1, wind: 0, aim: { cone: 0.3, range: 0.9, homing: 1.9 }, jink: 1.3 },
  { goal: 3, flush: { bird: 'sparrowhawk', second: 0.25 }, tip: 'Two fields: the big flock sees farther, the small one is harder to pick from. Choose by where the sun and the hedges are.', seconds: 240, prey: 'Starling', birds: 260, crowd: 9, stars: [90, 160], hour: 15, land: 'Hills', season: WINTER, clouds: 2, wind: 0, aim: { cone: 0.3, range: 0.9, homing: 1.9 }, jink: 1.3 },
  // White cliffs: spring, when the birds that nest there fly in and out, by day, when the chalk is at its brightest
  { goal: 4, tip: 'The wind off the sea rises along the cliffs: fly beside them to climb for free.', seconds: 140, prey: 'Jackdaw', birds: 1600, crowd: 5, stars: [60, 90], hour: 9.5, land: 'Coast', season: SPRING, clouds: 1, wind: 2, heat: 1.5, aim: { cone: 0.22, range: 0.65, homing: 1.6 }, jink: 1.6 },
  { goal: 3, rule: 'high', tip: 'Ride the wind up at the cliffs, then dive on the pigeons from above.', seconds: 160, prey: 'Pigeon', birds: 2000, crowd: 4, stars: [85, 120], hour: 11, land: 'Coast', season: SPRING, clouds: 1, wind: 3, heat: 1.5, aim: { cone: 0.2, range: 0.6, homing: 1.4 }, jink: 1.7 },
  { goal: 4, veers: 1.9, tip: 'The wind will not hold. Climb while it blows onto the cliffs, and spend that height when it swings away.', seconds: 180, prey: 'Jackdaw', birds: 2000, crowd: 4, stars: [85, 125], hour: 11.4, land: 'Coast', season: SPRING, clouds: 2, wind: 3, heat: 1, aim: { cone: 0.2, range: 0.6, homing: 1.4 }, jink: 1.7 },
  { goal: 2, flush: { bird: 'goshawk' }, tip: 'They feed on the cliff top. Come up from below the edge, or low over the grass behind them.', seconds: 200, prey: 'Jackdaw', birds: 220, crowd: 9, stars: [60, 110], hour: 11.8, land: 'Coast', season: SPRING, clouds: 1, wind: 2, aim: { cone: 0.3, range: 0.9, homing: 1.9 }, jink: 1.3 },
  { goal: 6, tip: 'Stamina comes back only in rising air.', seconds: 180, prey: 'Pigeon', birds: 2400, crowd: 4, stars: [105, 130], hour: 12.5, until: 13.5, land: 'Coast', season: SPRING, clouds: 1, wind: 3, heat: 2, airOnly: true, rivals: 2, aim: { cone: 0.18, range: 0.55, homing: 1.2 }, jink: 1.8 },
  // Summer evening
  { goal: 3, tip: 'Swifts turn hard. Stay behind one and keep steering after it.', seconds: 130, prey: 'Swift', birds: 1800, crowd: 5, stars: [50, 80], hour: 16, until: 16.6, land: 'Hills', clouds: 1, aim: { cone: 0.25, range: 0.75, homing: 1.8 }, jink: 1.5 },
  { goal: 3, rule: 'combo', seconds: 150, prey: 'Swift', birds: 2000, crowd: 5, stars: [60, 95], hour: 17, until: 17.6, land: 'Hills', clouds: 1, aim: { cone: 0.24, range: 0.7, homing: 1.7 }, jink: 1.6 },
  { goal: 4, misses: 5, seconds: 150, prey: 'Swift', birds: 2000, crowd: 5, stars: [70, 100], hour: 18, until: 18.6, land: 'Hills', clouds: 0, aim: { cone: 0.23, range: 0.7, homing: 1.7 }, jink: 1.6 },
  { goal: 1500, rule: 'points', seconds: 150, prey: 'Swift', birds: 2200, crowd: 5, stars: [70, 100], hour: 18.8, until: 19.4, land: 'Hills', clouds: 1, rivals: 1, rival: 'hobby', aim: { cone: 0.22, range: 0.65, homing: 1.6 }, jink: 1.6 },
  { goal: 5, tip: 'The swifts go up to sleep on the wing. Catch them before dark.', seconds: 170, prey: 'Swift', birds: 2400, crowd: 5, stars: [95, 120], hour: 19.3, until: 20.4, land: 'Hills', clouds: 1, rivals: 2, rival: 'hobby', aim: { cone: 0.22, range: 0.65, homing: 1.6 }, jink: 1.7 },
  // Red walls: spring at midday, when the sun on the rock raises the strongest air. (See STAND_IN.)
  { goal: 4, tip: 'Climbing tires you fast here. Circle in the rising specks over the plain to climb for free.', seconds: 150, prey: 'Pigeon', birds: 1600, crowd: 5, stars: [65, 95], hour: 10.5, land: 'Canyon', season: SPRING, clouds: 1, wind: 2, heat: 1.5, aim: { cone: 0.22, range: 0.65, homing: 1.6 }, jink: 1.6 },
  { goal: 900, rule: 'points', tip: 'White-throated swifts are what these falcons hunt most.', seconds: 160, prey: 'White-throated swift', birds: 1600, crowd: 5, stars: [75, 110], hour: 11.5, land: 'Canyon', season: SPRING, clouds: 1, wind: 2, heat: 1.5, aim: { cone: 0.22, range: 0.65, homing: 1.6 }, jink: 1.6 },
  { goal: 3, rule: 'high', tip: 'Climb over the hot plain, then spend all that height in one long dive beside the wall.', seconds: 170, prey: 'Pigeon', birds: 2000, crowd: 4, stars: [85, 125], hour: 12.5, land: 'Canyon', season: SPRING, clouds: 0, wind: 2, heat: 1.5, aim: { cone: 0.2, range: 0.6, homing: 1.4 }, jink: 1.7 },
  { goal: 3, flush: { bird: 'sparrowhawk', sees: 1.1 }, tip: 'Under the rim of the wall they cannot see you.', seconds: 240, prey: 'Pigeon', birds: 220, crowd: 9, stars: [95, 160], hour: 13.5, land: 'Canyon', season: SPRING, clouds: 1, wind: 1, aim: { cone: 0.3, range: 0.9, homing: 1.9 }, jink: 1.4 },
  { goal: 6, tip: 'Stamina comes back only in rising air.', seconds: 190, prey: 'White-throated swift', birds: 2000, crowd: 4, stars: [105, 140], hour: 14.3, until: 15.3, land: 'Canyon', season: SPRING, clouds: 1, wind: 2, heat: 2, airOnly: true, rivals: 1, aim: { cone: 0.18, range: 0.55, homing: 1.2 }, jink: 1.8 },
  // Winter fields
  { goal: 3, rule: 'chase', tip: 'Come up behind a starling, level with it, then hold the attack: the merlin runs it down on its wings.', seconds: 140, prey: 'Starling', birds: 1600, crowd: 5, stars: [55, 85], hour: 13, land: 'Hills', season: WINTER, clouds: 1, aim: { cone: 0.24, range: 0.7, homing: 1.7 }, jink: 1.5 },
  { goal: 3, rule: 'combo', seconds: 150, prey: 'Starling', birds: 2000, crowd: 5, stars: [60, 95], hour: 14, land: 'Hills', season: WINTER, clouds: 2, aim: { cone: 0.22, range: 0.65, homing: 1.6 }, jink: 1.6 },
  { goal: 5, misses: 4, tip: 'Let its stamina fill before each chase: a tired merlin gives up halfway.', seconds: 160, prey: 'Starling', birds: 2000, crowd: 5, stars: [75, 110], hour: 15, land: 'Hills', season: WINTER, clouds: 3, aim: { cone: 0.22, range: 0.65, homing: 1.6 }, jink: 1.6 },
  { goal: 1000, rule: 'points', seconds: 150, prey: 'Starling', birds: 2200, crowd: 4, stars: [70, 100], hour: 16.5, land: 'Hills', season: WINTER, clouds: 4, rivals: 1, rival: 'merlin', aim: { cone: 0.2, range: 0.6, homing: 1.5 }, jink: 1.7 },
  { goal: 5, rule: 'chase', tip: 'The starlings gather to roost. Run them down before dark.', seconds: 180, prey: 'Starling', birds: 3000, crowd: 4, stars: [95, 130], hour: 18.6, until: 20, land: 'Hills', season: WINTER, clouds: 1, rivals: 2, rival: 'merlin', aim: { cone: 0.2, range: 0.6, homing: 1.5 }, jink: 1.7 },
  // The hare: a golden eagle high over the mountains looks for one hare, drops
  // behind the land and comes in low (docs/chapters.md). Summer and winter.
  { ...hareHunt(1.25, 0.35), stars: [45, 75], hour: 8, hare: { spots: [[0.75, -3.25], [2.5, -3]], dash: 0.85, turns: 1.3 } },
  { ...hareHunt(1.45, 0.3), tip: 'Snow, and less to hide behind: choose your way in before you drop.', stars: [45, 75], hour: 11, season: WINTER, hare: { spots: [[3.25, -2.25], [3, -2.5]], dash: 0.95, turns: 1.1 } },
  { ...hareHunt(1.5, 0.3), tip: 'The wind throws you about: steer against it on the way in.', stars: [50, 80], hour: 13, season: WINTER, clouds: 2, wind: 3, gusts: 0.5, hare: { spots: [[1.25, 0], [2.5, -3]] } },
  { ...hareHunt(1.8, 0.28), tip: 'This one is sharp-eyed, and quick to turn. Stay hidden as long as you can.', stars: [50, 80], hour: 16, hare: { spots: [[3, -2.5], [1.25, 0]], dash: 1.1, turns: 0.75 } },
  { ...hareHunt(1.8, 0.28), tip: 'The sun is low: come at it out of the sun, and it cannot see into the glare.', stars: [55, 90], hour: 17.5, season: WINTER, hare: { spots: [[1.25, 0], [0.75, -3.25]], dash: 1.1, turns: 0.85 } },
  // Hedges in blossom: spring afternoons, when the male hunts for the whole family
  { goal: 3, rule: 'below', tip: 'Stay low, under the flock, then dart up at a bird just above you: they do not look for you down there.', seconds: 170, prey: 'Sparrow', birds: 1600, crowd: 5, stars: [60, 100], hour: 13, land: 'Hills', season: SPRING, clouds: 1, aim: { cone: 0.34, range: 0.9, homing: 2.8 }, jink: 0.5 },
  { goal: 5, tip: 'Its burst lasts two seconds. Get close before you attack.', seconds: 150, prey: 'Sparrow', birds: 1600, crowd: 5, stars: [70, 100], hour: 14, land: 'Hills', season: SPRING, clouds: 3, aim: { cone: 0.24, range: 0.65, homing: 1.7 }, jink: 1.5 },
  { goal: 4, misses: 5, seconds: 150, prey: 'Sparrow', birds: 1600, crowd: 5, stars: [70, 100], hour: 15, land: 'Hills', season: SPRING, clouds: 2, wind: 3, aim: { cone: 0.24, range: 0.65, homing: 1.7 }, jink: 1.5 },
  { goal: 3, rule: 'combo', seconds: 150, prey: 'Sparrow', birds: 1800, crowd: 5, stars: [60, 95], hour: 16, land: 'Hills', season: SPRING, clouds: 1, rivals: 1, rival: 'sparrowhawk', aim: { cone: 0.22, range: 0.65, homing: 1.7 }, jink: 1.6 },
  { goal: 4, rule: 'below', tip: 'The first young starlings are out of the nest, noisy and careless. Wait beneath them.', seconds: 180, prey: 'Starling', birds: 2000, crowd: 5, stars: [95, 130], hour: 17, until: 18, land: 'Hills', season: SPRING, clouds: 1, rivals: 1, rival: 'sparrowhawk', aim: { cone: 0.24, range: 0.65, homing: 1.7 }, jink: 1.3 },
  // White on white: the gyrfalcon and the ptarmigan on the winter fells (docs/chapters.md)
  { ...fowlHunt(), stars: [50, 90], hour: 12, hare: { spots: [[1.25, 0], [3, -2.5]], tires: 7 } },
  { ...fowlHunt(), tip: 'This one is strong. Do not spend all your strength in one go.', stars: [65, 110], hour: 11, hare: { spots: [[3.25, -2.25], [2.5, -3]], tires: 18, turns: 0.9 } },
  { ...fowlHunt(), tip: 'If it gets well ahead it drops into the snow and sits. Watch where.', stars: [70, 120], hour: 13, hare: { spots: [[2.5, -3], [1.25, 0]], tires: 14, drops: 6 } },
  { ...fowlHunt(), tip: 'Drifting snow and gusts: steer against the wind to hold your line.', stars: [70, 120], hour: 14, clouds: 4, wind: 3, gusts: 0.5, hare: { spots: [[0.75, -3.25], [3, -2.5]], tires: 14 } },
  { ...fowlHunt(), tip: 'The last of the winter light: strong, quick to turn, and it will hide again.', stars: [90, 150], hour: 15.3, clouds: 1, wind: 2, hare: { spots: [[0.75, -3.25], [2.5, -3], [3.25, -2.25]], tires: 18, drops: 8, turns: 0.7 } },
  // The plunge: an osprey fishing a calm autumn lake.
  { ...fishHunt(0.4), goal: 2, seconds: 180, stars: [70, 120], hour: 8.5, clouds: 0, wind: 0 },
  { ...fishHunt(2.2), tip: 'These ones keep moving. Steer the ring ahead of them, to where they will be.', goal: 3, seconds: 200, stars: [90, 140], hour: 10, clouds: 0, wind: 0 },
  { ...fishHunt(1, 0.95), tip: 'The low sun glares off the water and hides what is toward it. Come with the sun behind you, and mind your shadow.', goal: 3, seconds: 200, stars: [90, 140], hour: 16.8, clouds: 0, wind: 0 },
  { ...fishHunt(1, 0, 0.8), tip: 'Wind ruffles the water and pushes you about. Watch for a fish to show again, and hold your line.', goal: 3, seconds: 220, stars: [100, 160], hour: 11, clouds: 2, wind: 3 },
  { ...fishHunt(1.6, 0.6, 0.6), tip: 'Everything at once. You need more than one catch: take the pike while you are fresh.', goal: 4, seconds: 240, stars: [120, 180], hour: 16.5, clouds: 1, wind: 2 },
  // Reedbed: summer in the marsh, coming in low behind the reeds that hide the harrier
  { ...marshHunt({ birds: 4, wide: 0.01, nerve: 0.05, dives: 2, shore: [0.008, 0.02] }, 'Young coot'), tip: 'Come in low: behind the reeds they cannot see you. Then drop.', stars: [45, 80], hour: 9.5, clouds: 1, wind: 1 },
  { ...marshHunt({ birds: 5, wide: 0.014, nerve: 0.06, dives: 3, shore: [0.02, 0.06] }, 'Young coot'), tip: 'Out in the pool now, clear of the reeds. Pick the side that hides you longest.', stars: [50, 85], hour: 11, clouds: 1, wind: 2 },
  { ...marshHunt({ birds: 16, wide: 0.012, nerve: 0.075, dives: 3, shore: [0.015, 0.06] }, 'Coot'), tip: 'Grown coots bunch together and dive. Turn on the spot and drop again before they have their breath.', stars: [60, 95], hour: 15, clouds: 3, wind: 2 },
  { ...marshHunt({ birds: 2, wide: 0.01, nerve: 0.075, dives: 4, shore: [0.008, 0.02] }, 'Young coot'), tip: 'Only two, close under the reeds, and wary. Stay low until you are on them.', stars: [65, 105], hour: 18, clouds: 1, wind: 1 },
  { ...marshHunt({ birds: 8, wide: 0.02, nerve: 0.085, dives: 5, shore: [0.02, 0.07] }, 'Coot'), tip: 'A gusty evening. Hold your line, and do not let them rest.', seconds: 210, stars: [80, 130], hour: 18.8, until: 19.5, clouds: 3, wind: 3, gusts: 0.5 },
  // Winter storm: a white-tailed eagle wears down birds on a rough sea (raft.ts)
  { ...winterStorm({ birds: 1, wide: 0.01, nerve: 0.07, dives: 3, drakes: 1 }), tip: 'One eider drake, alone. Come round again, and be there as it comes up.', stars: [50, 80], hour: 13, clouds: 2, wind: 3 },
  { ...winterStorm({ birds: 30, wide: 0.014, nerve: 0.08, dives: 4, drakes: 0.55 }), tip: 'A tight raft. Attack it again and again: the ones that tire first stay up longest.', stars: [55, 90], hour: 14, clouds: 4, wind: 4, gusts: 0.3 },
  { ...winterStorm({ birds: 4, wide: 0.012, nerve: 0.095, dives: 3, drakes: 0 }), tip: 'Only the brown ducks, hard to see on a dark sea, and wary: they dive early.', stars: [55, 90], hour: 14.5, clouds: 4, wind: 4, gusts: 0.5 },
  { ...winterStorm({ birds: 8, wide: 0.02, nerve: 0.08, dives: 5, drakes: 0.5 }), tip: 'These are hardy. Keep your strength, and do not let them rest.', stars: [70, 110], hour: 15, clouds: 4, wind: 4, gusts: 0.6 },
  { ...winterStorm({ birds: 3, wide: 0.025, nerve: 0.085, dives: 5, drakes: 0.67 }), tip: 'The gale: hold your line against the gusts, and know when to come round again.', seconds: 210, stars: [80, 130], hour: 15.3, clouds: 4, wind: 4, gusts: 1 },
  // The great roost: one winter roost from sunset into the night, and the birds that come to it
  { goal: 4, rule: 'below', lent: 'sparrowhawk', tip: 'They pour in low over the reeds. Wait beneath them.', seconds: 160, prey: 'Starling', birds: 2600, crowd: 5, stars: [80, 115], hour: 18.6, until: 19.2, land: 'Marsh', season: WINTER, clouds: 1, aim: { cone: 0.24, range: 0.7, homing: 1.8 }, jink: 1.4 },
  { goal: 4, rule: 'chase', lent: 'merlin', tip: 'Late birds hurry in to the roost. Run them down.', seconds: 170, prey: 'Starling', birds: 2800, crowd: 4, stars: [80, 120], hour: 19, until: 19.6, land: 'Marsh', season: WINTER, clouds: 3, rivals: 1, rival: 'merlin', aim: { cone: 0.2, range: 0.6, homing: 1.5 }, jink: 1.7 },
  { goal: 3, rule: 'high', lent: 'falcon', tip: 'Climb above the whole flock, then come down through its edge.', seconds: 170, prey: 'Starling', birds: 3200, crowd: 4, stars: [85, 125], hour: 19.3, until: 20, land: 'Marsh', season: WINTER, clouds: 1, wind: 3, rivals: 1, rival: 'sparrowhawk', aim: { cone: 0.2, range: 0.6, homing: 1.4 }, jink: 1.7 },
  { goal: 1600, rule: 'points', seconds: 160, prey: 'Starling', birds: 3600, crowd: 4, stars: [90, 115], hour: 19.6, until: 20.6, land: 'Marsh', season: WINTER, clouds: 0, rivals: 2, rival: 'falcon', aim: { cone: 0.18, range: 0.55, homing: 1.2 }, jink: 1.8 },
  { goal: 12, tip: 'The last hunt: from sunset into the night.', seconds: 240, prey: 'Starling', birds: 4000, crowd: 4, stars: [140, 175], hour: 19, until: 22, land: 'Marsh', season: WINTER, clouds: 1, rivals: 2, rival: 'falcon', aim: { cone: 0.18, range: 0.55, homing: 1.2 }, jink: 1.8 },
];
// The canyons cannot be drawn where WebGPU is only at its compatibility level:
// there these stand in for Red walls, and teach the same.
const STAND_IN: Level[] = [
  { goal: 4, tip: 'Climbing tires you fast here. Circle in the rising specks to climb for free.', seconds: 140, prey: 'Starling', birds: 1600, crowd: 5, stars: [60, 90], hour: 12, land: 'Hills', clouds: 1, heat: 1.5, aim: { cone: 0.22, range: 0.65, homing: 1.6 }, jink: 1.6 },
  { goal: 5, seconds: 150, prey: 'Jackdaw', birds: 2000, crowd: 4, stars: [70, 100], hour: 13.5, land: 'Hills', clouds: 1, heat: 2, rivals: 1, aim: { cone: 0.2, range: 0.6, homing: 1.4 }, jink: 1.7 },
  { goal: 3, rule: 'high', seconds: 150, prey: 'Pigeon', birds: 2000, crowd: 4, stars: [85, 120], hour: 14.5, land: 'Hills', clouds: 1, heat: 1.5, aim: { cone: 0.2, range: 0.6, homing: 1.4 }, jink: 1.7 },
  { goal: 3, rule: 'combo', seconds: 150, prey: 'Starling', birds: 2200, crowd: 4, stars: [60, 95], hour: 14.8, land: 'Hills', clouds: 3, heat: 1.5, rivals: 1, aim: { cone: 0.2, range: 0.6, homing: 1.4 }, jink: 1.7 },
  { goal: 7, tip: 'Stamina comes back only in rising air.', seconds: 180, prey: 'Rook', birds: 2400, crowd: 4, stars: [105, 130], hour: 15.5, until: 17, land: 'Hills', clouds: 1, heat: 2, airOnly: true, rivals: 1, aim: { cone: 0.18, range: 0.55, homing: 1.2 }, jink: 1.8 },
];

// The levels come in chapters, each bringing in one thing. A chapter is
// open from the start, or once the level `after` is won. One made for a bird
// is flown with it, and `stars` won there open that bird everywhere else; so do
// the stars of a chapter that only `opens` one, flown with other birds.
interface Prize { id: RaptorId; stars: number }
interface Chapter { name: string; where: string; first: number; after?: number; bird?: Prize; opens?: Prize }
const CHAPTERS: Chapter[] = [
  { name: 'Sunset at sea', where: 'just off the coast', first: 0 },
  { name: 'Unseen', where: 'birds on the ground', first: 5, after: 1 },
  { name: 'White cliffs', where: 'along the chalk coast', first: 10, opens: { id: 'lanner', stars: 8 } },
  { name: 'Summer evening', where: 'swifts over the hills', first: 15, after: 10, bird: { id: 'hobby', stars: 8 } },
  { name: 'Red walls', where: 'in the red canyons', first: 20, opens: { id: 'saker', stars: 8 } },
  { name: 'Winter fields', where: 'over the snowy hills', first: 25, after: 20, bird: { id: 'merlin', stars: 8 } },
  { name: 'The hare', where: 'in the mountains, summer and winter', first: 30, after: 14, bird: { id: 'eagle', stars: 8 } },
  { name: 'Hedges in blossom', where: 'low over the spring hills', first: 35, after: 22, bird: { id: 'sparrowhawk', stars: 8 } },
  { name: 'White on white', where: 'ptarmigan on the winter fells', first: 40, after: 30, bird: { id: 'gyrfalcon', stars: 8 } },
  { name: 'The plunge', where: 'fish in a mountain lake', first: 45, after: 41 },
  { name: 'Reedbed', where: 'young birds in the reeds and pools', first: 50, after: 46, bird: { id: 'harrier', stars: 8 } },
  { name: 'Winter storm', where: 'birds on a rough winter sea', first: 55, after: 42, bird: { id: 'seaeagle', stars: 8 } },
  { name: 'The great roost', where: 'as night falls, over the reeds', first: 60, after: 57, opens: { id: 'bald', stars: 8 } },
];
const chapterOf = (i: number) => CHAPTERS.filter((c) => c.first <= i).at(-1)!;
const prizeOf = (c: Chapter) => c.bird ?? c.opens;
const starsIn = (chapter: Chapter, stars: number[]) =>
  stars.reduce((a, n, i) => a + (i < LEVELS.length && chapterOf(i) === chapter ? n : 0), 0);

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
const CHASE_SPENDS = 0.08; // the share of its strength a sprint spends before its catch counts as run down
const BELOW_RISES = 0.03; // world units a sprint climbs before its catch counts as one from beneath
const MISS_FALLS = 0.2; // world units a dive falls, at a ringed bird, to count as a miss
const MISS_SPENDS = 0.25; // or the share of its strength a sprint spends
// Seconds from one miss to the next while Space stays held: a sprint that gives
// out and tips into a dive is one miss, not two.
const MISS_APART = 4;
const WORD_COMES = 0.4; // seconds after a dive by which word of a catch has come
const GUST = 0.16; // world units a second the hardest gust carries the falcon
const VEER_TIME = 70; // seconds for a shifting wind to swing away and back

// And what it says of the marks where the bird of prey is flying.
const AIM_TIPS: Record<Aim, string> = {
  ring: '',
  dot: ' The dot is where you are flying: bring it onto the ring.',
  square: ' The square is where you are flying: bring it round the ring. It shrinks as you come near.',
  circle: ' The circle is where you will strike: get the bird inside it.',
};
// The tutorial's flight: a smaller flock, and birds easier to aim at and catch.
// Over the hills at noon, where there is ground to see on the height line and
// rising air to soar in.
const PRACTICE: Level = {
  goal: 1, seconds: 0, prey: 'Starling', birds: 1000, crowd: 6, stars: [0, 0], hour: 12, land: 'Hills', clouds: 1, wind: 0, aim: { cone: 0.28, range: 0.8, homing: 1.9 }, jink: 1.2,
};
// Winter storm: how far off the birds the eagle starts, and how high over the sea.
const RAFT_STARTS = 0.7;
const RAFT_HIGH = 0.25; // (some 80 m)
const MARSH_STARTS = 0.45; // over the marsh, nearer
const MARSH_HIGH = 0.06; // and lower,
const REEDS_UNDER = 0.018; // keeping some 6 m over the reeds
const REEDS_STEP = 0.004; // how finely they are looked through
const RAFT_FLOATS = 0.00005; // a bird on the water, its place over the sea (its belly is below it)
const HARE_SOAR = 1.2; // how high over the sea the eagle starts, above what the hare sees
const HARE_CEILING = HARE_SOAR + 0.5; // and how high it may go there
const HARE_STARTS = 2; // how far from the hare it starts
const HARE_NEAR = 1.2; // how near over the ground, at most, it is picked out once on screen
const HARE_HELPS = 10; // seconds of looking, after which it is pointed to wherever it is
const HARE_BLINK = 0.3; // seconds the dot on it is lit, and as long dark,
const HARE_BLINKS = 3; // this many times, before the mark takes over
const HARE_LOOKS = 0.6; // radians the view tips down while the eagle is up high
const DROP_SINK = 0.1; // world units a second it falls by, beyond its flight, wings folded from high
const DROP_OVER = 0.2; // while more than this over the ground
const HARE_HIGH = 0.04; // and how high over the ground, about 13 m; steered neither up nor down, it keeps to that
const HARE_HOLDS = 8; // radians of pitch for each world unit off that height
const HARE_WOODS = 0.012; // woods taller than this hide as a bank would
const HARE_RUNS = 0.033; // world units a second (about 330 m each, by the trees): a hare's 11 m/s
const HARE_WALKS = 0.003; // and hopping slowly on
const EAGLE_WIDE = 0.002; // how far off a trunk or a crown it has to keep, after a hare
const ZOOM_SHOWS = 16; // zoomed in on the hare, the view is this many of its lengths high
const HARE_BOLTS = 0.25; // how near it lets the eagle come, in its sight, before it dashes off, the meter full or not
// A world unit is about this many metres beside the trees. The golden eagle
// flies at its real speeds by that: its speeds are this share of the game's
// usual ones, its dive raised again to some 70 m/s.
const HARE_METRES = 330;
const HARE_PACE = 0.095; // about 13 m/s gliding level
const HARE_STOOPS = 1.6;
const HARE_SIGHT = 0.15; // and the hare sees this share as far as a bird would
const HARE_SWERVES_FROM = 0.08;
const HARE_NOTICES = 0.3; // and makes it out this much as fast
const HARE_DASHES = 0.055; // world units a second in its first dash, some 18 m/s,
const HARE_DASH = 1.2; // which lasts so many seconds, straight away from the eagle
const HARE_STEEP = 0.35; // the steepest it goes up or down, rise over run
const HARE_STRAYS = 0.3; // how far it hops from where it sat before it turns back
const HARE_HOPS_A_SECOND = 1.3;
const HARE_BOUNDS_A_SECOND = 3.2; // galloping
const HARE_QUICKENS = 4; // gaits a second, from one to the next
const HARE_WHEELS = 2.5; // radians a second it turns hopping
const HARE_SWERVES = 11; // and running, sharp but not in a jump
const HARE_TURNS: [number, number] = [0.45, 1]; // seconds from one leg of its zigzag to the next
const HARE_ZIGS: [number, number] = [0.6, 1.3]; // radians each leg lies off the way straight from the eagle
const HARE_JINKS: [number, number] = [0.04, 0.09]; // how near the eagle is when it throws itself aside (never the same),
const HARE_JINK = 1.8; // by so many radians off its line,
const HARE_JINK_FAST = 0.5; // seconds it is as fast again as in its first dash,
const HARE_JINK_REST = 1.3; // and how long before it can again
const HARE_KEEPS = 6; // how far from the middle of the land it runs
// The ptarmigan, hunted by the gyrfalcon as the hare is by the eagle, but it
// sits frozen till the falcon is all but on it, then bursts up and flies.
const FOWL_LENGTH = 1.06; // 35 cm, in units of the falcon's shape, as HARE_LENGTH is
const FOWL_FLUSHES: [number, number] = [0.04, 0.08]; // how near the falcon is when it goes up (13 to 26 m, never the same)
const FOWL_STARTS = 1.1; // how far from it the falcon starts, low over the land
const FOWL_NEAR = 0.45; // how near it is picked out, being white on snow,
const FOWL_HELPS = 20; // and after how long the mark points to it
const FOWL_FLEES = 0.062; // world units a second as it bursts away, some 20 m/s,
const FOWL_TIRED = 0.032; // and once it has tired
const FOWL_TIRES = 10; // seconds from the one to the other, unless the level says
const FOWL_FLIES = 0.014; // how high over the ground, about 5 m,
const FOWL_CLIMBS = 0.035; // how fast it gets there, and SINKS as it follows the land down
const FOWL_SINKS = 0.03;
const FOWL_JINKS: [number, number] = [0.04, 0.08]; // how near the falcon is when it throws itself aside,
const FOWL_JINK = 1.3; // by so many radians off the falcon's line,
const FOWL_JINK_REST = 2; // and how long before it can again
const FOWL_DROPS_CLEAR = 0.2; // how far ahead of the falcon it must be to drop into the snow
const FOWL_GONE = 1.2; // and this far ahead, it has got away
const FOWL_BEATS = 8.5; // wingbeats a second, in bursts with a glide between
const FOWL_GRIP = 0.012; // how near along its line it is taken in the air,
const FOWL_BESIDE = 0.01; // and beside it: about 3 m
const FLUSH_AT: [number, number] = [-2.95, 0.3]; // the middle of the pasture they feed on, over the hills
// The next field, past the hedge east of it, where a level has two; how far
// out they feed there, and how far they see beside the pasture's birds: the
// bigger flock has more eyes.
const NEXT_FIELD: [number, number] = [-2.06, 0.38];
const NEXT_WIDE = 0.17;
const SEES_BIG = 1.1;
const SEES_SMALL = 0.75;
// A lookout sees this many times as far as a bird that feeds, stands this far
// out past the others, and looks this far either way of straight out (radians).
const LOOKOUT_SEES = 1.5;
const LOOKOUT_OUT = 1.15;
const LOOKOUT_SWAY = 0.7;
// On the coast and in the canyons they rest along a cliff top or a wall's,
// facing out into the wind, and drop off the edge as they go.
const LEDGE_IN = 0.16; // how far in from the edge the middle of them is
const LEDGE_DROP = 0.3; // the least fall past it
const LEDGE_EDGE = 0.0012; // how far in from the brink the first of them stand
const LEDGE_DEEP = 0.07; // and the last, about
const LEDGE_WIDE = 0.4; // how far along the edge they stand, either way
const FLUSH_WIDE = 0.28; // how far out from the middle, in a field
const FLUSH_ROOM = 0.0055; // the least they keep between them, at first
const FLUSH_FROM: [number, number] = [2.2, 3]; // how far off the goshawk starts, any side of them
const FLUSH_HIGH: [number, number] = [0.6, 1.3]; // and how high over the ground
const FLUSH_FLOOR = 0.025; // how low over the ground it may go: among the hedges
const FLUSH_NEAR = 0.025; // and this close over that, or over a tree ahead, it pulls up
const FLUSH_AHEAD = 0.15; // how far ahead it minds the trees
const STANDS = 0.006 * GROUND_SIZE; // a bird's middle, over the ground
const SITTING_DOWN = 311; // the phase of a landed bird that sits (SITTING in common.wgsl)
const WATER_STANDS = -0.12; // the lowest dry ground of the mountains, in eye heights: their water is at -0.15
// The length hare-mesh.ts is drawn to, in units of the falcon's shape (33 cm):
// running, its head and body are 0.89 of it, a brown hare's 60 cm.
const HARE_LENGTH = 2.04;
// The land is drawn far smaller than the birds (a birch stands about 0.06
// world units), so at a hare the eagle and hare are drawn at their true size
// beside the trees, and the camera comes as much nearer.
const HARE_SMALL = 0.015;
const HARE_VIEW = (HARE_SMALL / 0.45) * 0.75; // how near the camera follows
const HARE_TALONS = 0.07; // world units ahead of the eagle's middle that its feet reach
const HARE_GRIP = 0.008; // how near along its line the hare is taken (more than it flies in a frame),
const HARE_BESIDE = 0.006; // and how near beside it: about 2 m by the trees
const HARE_REACHES = 0.35; // seconds before they get there that they are thrown out
const HARE_LOOSE = 0.5; // seconds the hare is left as written flying, for word of the catch
const HARE_EYED = 0.7; // radians off the eagle's line it still has its eye on the hare
// Each feeds as starlings do: walking a little, stopping to probe the grass,
// now and then looking up. How long each lasts (seconds), how fast it walks
// (world units a second), its steps' rate (radians of a step a second) and its
// probes (a second).
const FEEDS = { walk: [0.5, 1.8], probe: [0.6, 1.8], look: [0.3, 1.1] } as const;
const WALKS = 0.03 * GROUND_SIZE;
const STEPS = 13;
const PROBES = 2.5;
const HEAD_MOVES = 9; // how fast its head goes down or comes up (of the way a second)
// Every so often a few flutter up and settle again a step on, as feeding
// starlings do: seen from farther off than a bird on the ground.
const HOP_EVERY = [0.8, 2]; // seconds from one lot to the next
const HOP_BIRDS = [4, 9];
const HOP_TAKES = [0.6, 1.1]; // seconds in the air
const HOP_HIGH = [0.03, 0.07]; // world units
const HOP_GOES = 0.05; // forward, world units a second
const HOP_BEATS = 9; // wingbeats a second
// The mark over the feeding flock fades as the hawk nears it (world units).
const MARK_FADES = [0.7, 1.3];
// px it keeps in from the sides, and from the foot, clear of the labels there.
const MARK_IN = [34, 64];
const MARK_ROOM = [90, 40]; // px a mark takes up, wide and high
const SEES = 2.6; // how far off they can see it
const SEES_AT_ALL = 0.35; // and how near they always do
const SEEN_LOW = 0.2; // how much of the meter fills in a second, right by them, skimming the ground
const SEEN_HIGH = 0.9; // and SEEN_TALL over it
const SEEN_TALL = 1;
const SEEN_FAST = 1.6; // times as fast while it attacks
const SEES_BEHIND = 0.3; // as far, and as fast, behind a bird as ahead of it
const FEEDS_ASKEW = 0.7; // how far each stands turned from the way the flock faces (radians, either way)
// Dropping fast catches their eye: from DROPS_FROM of sinking (world units a
// second) it starts to, and at DROPS_FULL they see it farther off and sooner.
const DROPS_FROM = 0.12;
const DROPS_FULL = 0.5;
const DROP_FARTHER = 1;
const DROP_FASTER = 3.5;
// Looking into the sun they see it far worse: fully within SUN_WIDE[0] of the
// sun (radians, from the bird), not at all beyond SUN_WIDE[1].
const SUN_WIDE = [0.2, 0.6];
const SUN_BLINDS = 0.3; // as far, and as fast, with it right out of the sun
const COVER_STEP = 0.04; // world units between the places looked at, from a bird to the hawk
const COVER_PAST = 0.06; // and left alone at either end
const GROUND_HIDES = 0.02; // how far under a rise the line must pass for the ground to hide
const SEEN_FORGETS = 0.06; // lost in a second out of their sight
const BURST_SPREADS = 0.35; // seconds for each world unit between them, as the fright runs through the flock
const BURST_TIMES = 0.15; // and up to this, each its own
const FLUSH_CHASE = 20; // seconds the chase lasts
// Spotted from farther off than this, they have the start of it and nothing is
// caught: else a dive into the middle of them always takes one.
const UNAWARES = 0.6;
const FLUSH_GONE = 4; // seconds they are watched as they get away
const METRES = 10; // in a world unit, by a starling's length

const PRAISE = 1.2; // seconds each lesson's tick shows before the next

// The flight, in world units (the flock's box is 3 wide and 2 tall) and
// seconds. The flock flies at 0.14 to 0.3, fleeing up to about 0.55.
// How each kind of bird of prey flies in the player's hands is in raptors.ts.
const DIVE = 0.85; // a dive's speed, for how strongly it looks and feels fast
const LEG_CARRIES = 0.35; // radians, as in common.wgsl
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
// With Grab by hand (the settings), it catches only while the player's grab
// lasts, and then its feet need a moment before the next.
const SNATCH = 0.15; // seconds a grab lasts
const SNATCH_REST = 0.8; // seconds from one grab to the next
const NEVER = 1e6; // seconds between catches, so that none comes by itself
const SNATCH_THROWS = 0.6; // how far a grab throws the feet forward, of a catch's
// The marks of the aim, where it is flying (drawFlight; the settings' Aim).
const CATCH_SIDE = 0.05; // how far to the side of its line a bird is caught, as in flock.wgsl
const CIRCLE_MOST = 0.2; // the strike circle's radius at most, of the view's height
const SQUARE_FAR = 0.11; // half the closing square's side with the bird at the edge of its sight, likewise
const SQUARE_NEAR = 17; // px, half of it once the bird is within reach: just round the gold ring
const MARK_EDGE = 14; // px the marks keep from the view's edge
const WORD_LATE = 0.1; // seconds, at most, that the ringed bird is taken to have flown on since the word of it left the GPU
const MARK_JUMP = 0.06; // the distance changing by more than this in a frame, it is another bird: eased
// A caught bird is snatched to its feet in GRAB seconds (as in flock.wgsl). It
// flings them forward, leaning over to the side the bird was on, then lets them
// hang below it, carrying the bird till it is gone (CARRY in common.wgsl).
const GRAB = 0.15;
const CARRY = 2.5; // as in common.wgsl: until then its feet are out, and it looks for no other bird
const STRIKE_OUT = 0.12;
const STRIKE_HOLDS = 0.4; // seconds from the catch (as holds_out in common.wgsl)
const STRIKE_IN = 0.45; // and to draw them in from then
const STRIKE_LEAN = 0.45; // radians
// Its wings, thrown up to brake, come down sooner (wings_up in common.wgsl), and
// it beats them hard till the bird is gone, but not steeply down, nor while it is
// fast from a stoop: from here, of its cruising speed, settled on the level or else.
// Swinging up it only passes through level, so that does not count as settled.
const STRIKE_BEATS = 0.09; // both as in common.wgsl
const STRIKE_PHASE = 0.7;
const LADEN_FAST = [2.6, 1.85];
const LADEN_EASE = 0.3;
const LEVEL_RISE = 0.2; // climbing or sinking no more than this, the sine of its pitch,
const LEVEL_AFTER = 0.2; // for this many seconds, it begins to count as settled
const GRAB_SHOWS = 1.5; // seconds the last catch of a level is seen before its card
// Slow motion, on the clock on the wall: at each catch, time drops for a moment.
const SLOW_PACE = 1 / 3;
const SLOW_HOLDS = 0.55;
const SLOW_EASES = 0.35;
// The catch that wins a level is seen from beside the bird: how long, how soon
// the camera is there, and how fast time runs by then.
const CINEMA = 3.2;
const CINEMA_SWING = 0.5;
const HARE_AWAY = 0.6; // radians it climbs at, bearing the hare off
// At a hare the wings beat hard from the last of the way in till it is gone,
// and in slow motion still go at this much of their usual pace.
const HARE_HEAVES = 1.0; // seconds before contact
const HARE_BEATS = 0.8;
const HARE_CUT = 0.001; // at a hare it cuts to the side at once: from behind, the eagle hides it
const CINEMA_GRACE = 0.5; // keys and clicks this soon were still meant for the flight
const cinemaPace = (t: number) => 0.15 + 0.15 * smooth((t - 0.3) / 0.3) + 0.3 * smooth((t - 1.4) / 0.6);
// A dive is paid for in height, not time: only falling gives it speed.
// Levelled out, or down over the water, it coasts on the speed it has, and is
// over once that is spent.
const DIVE_SLOPE = 0.3; // the sine of the slope from which a dive reaches its speed
const DIVE_FALLS = 0.1; // falling at least this steeply, it is diving
const DIVE_COASTS = 1.25; // or while still this much faster than it cruises
// What the stamina bar says, in turn, when the attack is held with none left.
const SPENT_WORDS = ['No stamina', 'Tired', 'Winded', 'Blown', 'Spent'];
const SPENT_SHOWS = 1.2; // seconds it flashes
const FRESH = 0.95; // of its strength back, it is tired no longer, even with a climb or the attack held
const CLIMBING = 0.05; // the sine of the slope from which climbing tires its wings (it is drawn flapping only in a steep climb: STEEP in common.wgsl)
// The zoom climb: pulling up out of a dive, it swings its speed back into
// height, steeply and without a wingbeat, as a real falcon throws up. Climbing
// slows it as gravity would; flying level, the air slows it more gently.
const ZOOM_PITCH = 1.0; // the steepest it zooms up, in radians (some 57 degrees)
const ZOOM_FULL = 0.35; // of its cruising speed above it: from here it zooms freely
const GRAVITY = 1.0; // speed lost each second climbing straight up
const DRAG = 0.3; // of its speed above cruising, lost each second
// The sprint: a burst after a bird about level with it (Flight.sprint).
const SPRINT_LEVEL = 0.03; // radians below it a bird may be and still be sprinted after: any lower, it dives
const STEERED_DOWN = 0.35; // of the way down: steered so far while it attacks, it dives and does not sprint
const SPRINT_ENDS = 0.3; // radians below it the bird must be for it to dive instead
const SPRINT_RUSH = 0.4; // how much of a dive's rush the cameras give it
// A bird that sprints dives only when steered down (or with a dive's speed
// still to spend). Held otherwise, it sprints after a ringed bird in reach, and
// else flaps hard on the level, wherever the flock is: the approach.
const PREY_FLEES = 0.3; // how fast the bird it chases gets away, usually
const CHASES = 0.8; // the share of the way it could close that it trusts itself to
const SWOOPS = 0.75; // and of the height its speed would carry it to
const CROWD_HINT = 2.5;
// Where it may fly: over the sea, which lies SEA below the middle of the
// flock's circle; no higher than CEILING; and within ROAM of the middle,
// turning back from SOFT on.
const SEA = -1.5;
const FLOOR = SEA + OVER_SEA;
// Over land, trees and rocks stand up to this many of the landing page's eye
// heights above the ground (TREES_TALL in birds.wgsl), and it flies above the
// highest of them, over hill and valley.
const TREES_TALL = 0.21;
const CEILING = 1.7;
const NEAR_CEILING = 0.4; // this close below the ceiling it is tipped down
const NEAR_GROUND = 0.4; // and this close over the ground it pulls up
const HEIGHT_EASE = 0.1; // how far the height bar's band goes to each new reading of the flock
const CLOUD_BASE = 1.95; // where the thermals' cumuli float, a little above the ceiling
const PARTY_OUT = 0.7; // how far from the middle parties of birds start
const FLOCK_REACH = 7; // the radius of the flock's circle (see Flock.round); the raptor's is a little wider, to come at it from outside
const ROAM = 8;
const REST_SHARE = 0.6; // of the tired birds, how many land in a level, where they are wanted in the air
const SOFT = 7;
const GLANCE = 5; // radians a second it is turned along a cliff it flies straight at
const GLANCE_SLOWS = 2.5; // and how fast that takes its speed (per second)
const BREEZE = WINDS.indexOf('Breeze');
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
// As tall as the cog, so the two buttons match.
const PAUSE_PICTURE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 0.7h6.5v22.6H3zM14.5 0.7H21v22.6h-6.5z"/></svg>';

// The cameras, which Tab goes through in turn.
type CameraMode = 'behind' | 'eye' | keyof typeof OUTSIDE | 'flyby' | 'overview';
const CAMERAS: { mode: CameraMode; name: string }[] = [
  { mode: 'behind', name: 'Behind the falcon' },
  { mode: 'eye', name: 'Through its eyes' },
  { mode: 'side', name: 'Beside the falcon' },
  { mode: 'front', name: 'In front of the falcon' },
  { mode: 'above', name: 'Above the falcon' },
  { mode: 'below', name: 'Below the falcon' },
  { mode: 'flyby', name: 'The falcon flies by' },
  { mode: 'overview', name: 'The whole flock' },
];
const SWITCH_TIME = 0.7; // seconds to move from one camera to the next
const DEG = Math.PI / 180;
// Rising air lifting the falcon, the camera behind it lags below, then eases
// back and up and tilts to the ground, which is seen dropping away.
const LIFT_LAG = 0.08; // how far the camera stays below, world units
const LIFT_BACK = 0.275; // how far it eases back
const LIFT_UP = 0.16; // and up
const LIFT_TILT = 0.27; // how far it tilts down, radians

const STORAGE_KEY = 'flocksim.settings';
const BEST_KEY = 'flocksim.falcon3d.level';
const STARS_KEY = 'flocksim.falcon3d.stars';
const SCORES_KEY = 'flocksim.falcon3d.scores'; // the best score on each level
const CAMERA_KEY = 'flocksim.falcon3d.camera';
const LEARNT_KEY = 'flocksim.falcon3d.tutorial'; // the tutorial has been flown to its end
const BIRD_KEY = 'flocksim.falcon3d.bird'; // which bird the player flies
const BIRDS_KEY = 'flocksim.falcon3d.birds'; // '1' once the cheat has opened every bird
const WON_BIRDS_KEY = 'flocksim.falcon3d.won-birds'; // birds won on levels since dropped
const SLOW_KEY = 'flocksim.falcon3d.slow-motion'; // '1' or '0', once chosen
const WISPS_KEY = 'flocksim.falcon3d.wisps'; // '0' once turned off: the pale streaks in rising air
const SOARERS_KEY = 'flocksim.falcon3d.soarers'; // '0' once turned off: the birds circling in it
const SWISH_KEY = 'flocksim.falcon3d.climb-sound'; // '0' once turned off: the swishing wind of a climb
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
// The plunge came in as levels 46 to 50 (December 2026): what was won from
// there on moves up five, once.
const LAYOUT_KEY = 'flocksim.falcon3d.layout';
try {
  if (!localStorage.getItem(LAYOUT_KEY)) {
    for (const key of [STARS_KEY, SCORES_KEY]) {
      const kept = loadNumbers(key);
      if (kept.length <= 45) continue;
      kept.splice(45, 0, 0, 0, 0, 0, 0);
      localStorage.setItem(key, JSON.stringify(Array.from(kept, (n) => n ?? 0)));
    }
    const best = Number(localStorage.getItem(BEST_KEY)) || 0;
    if (best > 45) localStorage.setItem(BEST_KEY, String(best + 5));
    localStorage.setItem(LAYOUT_KEY, '2');
  }
  // Four of the five bonus flights, levels 61 to 63 and 65, were dropped: their
  // birds now come with chapters. One already won stays open, and the lanner's
  // level, the fourth, is now the first.
  if (!['3', '4', '5'].includes(localStorage.getItem(LAYOUT_KEY)!)) {
    const stars = loadNumbers(STARS_KEY);
    const had = ([[60, 'seaeagle'], [61, 'gyrfalcon'], [62, 'saker'], [64, 'bald']] as const).filter(([i]) => stars[i]);
    if (had.length) localStorage.setItem(WON_BIRDS_KEY, JSON.stringify(had.map(([, id]) => id)));
    for (const key of [STARS_KEY, SCORES_KEY]) {
      const kept = loadNumbers(key);
      if (kept.length <= 60) continue;
      kept.splice(60, 5, kept[63] ?? 0);
      localStorage.setItem(key, JSON.stringify(Array.from(kept, (n) => n ?? 0)));
    }
    const best = Number(localStorage.getItem(BEST_KEY)) || 0;
    if (best > 60) localStorage.setItem(BEST_KEY, '60');
    localStorage.setItem(LAYOUT_KEY, '3');
  }
  // The last bonus flight, level 61, went too: the lanner now comes with White
  // cliffs. One already won stays open.
  if (!['4', '5'].includes(localStorage.getItem(LAYOUT_KEY)!)) {
    if (loadStars()[60]) {
      const had = JSON.parse(localStorage.getItem(WON_BIRDS_KEY) ?? '[]') as string[];
      localStorage.setItem(WON_BIRDS_KEY, JSON.stringify([...had, 'lanner']));
    }
    for (const key of [STARS_KEY, SCORES_KEY]) {
      const kept = loadNumbers(key);
      if (kept.length > 60) localStorage.setItem(key, JSON.stringify(kept.slice(0, 60)));
    }
    const best = Number(localStorage.getItem(BEST_KEY)) || 0;
    if (best > 59) localStorage.setItem(BEST_KEY, '59');
    localStorage.setItem(LAYOUT_KEY, '4');
  }
  // Reedbed came in as levels 51 to 55: what was won from there on moves up five.
  if (localStorage.getItem(LAYOUT_KEY) !== '5') {
    for (const key of [STARS_KEY, SCORES_KEY]) {
      const kept = loadNumbers(key);
      if (kept.length <= 50) continue;
      kept.splice(50, 0, 0, 0, 0, 0, 0);
      localStorage.setItem(key, JSON.stringify(kept));
    }
    const best = Number(localStorage.getItem(BEST_KEY)) || 0;
    if (best > 50) localStorage.setItem(BEST_KEY, String(best + 5));
    localStorage.setItem(LAYOUT_KEY, '5');
  }
} catch {
  // private browsing
}
// Whether level i can be flown: any won, the one after a level won, and a
// chapter's first, once its `after`, if any, is won.
const isOpen = (i: number, stars = loadStars()) => {
  const best = Number(localStorage.getItem(BEST_KEY)) || 0; // kept by earlier versions, and the cheat
  const won = (n: number) => (stars[n] ?? 0) > 0 || n < best;
  const { first, after } = chapterOf(i);
  return won(i) || won(i - 1) || (i === first && (after === undefined || won(after)));
};
// The bird level i is flown with, if it or its chapter is made for one.
const birdOf = (i: number): RaptorId | undefined => LEVELS[i].flush?.bird ?? LEVELS[i].lent ?? chapterOf(i).bird?.id;
// What opens a bird, if it has yet to be opened: stars in a chapter.
const lockedBy = (id: RaptorId, stars = loadStars()): string | undefined => {
  if (localStorage.getItem(BIRDS_KEY) === '1' || localStorage.getItem(WON_BIRDS_KEY)?.includes(`"${id}"`)) return undefined;
  const chapter = CHAPTERS.find((c) => prizeOf(c)?.id === id);
  return chapter && starsIn(chapter, stars) < prizeOf(chapter)!.stars ? `${prizeOf(chapter)!.stars} ★ in ${chapter.name}` : undefined;
};
// Free flight offers only what the levels have opened: a land with a level open
// in it, prey an open level hunts, and birds of prey that have been opened.
const openLevels = () => {
  const stars = loadStars();
  return LEVELS.filter((_, i) => isOpen(i, stars));
};
// The hunts for a quarry on its own, on the ground, on the water or in it. Each
// comes with its hunter: speeds and cameras are tuned to the pair.
interface FreeHunt {
  prey: string;
  land: string;
  winter?: boolean; // only in winter
  hunter: RaptorId;
  met: (L: Level) => boolean; // whether level L hunts it
  level: () => Level;
}
const SPOTS: [number, number][] = [[0.75, -3.25], [2.5, -3], [3.25, -2.25], [3, -2.5], [1.25, 0]];
const swimmers = (land: 'Sea' | 'Marsh', prey: 'Coot' | 'Young coot' | 'Eider', raft: Swimmers): FreeHunt => ({
  prey,
  land,
  hunter: land === 'Marsh' ? 'harrier' : 'seaeagle',
  met: (L) => !!L.raft && (L.land ?? 'Sea') === land && L.prey === prey,
  level: () => ({ ...(land === 'Marsh' ? marshHunt(raft, prey) : winterStorm(raft)), stars: [0, 0], hour: 0 }),
});
const FREE_HUNTS: FreeHunt[] = [
  { prey: 'Hare', land: 'Mountains', hunter: 'eagle', met: (L) => !!L.hare && L.prey !== 'Ptarmigan', level: () => ({ ...hareHunt(1.5, 0.3), stars: [0, 0], hour: 0, hare: { spots: SPOTS } }) },
  { prey: 'Ptarmigan', land: 'Mountains', winter: true, hunter: 'gyrfalcon', met: (L) => !!L.hare && L.prey === 'Ptarmigan', level: () => ({ ...fowlHunt(), stars: [0, 0], hour: 0, hare: { spots: SPOTS, tires: 14 } }) },
  { prey: 'Fish', land: 'Mountains', hunter: 'osprey', met: (L) => !!L.fish, level: () => ({ ...fishHunt(), goal: 0, seconds: 0, stars: [0, 0], hour: 0 }) },
  swimmers('Sea', 'Eider', { birds: 8, wide: 0.014, nerve: 0.075, dives: 3, drakes: 0.55 }),
  swimmers('Marsh', 'Coot', { birds: 8, wide: 0.012, nerve: 0.075, dives: 3, shore: [0.015, 0.06] }),
  swimmers('Marsh', 'Young coot', { birds: 4, wide: 0.01, nerve: 0.05, dives: 2, shore: [0.008, 0.02] }),
];
// What can be chosen now, and what is: the lands, the prey over the one chosen
// (flocks first), and the hunt, if that prey is hunted on its own.
const freePick = () => {
  const open = openLevels();
  const flocks = open.filter((L) => !L.hare && !L.fish && !L.raft);
  const won = FREE_HUNTS.filter((h) => !lockedBy(h.hunter) && open.some(h.met));
  const hunts = won.filter((h) => !h.winter || freeChoice.season === WINTER);
  const over = (land: string, from = hunts): string[] => [
    ...FREE_PREY[land].filter((prey) => flocks.some((L) => L.prey === prey)),
    ...from.filter((h) => h.land === land).map((h) => h.prey),
  ];
  const lands = FREE_LANDSCAPES.filter((name) => open.some((L) => (L.land ?? 'Sea') === name) && over(name).length);
  const chosen = FREE_LANDSCAPES[freeChoice.landscape];
  const land = lands.includes(chosen) ? chosen : lands[0];
  const names = over(land);
  const prey = names.includes(freeChoice.prey) ? freeChoice.prey : names[0];
  return { lands, land, names, offered: over(land, won), prey, hunt: hunts.find((h) => h.land === land && h.prey === prey), fishing: hunts.some((h) => h.prey === 'Fish'), inWinter: won.filter((h) => h.winter && h.land === land && !hunts.includes(h)).map((h) => h.prey) };
};
// The fisher and its fish are only in the mountains: kept in mind what was
// chosen before, to go back to with another bird.
const goFishing = () => {
  const { land, prey } = freePick();
  if (prey !== 'Fish') freeChoice.before = { landscape: FREE_LANDSCAPES.indexOf(land), prey };
  Object.assign(freeChoice, { prey: 'Fish', landscape: FREE_LANDSCAPES.indexOf('Mountains') });
};
// A quarry hunted on its own has no end to it either: after each, another.
const freeLevel = (): Level => {
  const { prey, hunt } = freePick();
  if (hunt) return { ...hunt.level(), goal: Infinity, seconds: 0, hour: FISH_HOUR, season: undefined, clouds: undefined, wind: undefined };
  return {
    goal: 0, seconds: 0, birds: FREE_SIZES[freeChoice.size].birds, crowd: 4, stars: [0, 0], hour: 19.3,
    prey: prey as Prey, rivals: freeChoice.hawks, aim: { cone: 0.22, range: 0.65, homing: 1.5 }, jink: 1.6,
  };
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
  const { light } = await startDiagnostics();
  bakeAhead(0); // trees in leaf: the first level is over the sea, and the first over land is in autumn
  // The loading screen shows the land of the level the game opens at.
  const first = LEVELS[nextUp()].land ?? 'Sea';
  document.getElementById('loader')?.setAttribute('data-land', first);
  const gpu = await prepareGpu(canvas, LANDSCAPES.indexOf(first), light);
  gpu.device.lost.then((info) => showMessage(`The GPU device was lost: ${info.message}`));

  if (gpu.compat) {
    const chapter = CHAPTERS.find(({ name }) => name === 'Red walls')!;
    LEVELS.splice(chapter.first, STAND_IN.length, ...STAND_IN);
    Object.assign(chapter, { name: 'Warm air', where: 'over the hills' });
    // Nor can the marsh: its coots are hunted on the open sea, and the roost is over the hills.
    const reeds = CHAPTERS.find(({ name }) => name === 'Reedbed')!;
    Object.assign(reeds, { name: 'Calm water', where: 'young birds off the coast' });
    LEVELS.forEach((L, i) => {
      if (L.land !== 'Marsh') return;
      L.land = L.raft ? undefined : 'Hills';
      if (L.raft) L.tip = i === reeds.first ? 'Come in low, and be there as one comes up.' : undefined;
    });
  }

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

  let chosen: RaptorId = RAPTORS.find(({ id }) => id === localStorage.getItem(BIRD_KEY) && !lockedBy(id))?.id ?? 'falcon';
  let bird = chosen; // the one flown: the chosen one, or the one a chapter is made for (see setUp)
  const flight = () => {
    const f = raptor(bird).flight;
    return hunting ? { ...f, cruise: f.cruise * HARE_PACE, dive: f.dive * HARE_PACE * HARE_STOOPS, sprint: f.sprint && { ...f.sprint, speed: f.sprint.speed * HARE_PACE } } : f;
  };
  // What else is a speed or a fall, at the eagle's pace; and metres to a world unit.
  const slowed = () => (hunting ? HARE_PACE : 1);
  const metres = () => (hunting ? HARE_METRES : METRES);
  const fowl = () => hunting && current().prey === 'Ptarmigan';
  const quarryLong = () => (fowl() || afloat() ? FOWL_LENGTH : HARE_LENGTH);
  let cameraIndex = Math.max(0, CAMERAS.findIndex(({ mode }) => mode === localStorage.getItem(CAMERA_KEY)));
  const mode = () => CAMERAS[cameraIndex].mode;
  const orbit = new OrbitCamera(canvas, () => mode() === 'overview', () => {});
  // The sea lies as far below the landing page's camera as it first looks
  // as it does there; the other cameras fly over it nearer or further.
  const eyeHeight = orbit.eye[1] - SEA;
  // How low the falcon and the cameras may go: just over the sea, or over the trees on the land.
  let floor = FLOOR; // where the ground lies lowest
  const cliffs = new Cliffs(eyeHeight);
  const rests = new Rests(eyeHeight); // where tired birds come down
  let coast = false; // over the coast: the sea, and cliffs beside it
  let walled = false; // there or in the canyons: rock to fly beside, not through
  let marsh = false; // over the reedbed: its reeds and trees are what stands there
  const reedsAt = (x: number, z: number) => marshHeight(x / eyeHeight, z / eyeHeight) * eyeHeight;
  // The reeds give way before a bird dropping into them; the trees do not.
  const REEDS_PART = 0.65;
  const reedFloor = (x: number, z: number) => {
    const high = reedsAt(x, z);
    return high < 0.1 * eyeHeight ? high * (1 - REEDS_PART * dived) : high;
  };
  const floorAt = (x: number, z: number) =>
    walled ? floor + cliffs.groundAt(x, z) : marsh ? floor + reedFloor(x, z) : overLand ? floor + (flock?.updraught?.groundAt(x, z, LANDSCAPES[settings.landscape] === 'Hills', eyeHeight) ?? 0) : floor + (LANDSCAPES[settings.landscape] === 'Sea' ? Math.max(skerryHeight(x, z), afloat() ? under : 0) : 0);
  // Over land, rising air to soar in (none over the sea).
  const thermals = new Thermals(FLOOR, CEILING);
  let soaring = false; // in rising air, this frame
  let climbRate = 0; // how fast it gains height, world units a second, smoothed
  let toldOfLift = false; // the toast that says so, once a flight
  let overLand = false;
  let levelClouds: number | null = null; // the level's own sky, until the player picks another
  const cloudsNow = () => levelClouds ?? settings.clouds;
  let levelWind: number | null = null; // and its own wind
  // At the coast a still day has its breeze off the sea, and in the canyons one up from the plain, or there would be no lift along the rock.
  const windNow = () => levelWind ?? (walled && settings.wind === 0 && [0, 1].includes(cloudsNow()) ? BREEZE : settings.wind);
  let toldOfSlope = false;
  let toldOfStamina = false;
  let toldOfTired = false;
  // How fast the wind rises up the land's slopes at x, y, z (updraught.ts).
  const slopeLift = (x: number, y: number, z: number) =>
    walled ? (flock ? cliffs.liftAt(x, y, z, flock.wind, SEA, CEILING) : 0) : overLand && !marsh ? (flock?.updraught?.liftAt(x, y, z, LANDSCAPES[settings.landscape] === 'Hills', flock.wind, eyeHeight, SEA, CEILING) ?? 0) : 0;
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
  // The rough test of a feeding flock: how nearly the birds have seen it.
  const seenMeter = el('div', 'herd-meter falcon-seen');
  const seenFill = el('div', 'herd-meter-fill');
  seenMeter.append(seenFill);
  const seenLabel = el('span', 'falcon-bar-label', 'Seen');
  seenLabel.hidden = seenMeter.hidden = true;
  hud.append(hudLevel, hudCaught, hudTime, barLabel, bar, wingLabel, wingMeter, comboLabel, comboMeter, seenLabel, seenMeter);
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
  // The way to the feeding flock (see drawFlockMark).
  const flockMarks = [0, 1, 2].map(() => {
    const [box, arrow, text] = [el('div', 'falcon-flock'), el('span', 'falcon-flock-arrow', '➤'), el('span', '')];
    box.append(arrow, text);
    box.hidden = true;
    return { box, arrow, text };
  });
  const hareDot = el('div', 'falcon-hare-dot'); // blinks on the hare as it is picked out
  hareDot.hidden = true;
  // How high it flies, from the sea or the lowest ground to as high as it can
  // go, with the ground right below it and the heights most of the flock is at.
  const heightBar = el('div', 'falcon-height');
  heightBar.setAttribute('aria-hidden', 'true');
  const heightLine = el('div', 'falcon-height-line');
  const heightGround = el('div', 'falcon-height-ground');
  const heightFlock = el('div', 'falcon-height-flock');
  // While it climbs, the height just gained, below the bird.
  const heightGain = el('div', 'falcon-height-gain');
  const heightBird = el('div', 'falcon-height-bird');
  heightBird.innerHTML = '<svg viewBox="-15 -8 30 15"><path d="M-14 -5Q-7 -7 -2 -1Q0 -3 2 -1Q7 -7 14 -5Q7 -3 3 3L0 5L-3 3Q-7 -3 -14 -5Z"/></svg>';
  heightBar.append(heightFlock, heightLine, heightGround, heightGain, heightBird);
  heightBar.hidden = true;
  const lessonBox = el('div', 'falcon-lesson'); // what the tutorial asks for now
  lessonBox.setAttribute('role', 'status');
  lessonBox.hidden = true;
  const ring = el('div', 'falcon-target');
  const lock = el('div', 'falcon-lock');
  lock.hidden = true;
  const cameraLabel = el('button', 'falcon-camera');
  cameraLabel.title = 'Change the camera (C or Tab)';
  cameraLabel.hidden = true;
  const card = el('div', 'herd-card');
  card.hidden = true;
  const home = el('a', 'herd-home', '← FlockSim');
  home.href = './';
  // Over everything while a land just chosen is still being made (the page's own
  // loading screen does this for the first).
  const wait = el('div', 'falcon-wait');
  wait.hidden = true;
  wait.setAttribute('role', 'status');
  const waitTitle = el('div', 'loader-title');
  const waitBar = el('div', 'loader-bar');
  const waitFill = el('div', 'loader-fill');
  waitBar.append(waitFill);
  const waitWay = new WaitBar(wait, waitFill, 'falcon', LAND_TAKES);
  wait.append(waitTitle, waitBar, el('div', 'loader-status', 'Shaping the land…'));
  // The falcon of the page's loading screen, flying above the name while it shows.
  const flapping = (window as { loaderFalcon?: (canvas: HTMLCanvasElement) => () => void }).loaderFalcon;
  let waitFalcon: (() => void) | null = null; // stops it
  const showWait = (waiting: boolean) => {
    if (waiting) wait.dataset.land = LANDSCAPES[settings.landscape]; // its backdrop (public/loader.css)
    if (waiting === !wait.hidden) return;
    wait.hidden = !waiting;
    card.inert = waiting; // no starting a flight over land that isn't there
    if (waiting) {
      waitTitle.textContent = LANDSCAPES[settings.landscape];
      if (!flapping) return;
      const canvas = el('canvas', 'loader-falcon'); // a new one each time: a worker keeps the one it drew
      canvas.width = 409;
      canvas.height = 700;
      canvas.setAttribute('aria-hidden', 'true');
      wait.prepend(canvas);
      const stop = flapping(canvas);
      waitFalcon = () => {
        stop();
        canvas.remove();
      };
    } else {
      waitFalcon?.();
      waitFalcon = null;
    }
  };
  let awaited: Flock | null = null; // the flock whose land is being waited for, and since when
  let awaitedSince = 0;
  let waitDrawn = true; // its loading screen has been drawn, so that the land may be made
  let waitFull = 0; // when its bar will have filled, all being there: ms, as performance.now
  let arrived = false; // all of it has been in place
  // Before each frame of `flock`: shows the loading screen until its land is in
  // place. False while that frame is to be left out: the first holds up the page
  // for seconds, and must wait until the screen is drawn.
  const landReady = (flock: Flock): boolean => {
    if (document.querySelector('#loader')) return true; // (the page's own does, see whenDrawn)
    const now = performance.now();
    if (flock !== awaited) {
      awaited = flock;
      awaitedSince = now;
      waitFull = 0;
      arrived = !flock.awaitsLand;
      waitDrawn = arrived;
      showWait(!arrived);
      if (arrived) waitWay.shown(LANDSCAPES[settings.landscape]);
      else {
        void waitWay.start(LANDSCAPES[settings.landscape]).then(() => {
          if (awaited === flock) waitDrawn = true;
        });
      }
    }
    // (Once there it stays: more detail, or another season, comes in while flying.)
    if (arrived) return true;
    if (!waitDrawn) return false;
    if (flock.awaitsSky) awaitedSince = now; // (compiling takes as long as it takes)
    if (!waitFull && (!flock.awaitsLand || now - awaitedSince > LAND_WAIT)) waitFull = now + waitWay.finish(flock.awaitsLand);
    arrived = !!waitFull && now >= waitFull;
    flock.unseen = !arrived; // nothing is seen: the trees may come up in haste
    if (arrived) showWait(false);
    return true;
  };
  // A dive's rush of air: streaks of it flying past, the edges darkening.
  const rush = el('canvas', 'falcon-rush');
  const rushPen = rush.getContext('2d');
  // The plunge's water: spray, and drops on the camera's glass.
  const wet = new Wet(el('canvas', 'falcon-wet'), 1 / 330);
  let wetPhase = 'fly';
  let flapped = 0; // whether this downstroke is heard yet
  // Steering with the pointer: a faint mark at the middle of the view and a
  // line from it to the pointer. On a touchscreen: a stick where the thumb
  // comes down, and buttons to attack and to pause.
  const aim = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  aim.classList.add('falcon-aim');
  aim.innerHTML = '<circle r="5"/><line/><circle class="tip" r="3"/>';
  const [aimMiddle, aimLine, aimTip] = Array.from(aim.children) as SVGElement[];
  // Where the bird of prey is flying, as the settings' Aim has it (drawFlight).
  const flightMark = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  flightMark.classList.add('falcon-flight');
  flightMark.innerHTML = '<circle/><rect rx="3"/>';
  const [flightCircle, flightSquare] = Array.from(flightMark.children) as SVGElement[];
  const stickBase = el('div', 'falcon-stick');
  const stickKnob = el('div', 'falcon-stick-knob');
  // Until a finger comes down it rests in the bottom left corner, to show that
  // dragging steers; its words go once a finger has.
  const stickLabel = el('div', 'falcon-stick-label', 'Drag to steer');
  stickBase.append(stickKnob, stickLabel);
  stickBase.hidden = true;
  const touchBar = el('div', 'falcon-touch');
  const diveButton = el('button', 'falcon-dive', 'Attack');
  diveButton.title = 'Hold to attack';
  const pauseButton = el('button', 'falcon-pause');
  pauseButton.innerHTML = PAUSE_PICTURE;
  pauseButton.title = 'Pause (Esc)';
  pauseButton.setAttribute('aria-label', 'Pause');
  const grabButton = el('button', 'falcon-grab', 'Grab');
  grabButton.title = 'Grab the bird as it comes within reach';
  const hoverButton = el('button', 'falcon-hover', 'Hover'); // over the fish only
  hoverButton.title = 'Hold to hover';
  hoverButton.hidden = true;
  // (From the right: the row is laid out backwards, and Zoom joins before Grab,
  // so over the fish it reads Zoom, Hover, Attack.)
  touchBar.append(diveButton, hoverButton, grabButton);
  touchBar.hidden = true;
  pauseButton.hidden = true;
  const settingsButton = el('button', 'falcon-settings');
  settingsButton.innerHTML = COG_PICTURE;
  settingsButton.title = 'Settings (S)';
  settingsButton.setAttribute('aria-label', 'Settings');
  settingsButton.hidden = true;
  const skipLabel = el('div', 'falcon-skip');
  skipLabel.hidden = true;
  document.body.append(hareDot, skipLabel, rush, wet.canvas, aim, stickBase, ring, flightMark, lock, ...flockMarks.map(({ box }) => box), hud, lessonBox, hint, airBox, heightBar, cameraLabel, touchBar, pauseButton, settingsButton, card, home);
  document.body.append(wait);

  let level = nextUp();
  let free = false; // flying freely, rather than a level
  let learning = false; // the tutorial: a free flight with lessons
  let hunting = false; // after a hare (set by setUp, from the level), or fish
  let plunge: Plunge | null = null; // and this is its hunt (set by setUp)
  let ripples: Ripple[] = []; // what their splashes leave on the marsh's still water
  let raft: Raft | null = null; // Winter storm's birds on the water (set when they settle)
  let rafted = new Float32Array(0); // as written to the flock
  let under = 0; // how high the sea's waves stand under the eagle, in world units
  let taking = -1; // which of them is written flying, for the catch
  const afloat = () => hunting && !!current().raft;
  let plungeSnatched = -Infinity; // the last grab it has been told of
  // After a hare: still high up and looking; looking close; where on the
  // ground; how nearly picked out; and where it was last seen.
  let aloft = false;
  let foundAt = Infinity; // when the hare was picked out (`flown`)
  let soughtFrom = 0; // and since when it has been looked for
  let stooped = 0; // how far the view is tipped down to the land, 0 to 1
  let lesson = 0;
  let praised = 0; // seconds the lesson's tick still shows, before the next
  let flush: Flush | null = null; // the level's birds are on the ground (see setUp)
  let perch: [number, number] = FLUSH_AT; // the middle of where they are
  // Each field or ledge they are on: its middle, how far out they go, and how
  // far they see from it.
  let fields: { at: [number, number]; wide: number; sees: number }[] = [];
  const freely = () => free && !learning;
  // The free flight as it was set up: a season changed in flight leaves its hunt be.
  let freeNow: Level | null = null;
  // What the free flight's briefing has chosen is loaded only on Start: until
  // then the world behind it stays as it was, under the sky it had.
  let unstarted = false;
  let freeWorld = false; // the world there is was set up for a free flight
  let freeSky: number | 'clock' | null = null; // and this is its sky
  const freeBird = () => {
    const L = freeLevel();
    const own = freeChoice.bird && !lockedBy(freeChoice.bird) ? freeChoice.bird : undefined;
    return L.flush?.bird ?? L.lent ?? own ?? chosen;
  };
  const current = () => (learning ? PRACTICE : free ? (freeNow ??= freeLevel()) : LEVELS[level]);
  let flock: Flock | null = null;
  let playing = false;
  let left = 0;
  let caught = 0;
  let lastCatch = 0;
  let swerving = 0; // how far it leans into its swerve at a bird
  let flockAt: [number, number] | null = null; // between which heights most of the flock flies
  let grabbed = -Infinity; // when it last caught a bird (`flown`)
  let grabSide = 0; // and to which side of it the bird was: 1 its left, -1 its right
  let onContact: (() => void) | null = null; // what shows once that bird is in its feet
  // Slow motion at a catch, off to begin with where the device asks for less motion.
  let wisps = localStorage.getItem(WISPS_KEY) !== '0';
  let soarers = localStorage.getItem(SOARERS_KEY) !== '0';
  let swishes = localStorage.getItem(SWISH_KEY) !== '0';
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
  let chased = 0; // and those run down in a sprint
  let below = 0; // and those a sprint took from beneath
  let sprangFrom = 0; // how high the sprint began
  let divesOnly = false; // steered down while the attack is held, it dives, whatever is ringed, till let go
  let missed = 0; // the attacks on a ringed bird that caught nothing
  let striking = false; // this dive has had a bird ringed, and caught none yet
  let emptyAt = Infinity; // when it counts as missed, unless word of a catch comes first
  let lastEmpty = -Infinity; // when an attack last came to nothing, since the player last let go
  // How far along the level's goal is.
  const reached = (L: Level) => (L.rule === 'high' ? high : L.rule === 'chase' ? chased : L.rule === 'below' ? below : L.rule === 'combo' ? bestCombo : L.rule === 'points' ? score : caught);
  const reachedText = (L: Level) => {
    if (L.fish) return `${caught} of ${L.goal} points`;
    if (L.rule === 'high') return `${high} of ${L.goal} high dives`;
    if (L.rule === 'chase') return `${chased} of ${L.goal} run down`;
    if (L.rule === 'below') return `${below} of ${L.goal} from beneath`;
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
  let sprinting = false; // chasing a bird on the level
  let approaching = false; // flapping hard toward the flock, with no bird ringed yet: no attack
  let dropping = false; // this hold of the attack is a dive: it does not turn into an approach
  let flapSpeed = false; // its speed above cruising came from its wings, not from a dive
  let chasing = 0; // the same, eased, for its wings
  let borne = 0; // how far rising air carries it, 0 to 1, eased, for its wings
  let laden = 0; // how hard it beats them carrying a bird off, 0 to 1, eased
  let levelFor = 0; // seconds it has flown about level
  let pulledUp = false; // the ground alone has tipped it up, not the player
  let thrown = false; // its wings are up from a strike, its next beat yet to begin
  let steepFor = 0; // seconds it has been climbing steeply on its wings
  let sprintSpent = 0; // the strength this attack's sprint has cost
  let chasedAt = -Infinity; // when the bird it sprints after was last seen
  let tired = false; // tired out: it can't climb until the player lets go and some strength is back
  let dry = false; // the attack is held with its wings tired out
  let spentFor = 0; // seconds the bar still flashes so
  let spentWord = -1; // which of SPENT_WORDS it says
  let played = 0;
  let hour = LEVELS[0].hour; // the level's
  let levelSky: number | 'clock' | null = null; // the sky T chose instead of a level's, if any
  // The sky chosen: the free flight keeps its own, chosen on its briefing too.
  const skyChoice = () => (freely() ? freeChoice.sky : levelSky);
  const chooseSky = (sky: number | 'clock' | null) => {
    if (freely()) {
      freeChoice.sky = sky;
      if (!unstarted) freeSky = sky;
      store(FREE_KEY, JSON.stringify(freeChoice));
    } else levelSky = sky;
  };
  const skyNow = () => {
    const sky = freeWorld ? freeSky : levelSky;
    return sky === null ? hour : sky === 'clock' ? clockHour() : sky;
  };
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
  let speed = raptor('hawk').flight.cruise;
  let turning = 0;
  let bank = 0;
  let dived = 0; // 0 to 1, eased, for the cameras
  let liftLag = 0; // how fast rising air lifts it, 0 to 1, eased quickly, for the camera's lag
  let liftView = 0; // and slowly, for its easing back and tilting
  const calm = matchMedia('(prefers-reduced-motion: reduce)'); // the camera does not react to lift then
  // Motes in the air about the falcon, still in the world: flying past them
  // they streak by, the faster the longer.
  const motes: Vec3[] = [];
  let flown = 0; // seconds, all told
  // The bird it has its eye on: which way it lies (as yaw and pitch), how far, and when seen.
  // As the word of it is a frame or two old, with its velocity, and when that was on the flock's clock.
  let prey: { at: Vec3; vel: Vec3; when: number; seen: number } | null = null;
  // The bird it has its eye on: which way it is, and how far.
  const sighted = () => {
    if (!prey || flown - prey.seen >= SIGHTING) return null;
    const at = add(prey.at, prey.vel, Math.max(0, Math.min((flock?.flown ?? 0) - prey.when, WORD_LATE)));
    const [x, y, z] = add(at, falcon.pos as Vec3, -1);
    return { yaw: Math.atan2(z, x), pitch: Math.atan2(y, Math.hypot(x, z)), distance: Math.hypot(x, y, z), at };
  };
  const keys = new Set<string>();
  // The pointer's steer and climb, -1 to 1 each (right and up), while it
  // steers; how the dive is held other than with Space; and whether the
  // keys have taken over from the pointer, until it next moves.
  const stick = { x: 0, y: 0, on: false };
  const diveBy = new Set<string>(); // 'mouse', 'touch', 'button', 'pad'
  let keysLead = false;
  // Hover held other than with Shift: by its button, and by a controller's ✕.
  let touchHover = false;
  let padHover = false;
  // Looking about: the head, the pointer or finger whose drag turns it, and
  // until when a trackpad's swipe holds it turned.
  const head = new Head();
  let looker: { id: number; x: number; y: number; mouse: boolean } | null = null;
  let lookUntil = 0;
  let mousePressed = false; // a mouse button went down on the view
  const letGo = () => {
    keys.clear();
    diveBy.clear();
    touchHover = false;
    stick.on = false;
    thumb = null;
    looker = null;
    mousePressed = false;
    stickBase.hidden = true;
  };
  // The player's grab (Grab by hand): only while attacking, and not again too soon.
  let snatchedAt = -Infinity; // when (`flown`)
  let snatchEarly = false; // at a ringed bird that has not been within reach since
  const snatch = () => {
    if (!falconOptions.grab || !playing || cinema || !falcon.diving || flown - snatchedAt < SNATCH_REST) return;
    snatchedAt = flown;
    snatchEarly = !!sighted();
  };
  const diveHeld = () => keys.has(' ') || diveBy.size > 0;
  const heading = (): Vec3 => [Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), Math.cos(pitch) * Math.sin(yaw)];

  // The cameras' own state: each looks the way the falcon flies, lagging a little.
  let behindDir: Vec3 = [1, 0, 0];
  let eyeDir: Vec3 = [1, 0, 0];
  let course = 0; // its heading over the ground, for the views from outside
  const flyby = new Flyby();
  // A drag or a swipe turns the head, or from outside circles the bird.
  const lookBy = (dx: number, dy: number) => head.lookBy(dx, dy, mode() in OUTSIDE ? Math.PI : undefined);
  let from: Pose | null = null; // while moving from one camera to the next: where it started
  let moved = 1; // and how far along it is, 0 to 1
  let pose: Pose = { eye: orbit.eye, ahead: [0, 0, -1], up: [0, 1, 0], fov: 50 * DEG };

  const placeFalcon = () => {
    // In from the side away from the sun, toward the flock with the sun beyond it.
    const sun = skyAt(skyNow(), autumnIn(settings.season), springIn(settings.season), winterIn(settings.season)).light.dir;
    const toSun = Math.atan2(sun[2], sun[0]);
    yaw = toSun + (Math.random() - 0.5) * 0.6;
    falcon.pos = [-Math.cos(yaw) * 2.3, 0.5, -Math.sin(yaw) * 2.3];
    if (flush) {
      perch = walled ? cliffs.ledge(LEDGE_IN, LEDGE_DROP, Math.random()) : FLUSH_AT;
      const wide = walled ? LEDGE_WIDE : flush.wide ?? FLUSH_WIDE;
      fields = flush.second
        ? [{ at: perch, wide, sees: SEES_BIG }, { at: NEXT_FIELD, wide: NEXT_WIDE, sees: SEES_SMALL }]
        : [{ at: perch, wide, sees: 1 }];
      yaw = Math.random() * Math.PI * 2;
      const from = mix(...FLUSH_FROM, Math.random());
      const mid = [0, 1].map((k) => fields.reduce((sum, f) => sum + f.at[k], 0) / fields.length);
      falcon.pos = [mid[0] - Math.cos(yaw) * from, SEA + 1, mid[1] - Math.sin(yaw) * from];
    }
    if (hunting) {
      startHunt();
      aloft = !fowl() && !afloat(); // the gyrfalcon comes in low, and so does the eagle over the sea
      foundAt = Infinity;
      soughtFrom = flown;
      stooped = 1;
    }
    pitch = 0;
    speed = flight().cruise;
    turning = 0;
    bank = 0;
    falcon.vel = heading().map((v) => v * speed);
    behindDir = heading();
    eyeDir = heading();
    course = yaw;
    flyby.reset();
  };

  // The birds of the rough test on the ground, once the land is known: as
  // Flock.writeBirds takes them, and when each goes up (`flown`).
  type Doing = keyof typeof FEEDS;
  // (`hop` is how far through its flutter it is, 0 to 1, or -1 on the ground.)
  interface Feeder { doing: Doing; left: number; turn: number; step: number; down: number; hop: number; takes: number; high: number }
  let hopIn = 0; // seconds to the next flutter
  // (`home` is each bird's field; the first `lookouts` of them only watch.)
  let landed: { birds: Float32Array; shown: Float32Array; feeds: Feeder[]; goes: Float32Array; facing: number; home: Uint8Array; lookouts: number; size: number } | null = null;
  let seen = 0; // how nearly they have seen the goshawk, 0 to 1
  let burstAt = Infinity; // when they did (`flown`)
  let seenFrom = 0; // and how far off it was
  let hidden = false; // close enough to be seen, but behind something
  // How high the ground and what grows on it stand at (x, z), over the sea's level.
  const landAt = (x: number, z: number) => (marsh ? reedsAt(x, z) : current().raft ? 0 : walled ? cliffs.groundAt(x, z) : flock?.updraught?.groundAt(x, z, !hunting, eyeHeight) ?? 0);
  // (In the mountains the woods hide, each as a solid bank.)
  const coverAt = (x: number, z: number) => {
    if (walled || marsh) return 0;
    if (!hunting) return flock?.updraught?.coverAt(x, z, eyeHeight) ?? 0;
    const woods = flock?.updraught?.woodsAt(x, z, eyeHeight) ?? 0;
    return woods > HARE_WOODS ? woods : 0;
  };
  // And the ground under their feet, in the world: on a cliff, its rock as drawn.
  const standAt = (x: number, z: number) => sills?.topAt(x, z).y ?? SEA + landAt(x, z);
  let trodden: Rest[] = []; // the place they are on (as Flock takes it)
  let sills: Sills | null = null; // the cliff they rest on, as drawn
  const settle = () => {
    if (!flock?.updraught) return;
    sills = walled ? sillsOf(cliffs.canyon, flock.noiseTable, eyeHeight) : null;
    if (walled && !sills) return; // not worked out yet
    const n = flock.count;
    const birds = new Float32Array(n * 8);
    const out = walled ? cliffs.face(...perch).way : null; // the way in from the edge
    const { updraught } = flock;
    trodden = sills
      ? [{ at: [perch[0], sills.topAt(...perch).y, perch[1]], wide: LEDGE_WIDE, perches: [], top: (x, z) => sills!.topAt(x, z) }]
      : fields.map(({ at, wide }) => groundThere(updraught, at[0], at[1], wide, eyeHeight));
    // A bigger bird keeps further off the rest, and walks faster.
    const size = kindSize(current().prey);
    const lookouts = flush?.lookouts ?? 0;
    const home = Uint8Array.from({ length: n }, (_, i) => (i < n * (1 - (flush?.second ?? 0)) ? 0 : 1));
    const facing = out ? Math.atan2(-out[1], -out[0]) : Math.random() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const field = fields[home[i]];
      if (i < lookouts) {
        const at = facing + ((i + Math.random() * 0.4) / lookouts) * Math.PI * 2;
        const [x, z] = [field.at[0] + Math.cos(at) * field.wide * LOOKOUT_OUT, field.at[1] + Math.sin(at) * field.wide * LOOKOUT_OUT];
        birds.set([x, standAt(x, z) + STANDS, z, 300, Math.cos(at) * 0.01, 0, Math.sin(at) * 0.01, 0], i * 8);
        continue;
      }
      let [x, z] = field.at;
      for (let tries = 0; tries < 12; tries++) {
        if (sills && out) {
          // Along the brink, most of them right at it.
          const along = (Math.random() - 0.5) * 2 * LEDGE_WIDE;
          const brink = sills.brinkBy(perch[0] - out[1] * along, perch[1] + out[0] * along);
          if (!brink) continue;
          const back = LEDGE_EDGE + Math.random() ** 5 * LEDGE_DEEP;
          [x, z] = [brink.at[0] + brink.way[0] * back, brink.at[1] + brink.way[1] * back];
          if (!sills.topAt(x, z).on) continue;
        } else {
          const at = Math.random() * Math.PI * 2;
          const wide = field.wide * Math.sqrt(Math.random());
          [x, z] = [field.at[0] + Math.cos(at) * wide, field.at[1] + Math.sin(at) * wide];
        }
        let room = true;
        for (let k = 0; room && k < i; k++) room = Math.hypot(birds[k * 8] - x, birds[k * 8 + 2] - z) > FLUSH_ROOM * size;
        if (room) break;
      }
      const a = facing + (Math.random() - 0.5) * 2 * FEEDS_ASKEW; // a feeding flock mostly faces one way
      birds.set([x, standAt(x, z) + STANDS, z, 300, Math.cos(a) * 0.01, 0, Math.sin(a) * 0.01, 0], i * 8);
    }
    const feeds: Feeder[] = [];
    for (let i = 0; i < n; i++) {
      const doing = i < lookouts ? 'look' : (['walk', 'probe', 'probe', 'look'] as const)[Math.floor(Math.random() * 4)];
      feeds.push({ doing, left: Math.random() * FEEDS[doing][1], turn: 0, step: Math.random() * Math.PI * 2, down: doing === 'probe' ? 1 : 0, hop: -1, takes: 1, high: 0 });
    }
    const shown = birds.slice();
    // Its height over the ground, now that the ground is known.
    falcon.pos[1] = floorAt(falcon.pos[0], falcon.pos[2]) + mix(...FLUSH_HIGH, Math.random());
    landed = { birds, shown, feeds, goes: new Float32Array(n).fill(Infinity), facing, home, lookouts, size };
    feed(0);
  };
  // The flock walks and feeds, till it is seen. Each bird's place and facing go
  // on in `birds`; what is drawn is written from `shown`, its feet on the
  // ground, with how far its head is down and where its step is (see
  // vs_species in species.wgsl).
  const feed = (dt: number) => {
    if (!landed || !flock) return;
    const { birds, shown, feeds, facing, home, lookouts, size } = landed;
    hopIn -= dt;
    if (hopIn <= 0) {
      hopIn = mix(HOP_EVERY[0], HOP_EVERY[1], Math.random());
      // A few close by one another, or it would hardly show.
      const first = Math.floor(Math.random() * feeds.length);
      const near = (i: number) => Math.hypot(birds[i * 8] - birds[first * 8], birds[i * 8 + 2] - birds[first * 8 + 2]);
      const lot = feeds.map((_, i) => i).sort((a, b) => near(a) - near(b)).slice(0, Math.round(mix(HOP_BIRDS[0], HOP_BIRDS[1], Math.random())));
      for (const i of lot) {
        if (i < lookouts || feeds[i].hop >= 0) continue;
        Object.assign(feeds[i], { hop: 0, takes: mix(HOP_TAKES[0], HOP_TAKES[1], Math.random()), high: mix(HOP_HIGH[0], HOP_HIGH[1], Math.random()) });
      }
    }
    feeds.forEach((bird, i) => {
      const b = i * 8;
      if (bird.hop >= 0) {
        bird.hop += dt / bird.takes;
        const heading = Math.atan2(birds[b + 6], birds[b + 4]);
        const [hx, hz] = [Math.cos(heading), Math.sin(heading)];
        const [x, z] = [birds[b] + hx * HOP_GOES * dt, birds[b + 2] + hz * HOP_GOES * dt];
        // (Never out past a cliff's edge.)
        if (!sills || sills.topAt(x, z).on) birds.set([x, standAt(x, z) + STANDS, z], b);
        if (bird.hop < 1) {
          const up = Math.sin(bird.hop * Math.PI) * bird.high;
          bird.step = (bird.step + HOP_BEATS * Math.PI * 2 * dt) % (Math.PI * 2);
          shown.set([birds[b], birds[b + 1] + up, birds[b + 2], bird.step, hx * HOP_GOES, Math.cos(bird.hop * Math.PI) * bird.high, hz * HOP_GOES, 0], b);
          return;
        }
        bird.hop = -1;
      }
      bird.left -= dt;
      if (i < lookouts) {
        // Head up, looking out from the flock, one way and then the other.
        const { at } = fields[home[i]];
        const way = Math.atan2(birds[b + 2] - at[1], birds[b] - at[0]) + LOOKOUT_SWAY * Math.sin(flown * 0.6 + i * 2.4);
        birds[b + 4] = Math.cos(way) * 0.01;
        birds[b + 6] = Math.sin(way) * 0.01;
      } else if (bird.left <= 0) {
        bird.doing = bird.doing !== 'walk' ? (Math.random() < 0.7 ? 'walk' : bird.doing === 'look' ? 'probe' : 'look') : Math.random() < 0.8 ? 'probe' : 'look';
        bird.left = mix(FEEDS[bird.doing][0], FEEDS[bird.doing][1], Math.random());
        bird.turn = (Math.random() - 0.5) * 2; // radians a second
      }
      const down = bird.doing === 'probe' ? 0.8 + 0.2 * Math.sin(bird.step + bird.left * PROBES * Math.PI * 2) : 0;
      bird.down += Math.min(Math.max(down - bird.down, -HEAD_MOVES * dt), HEAD_MOVES * dt);
      if (bird.doing === 'walk') {
        const [x, z] = [birds[b], birds[b + 2]];
        let heading = Math.atan2(birds[b + 6], birds[b + 4]) + bird.turn * dt;
        // One at the flock's edge turns back into it, and each keeps about to
        // the way the rest face.
        // (On a cliff top, one by the edge turns back from it too.)
        const field = fields[home[i]];
        const atEdge = !!sills && !sills.topAt(x + Math.cos(heading) * LEDGE_EDGE, z + Math.sin(heading) * LEDGE_EDGE).on;
        const way = atEdge ? cliffs.face(x, z).way : null;
        const out = atEdge || Math.hypot(x - field.at[0], z - field.at[1]) > field.wide;
        const toward = way ? Math.atan2(way[1], way[0]) : out ? Math.atan2(field.at[1] - z, field.at[0] - x) : facing;
        const off = Math.atan2(Math.sin(toward - heading), Math.cos(toward - heading));
        if (out || Math.abs(off) > FEEDS_ASKEW) heading += Math.sign(off) * 1.5 * dt;
        const [hx, hz] = [Math.cos(heading), Math.sin(heading)];
        if (!atEdge) {
          birds[b] = x + hx * WALKS * size * dt;
          birds[b + 2] = z + hz * WALKS * size * dt;
          birds[b + 1] = standAt(birds[b], birds[b + 2]) + STANDS;
        }
        birds[b + 4] = hx * 0.01;
        birds[b + 6] = hz * 0.01;
        bird.step = (bird.step + STEPS * dt) % (Math.PI * 2);
      }
      shown.set(birds.subarray(b, b + 8), b);
      shown[b + 1] -= STANDS;
      shown[b + 3] = 300 + bird.down;
      shown[b + 7] = bird.doing === 'walk' ? bird.step + 0.001 : 0;
    });
    flock.writeBirds(0, shown);
  };
  // The hare: it sits, now and then sits up or hops a step, and once it has
  // seen the eagle it runs, with a sharp turn now and then. Never off the
  // ground, so its way is worked out here and not by the flock's rules.
  let reaching = 0; // how far the feet are thrown out at the hare, before they have it
  let heaving = 0; // and how hard its wings already beat for it
  let hare = { home: [0, 0] as [number, number], heading: 0, aim: 0, left: 0, turnIn: 0, step: 0, gait: 0, up: false, moves: false, loosed: -Infinity, side: 1, jinked: -Infinity, nerve: 0.5, dropped: false };
  const settleHare = () => {
    const birds = new Float32Array(8);
    const { spots } = current().hare!;
    const [x, z] = spots[Math.floor(Math.random() * spots.length)];
    const way = Math.random() * Math.PI * 2;
    hare = { home: [x, z], heading: way, aim: way, left: 2, turnIn: 0, step: 0, gait: 0, up: false, moves: false, loosed: -Infinity, side: 1, jinked: -Infinity, nerve: fowl() ? mix(...FOWL_FLUSHES, Math.random()) : 0.5, dropped: false };
    birds.set([x, standAt(x, z) + STANDS * HARE_SMALL, z, SITTING_DOWN, Math.cos(hare.heading) * 0.01, 0, Math.sin(hare.heading) * 0.01, 0]);
    // (The ptarmigan has walked in the snow to where it sits.)
    trodden = fowl() ? [snowAt(x, z)] : [];
    fields = [{ at: [x, z], wide: 0, sees: 1 }];
    landed = { birds, shown: birds.slice(), feeds: [], goes: new Float32Array(1).fill(Infinity), facing: hare.heading, home: new Uint8Array(1), lookouts: 0, size: 1 };
    startHunt(); // again, now it is known where the hare sits
  };
  // The eagle starts somewhere round the edge, out of the mark's reach of the
  // hare, flying inward.
  const startHunt = () => {
    const at = landed && hunting ? (afloat() ? raft?.centre ?? [0, 0] : hare.home) : [0, 0];
    const round = Math.random() * Math.PI * 2;
    const far = fowl() ? FOWL_STARTS : afloat() ? (marsh ? MARSH_STARTS : RAFT_STARTS) : HARE_STARTS;
    const [px, pz] = [at[0] + Math.cos(round) * far, at[1] + Math.sin(round) * far];
    falcon.pos = [px, fowl() ? SEA + landAt(px, pz) + HARE_HIGH : SEA + (marsh ? landAt(px, pz) + MARSH_HIGH : afloat() ? RAFT_HIGH : HARE_SOAR), pz];
    yaw = round + Math.PI + (Math.random() - 0.5);
    falcon.vel = heading().map((v) => v * speed);
    behindDir = eyeDir = heading();
    course = yaw;
    flyby.reset();
  };
  const hareRuns = () => (flown - burstAt < HARE_DASH || flown - hare.jinked < HARE_JINK_FAST ? HARE_DASHES * (current().hare?.dash ?? 1) : HARE_RUNS);
  const slopeToward = (x: number, z: number, way: number, far: number) =>
    Math.abs(landAt(x + Math.cos(way) * far, z + Math.sin(way) * far) - landAt(x, z)) / far;
  // Whether water lies that way, within `far`.
  const wetToward = (x: number, z: number, way: number, far: number) =>
    [0.25, 0.5, 1].some((t) => landAt(x + Math.cos(way) * far * t, z + Math.sin(way) * far * t) < WATER_STANDS * eyeHeight);
  const goable = (x: number, z: number, aim: number) => {
    let best = aim;
    let least = Infinity;
    // Ways ever farther to either side of the aim.
    for (let n = 0; n <= 32; n++) {
      const way = aim + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * (Math.PI / 16);
      if (wetToward(x, z, way, 0.3) || Math.hypot(x + Math.cos(way) * 0.2, z + Math.sin(way) * 0.2) > HARE_KEEPS) continue;
      const steep = Math.max(slopeToward(x, z, way, 0.04), slopeToward(x, z, way, 0.08), slopeToward(x, z, way, 0.25));
      if (steep <= HARE_STEEP) return way;
      if (steep < least) [best, least] = [way, steep];
    }
    return best;
  };
  const moveHare = (dt: number) => {
    if (!landed) return;
    const { birds } = landed;
    let [x, , z] = birds;
    const runs = burstAt !== Infinity;
    const home = () => Math.atan2(hare.home[1] - z, hare.home[0] - x);
    if (runs) {
      hare.turnIn -= dt;
      const away = Math.atan2(z - falcon.pos[2], x - falcon.pos[0]);
      // The eagle all but on it, coming its way: hard aside, across its line.
      const close = Math.hypot(x - falcon.pos[0], birds[1] - falcon.pos[1], z - falcon.pos[2]);
      const comes = falcon.vel[0] * (x - falcon.pos[0]) + falcon.vel[2] * (z - falcon.pos[2]) > 0;
      if (comes && close < hare.nerve && flown - hare.jinked > HARE_JINK_REST) {
        const line = Math.atan2(falcon.vel[2], falcon.vel[0]);
        hare.side = Math.sin(hare.heading - line) < 0 ? -1 : 1;
        hare.aim = line + hare.side * HARE_JINK;
        hare.jinked = flown;
        hare.nerve = mix(...HARE_JINKS, Math.random());
        hare.turnIn = mix(...HARE_TURNS, Math.random()) * (current().hare?.turns ?? 1);
      } else if (hare.turnIn <= 0) {
        // Zig, then zag.
        hare.side = -hare.side;
        hare.aim = away + hare.side * mix(...HARE_ZIGS, Math.random());
        hare.turnIn = mix(...HARE_TURNS, Math.random()) * (current().hare?.turns ?? 1);
      }
    } else {
      hare.left -= dt;
      if (hare.left <= 0) {
        const what = Math.random();
        const strayed = Math.hypot(x - hare.home[0], z - hare.home[1]) >= HARE_STRAYS;
        hare.up = what < 0.25;
        // It turns only as it hops, a few at a time, round in a curve.
        // (Moving gives it away, to an eye high up.)
        hare.moves = what > 0.6;
        if (hare.moves) hare.aim = strayed ? home() : hare.heading + (Math.random() - 0.5) * 2.5;
        hare.left = hare.moves ? mix(1, 3, Math.random()) / HARE_HOPS_A_SECOND : mix(1, 3, Math.random());
      }
      // It keeps to the open, unless it is running for cover.
      if (hare.moves && (flock?.updraught?.woodsAt(x + Math.cos(hare.heading) * 0.2, z + Math.sin(hare.heading) * 0.2, eyeHeight) ?? 0) > HARE_WOODS) {
        hare.aim = home();
      }
    }
    // Not up or down a steep slope, into a lake, nor off the land: it takes
    // the nearest way to the one it meant that is none of these.
    if (runs || hare.moves) hare.aim = goable(x, z, hare.aim);
    // Sitting, moving or running, it goes over from one to the next by degrees.
    const gait = runs ? 2 : hare.moves ? 1 : 0;
    hare.gait += Math.max(-HARE_QUICKENS * dt, Math.min(HARE_QUICKENS * dt, gait - hare.gait));
    const off = Math.atan2(Math.sin(hare.aim - hare.heading), Math.cos(hare.aim - hare.heading));
    const turn = (runs ? HARE_SWERVES : HARE_WHEELS * Math.min(hare.gait, 1)) * dt;
    hare.heading += Math.max(-turn, Math.min(turn, off * Math.min(1, 12 * dt)));
    // A stride comes to its end before it sits again.
    if (hare.gait > 0 || hare.step > 0) {
      const next = hare.step + Math.PI * 2 * mix(HARE_HOPS_A_SECOND, HARE_BOUNDS_A_SECOND, Math.max(hare.gait - 1, 0)) * dt;
      hare.step = hare.gait === 0 && next >= Math.PI * 2 ? 0 : next % (Math.PI * 2);
    }
    // (A slow hop covers its ground while off it, stretched out.)
    const lunge = 1 - Math.cos(hare.step);
    const speed = mix(HARE_WALKS * Math.min(hare.gait, 1) * lunge, hareRuns(), Math.max(hare.gait - 1, 0));
    // (Still coming round from a way it can't go, it waits to have turned.)
    const come = Math.cos(hare.aim - hare.heading) > 0.99;
    if (!wetToward(x, z, hare.heading, 0.06) && (come || slopeToward(x, z, hare.heading, 0.08) <= HARE_STEEP)) {
      x += Math.cos(hare.heading) * speed * dt;
      z += Math.sin(hare.heading) * speed * dt;
    }
    const pose = hare.gait > 0 || hare.up ? 300 : SITTING_DOWN;
    const quick = 0.01 + hare.gait * 0.01; // (tells vs_hare its gait)
    birds.set([x, standAt(x, z) + STANDS * HARE_SMALL, z, pose, Math.cos(hare.heading) * quick, 0, Math.sin(hare.heading) * quick, hare.step]);
    fields[0].at = [x, z];
  };
  // Writes the hare to the flock. A bird on the ground can't be taken, so as
  // the eagle's feet reach it, it is written flying, for the catch there.
  const drawHare = () => {
    reaching = heaving = 0;
    if (!landed || !flock || grabbed > -Infinity || flown - hare.loosed < HARE_LOOSE) return;
    const { birds, shown } = landed;
    const rel = [0, 1, 2].map((k) => birds[k] - falcon.pos[k]);
    const away = Math.hypot(...rel);
    const ahead = norm(falcon.vel as Vec3);
    const along = rel[0] * ahead[0] + rel[1] * ahead[1] + rel[2] * ahead[2];
    const beside = Math.sqrt(Math.max(away * away - along * along, 0));
    shown.set(birds);
    shown[1] -= STANDS * HARE_SMALL;
    if (falcon.diving && falcon.cooldown !== NEVER && beside < CATCH_SIDE * 2 && along > 0) {
      // The feet go out ahead of the strike, and are there when it lands.
      const due = Math.max(along - HARE_TALONS * HARE_SMALL, 0) / Math.max(Math.hypot(...falcon.vel), 0.01);
      reaching = smooth((HARE_REACHES - due) / (HARE_REACHES * 0.7));
      heaving = smooth((HARE_HEAVES - due) / 0.3);
      if (along <= HARE_GRIP && beside < HARE_BESIDE) {
        hare.loosed = flown;
        // Flying, its place is the top of its back, where the talons close.
        const high = HARE_TALL * HARE_LENGTH * PREDATOR_SIZE_3D * settings.birdSize;
        shown.set([birds[0], shown[1] + high, birds[2], 0, birds[4], 0, birds[6], 0]);
      }
    }
    flock.writeBirds(0, shown);
    // The eye is on it as on any bird, so that it is ringed and the dive helped.
    if (away < current().aim.range && along > away * Math.cos(HARE_EYED)) {
      const speed = burstAt === Infinity ? 0 : hareRuns();
      prey = { at: [birds[0], birds[1], birds[2]], vel: [Math.cos(hare.heading) * speed, 0, Math.sin(hare.heading) * speed], when: flock.flown, seen: flown };
    }
  };
  // (By the hunting land's own heights, not the farm's, which groundThere takes.)
  const snowAt = (x: number, z: number): Rest => {
    const height = (gx: number, gz: number) => SEA + landAt(gx, gz);
    return { at: [x, height(x, z), z], wide: 0.02, perches: [], top: (gx, gz) => ({ y: height(gx, gz), on: 1 }), over: (gx, gz) => height(gx, gz) + coverAt(gx, gz) };
  };
  // The ptarmigan: frozen in the snow till the falcon is all but on it; then up
  // and away, hard at first and slower as it tires, down the fell, throwing
  // itself aside as the falcon closes. Some drop back into the snow, once well
  // ahead, and must be found again. Its way is worked out here, as the hare's.
  const moveFowl = (dt: number) => {
    const { birds } = landed!;
    let [x, y, z] = birds;
    const rel = [x - falcon.pos[0], y - falcon.pos[1], z - falcon.pos[2]];
    const close = Math.hypot(...rel);
    const comes = falcon.vel[0] * rel[0] + falcon.vel[1] * rel[1] + falcon.vel[2] * rel[2] > 0;
    const { tires = FOWL_TIRES, drops, turns = 1 } = current().hare!;
    const away = Math.atan2(rel[2], rel[0]);
    const line = Math.atan2(falcon.vel[2], falcon.vel[0]);
    const aside = () => {
      hare.side = Math.sin(away - line) < 0 ? -1 : 1;
      hare.aim = line + hare.side * FOWL_JINK;
      hare.jinked = flown;
      hare.nerve = mix(...FOWL_JINKS, Math.random());
      hare.turnIn = mix(...HARE_TURNS, Math.random()) * 2 * turns;
    };
    if (burstAt === Infinity) {
      if (!playing || close > hare.nerve || !comes) return;
      burstAt = flown;
      aside(); // out from under the strike
      hare.heading = hare.aim;
      showToast('It’s up!', 1);
    }
    const air = flown - burstAt;
    const speed = mix(FOWL_FLEES, FOWL_TIRED, smooth(air / tires));
    hare.turnIn -= dt;
    if (comes && close < hare.nerve && flown - hare.jinked > FOWL_JINK_REST) aside();
    else if (hare.turnIn <= 0) {
      // Away from the falcon, by the way that falls the most.
      let least = Infinity;
      for (let k = -3; k <= 3; k++) {
        const way = away + k * 0.4;
        const [px, pz] = [x + Math.cos(way) * 0.25, z + Math.sin(way) * 0.25];
        const cost = Math.max(landAt(px, pz), 0) + Math.abs(k) * 0.008 + Math.random() * 0.01 + Math.max(Math.hypot(px, pz) - HARE_KEEPS, 0);
        if (cost < least) [hare.aim, least] = [way, cost];
      }
      hare.turnIn = mix(...HARE_TURNS, Math.random()) * 2 * turns;
    }
    const off = Math.atan2(Math.sin(hare.aim - hare.heading), Math.cos(hare.aim - hare.heading));
    hare.heading += Math.max(-4 * dt, Math.min(4 * dt, off));
    x += Math.cos(hare.heading) * speed * dt;
    z += Math.sin(hare.heading) * speed * dt;
    const ground = standAt(x, z);
    const rise = Math.max(-FOWL_SINKS, Math.min(FOWL_CLIMBS, (ground + FOWL_FLIES + coverAt(x, z) - y) * 4));
    y = Math.max(y + rise * dt, ground + STANDS * HARE_SMALL);
    fields[0].at = [x, z];
    if (drops && !hare.dropped && air > drops && close > FOWL_DROPS_CLEAR && !wetToward(x, z, hare.heading, 0.01) && coverAt(x, z) === 0) {
      hare.dropped = true;
      hare.nerve = mix(...FOWL_FLUSHES, Math.random());
      burstAt = Infinity;
      foundAt = Infinity;
      soughtFrom = flown;
      trodden = [...trodden, snowAt(x, z)]; // (a new list, so its tracks are laid)
      birds.set([x, ground + STANDS * HARE_SMALL, z, SITTING_DOWN, Math.cos(hare.heading) * 0.01, 0, Math.sin(hare.heading) * 0.01, 0]);
      showToast('It has dropped into the snow', 2);
      return;
    }
    // Quick beats, then a glide on stiff wings; more gliding as it tires.
    const glides = (air % 2.2) > 2.2 - 0.3 - 0.6 * smooth(air / tires);
    hare.step = (hare.step + Math.PI * 2 * FOWL_BEATS * dt) % (Math.PI * 2);
    birds.set([x, y, z, glides ? 0 : hare.step, Math.cos(hare.heading) * speed, rise, Math.sin(hare.heading) * speed, 1]);
  };
  // Writes it to the flock. In the air the GPU could take it from as far off as
  // any bird, so the falcon takes nothing till its feet are there.
  const drawFowl = () => {
    reaching = heaving = 0;
    if (!landed || !flock || grabbed > -Infinity || flown - hare.loosed < HARE_LOOSE) return;
    const { birds, shown } = landed;
    const rel = [0, 1, 2].map((k) => birds[k] - falcon.pos[k]);
    const away = Math.hypot(...rel);
    const ahead = norm(falcon.vel as Vec3);
    const along = rel[0] * ahead[0] + rel[1] * ahead[1] + rel[2] * ahead[2];
    const beside = Math.sqrt(Math.max(away * away - along * along, 0));
    const flies = burstAt !== Infinity;
    shown.set(birds);
    if (!flies) shown[1] -= STANDS * HARE_SMALL;
    let takes = false;
    if (flies && falcon.diving && falcon.cooldown !== NEVER && beside < CATCH_SIDE && along > 0) {
      const due = Math.max(along - HARE_TALONS * HARE_SMALL, 0) / Math.max(Math.hypot(...falcon.vel), 0.01);
      reaching = smooth((HARE_REACHES - due) / (HARE_REACHES * 0.7));
      heaving = smooth((HARE_HEAVES - due) / 0.3);
      takes = along <= FOWL_GRIP && beside < FOWL_BESIDE;
    }
    if (takes) {
      hare.loosed = flown;
      shown[3] = 0;
      shown[7] = 0;
    } else falcon.cooldown = NEVER;
    flock.writeBirds(0, shown);
    if (away < current().aim.range && along > away * Math.cos(HARE_EYED)) {
      prey = { at: [birds[0], birds[1], birds[2]], vel: flies ? [birds[4], birds[5], birds[6]] : [0, 0, 0], when: flock.flown, seen: flown };
    }
  };
  // Winter storm: the birds on the water (raft.ts). `landed` holds only the
  // one the eagle is nearest to, for the mark, the zoom and the dot on it.
  // How far out on the water (x, z) is, in the marsh; below 0 on land.
  const offShore = (x: number, z: number) => -(marshAt(x / eyeHeight, z / eyeHeight)?.[0] ?? 1) * eyeHeight;
  // Whether it is open there, clear of the reeds as they are drawn: a bird among them would seem to sit on them.
  const openWater = (x: number, z: number) => marshOpen(x / eyeHeight, z / eyeHeight);
  // Whether the reeds or a tree hide `at` from the camera.
  const behindReeds = ([x, y, z]: Vec3) => {
    const [ex, ey, ez] = pose.eye;
    return marshHides([x / eyeHeight, (y - SEA) / eyeHeight, z / eyeHeight], [ex / eyeHeight, (ey - SEA) / eyeHeight, ez / eyeHeight]);
  };
  // Somewhere on its pools as far from the reeds as `waters` asks; null before it is laid out.
  const poolFor = ({ shore = [0.01, 0.05] }: Swimmers): [number, number] | null => {
    if (!marshAt(0, 0)) return null;
    let best: [number, number] = [0, 0];
    let off = Infinity;
    for (let k = 0; k < 4000 && off > 0; k++) {
      const [way, far] = [Math.random() * Math.PI * 2, 3.5 * Math.sqrt(Math.random())];
      const at: [number, number] = [Math.cos(way) * far, Math.sin(way) * far];
      if (!openWater(...at)) continue;
      const out = offShore(...at);
      const miss = Math.max(shore[0] - out, out - shore[1], 0);
      if (miss < off) [off, best] = [miss, at];
    }
    return best;
  };
  // Whether a bird on the water at (bx, bz) and the harrier can see each other over the reeds.
  const overReeds = (bx: number, bz: number) => {
    const [x, y, z] = falcon.pos;
    const far = Math.hypot(x - bx, z - bz);
    for (let s = REEDS_STEP; s < far - REEDS_STEP; s += REEDS_STEP) {
      const t = s / far;
      if (reedsAt(bx + (x - bx) * t, bz + (z - bz) * t) > (y - SEA) * t) return false;
    }
    return true;
  };
  const settleRaft = () => {
    const waters = current().raft!;
    const way = Math.random() * Math.PI * 2;
    let at: [number, number] | null = [Math.cos(way) * 0.4, Math.sin(way) * 0.4];
    if (marsh) at = poolFor(waters);
    if (!at) return; // (the marsh is still being laid out: asked again)
    raft = new Raft(waters, at, marsh ? openWater : undefined);
    rafted = new Float32Array(waters.birds * 8);
    taking = -1;
    hare.loosed = -Infinity;
    const [x, z] = raft.centre;
    const birds = new Float32Array([x, SEA, z, SITTING_DOWN, 0.01, 0, 0, 0]);
    fields = [{ at: [x, z], wide: 0, sees: 1 }];
    landed = { birds, shown: birds.slice(), feeds: [], goes: new Float32Array(1).fill(Infinity), facing: 0, home: new Uint8Array(1), lookouts: 0, size: 1 };
    startHunt();
    drawRaft(); // (already on the water behind the briefing)
  };
  // How high the waves stand at the `k`th of the places drawRaft asks for, in world units (none in the marsh).
  const swellOf = (k: number) => (marsh ? 0 : (flock?.swellAt(k) ?? 0) * eyeHeight);
  const moveRaft = (dt: number) => {
    raft!.step(dt, [falcon.pos[0], falcon.pos[1] - SEA, falcon.pos[2]], falcon.vel as Vec3, !marsh || overReeds(...raft!.centre));
    for (const { x, z } of raft!.splashes) {
      const on = raft!.swimmers.findIndex((s) => s.x === x && s.z === z);
      wet.throwUp([x, SEA + (marsh || on < 0 ? 0 : swellOf(on)), z], 70, 0.45);
      if (marsh) splashOn(ripples, x, z, 0.4, { metre: 1 / 330, open: openWater });
    }
    const said = raft!.say();
    if (said) showToast(said, 1.2);
  };
  // Writes them to the flock. As the eagle's feet reach one, it is written
  // flying, for the catch there, as the hare is: once, and then left alone till
  // word of the catch is in, or it would be written loose again out of the claws.
  const drawRaft = () => {
    reaching = heaving = 0;
    if (!landed || !flock || !raft || grabbed > -Infinity) return;
    if (flown - hare.loosed >= HARE_LOOSE) taking = -1;
    const left = taking; // written flying already
    const ahead = norm(falcon.vel as Vec3);
    const high = HARE_TALL * HARE_LENGTH * PREDATOR_SIZE_3D * settings.birdSize;
    let takes = false;
    let target = -1; // the one it has its eye on
    let best = Infinity;
    let nearest = -1; // and the nearest to be seen, for the mark
    let near = Infinity;
    // The birds ride the waves, and the eagle skims over them.
    const places = raft.swimmers.flatMap((s) => [s.x / eyeHeight, s.z / eyeHeight]);
    places.push(falcon.pos[0] / eyeHeight, falcon.pos[2] / eyeHeight);
    flock.probeSea(places);
    under = swellOf(raft.swimmers.length);
    raft.swimmers.forEach((s, i) => {
      const b = i * 8;
      const swell = swellOf(i);
      const dived = s.under > 0;
      rafted.set([s.x, dived ? SEA - 0.5 : SEA + swell + RAFT_FLOATS, s.z, SITTING_DOWN, Math.cos(s.heading) * 0.01, 0, Math.sin(s.heading) * 0.01, 0], b);
      if (dived) return;
      const rel = [s.x - falcon.pos[0], rafted[b + 1] - falcon.pos[1], s.z - falcon.pos[2]];
      const away = Math.hypot(...rel);
      const along = rel[0] * ahead[0] + rel[1] * ahead[1] + rel[2] * ahead[2];
      const beside = Math.sqrt(Math.max(away * away - along * along, 0));
      if (away < near) [near, nearest] = [away, i];
      if (away < current().aim.range && along > away * Math.cos(HARE_EYED) && beside < best) [best, target] = [beside, i];
      if (takes || (taking >= 0 && taking !== i)) return;
      if (taking < 0 && falcon.diving && falcon.cooldown !== NEVER && beside < CATCH_SIDE * 2 && along > 0) {
        const due = Math.max(along - HARE_TALONS * HARE_SMALL, 0) / Math.max(Math.hypot(...falcon.vel), 0.01);
        reaching = Math.max(reaching, smooth((HARE_REACHES - due) / (HARE_REACHES * 0.7)));
        heaving = Math.max(heaving, smooth((HARE_HEAVES - due) / 0.3));
        if (along <= HARE_GRIP && beside < HARE_BESIDE) {
          taking = i;
          hare.loosed = flown;
        }
      }
      if (taking === i) {
        takes = true;
        rafted[b + 1] = SEA + swell + RAFT_FLOATS + high;
        rafted[b + 3] = 0;
        rafted[b + 7] = 0;
      }
    });
    if (left < 0) flock.writeBirds(0, rafted);
    else {
      if (left > 0) flock.writeBirds(0, rafted.subarray(0, left * 8));
      if (left < raft.swimmers.length - 1) flock.writeBirds(left + 1, rafted.subarray((left + 1) * 8));
    }
    const marked = taking >= 0 ? taking : target >= 0 ? target : nearest;
    if (marked >= 0) {
      const s = raft.swimmers[marked];
      const at: Vec3 = [s.x, SEA, s.z];
      landed.birds.set(at);
      fields[0].at = [s.x, s.z];
    }
    if (target >= 0) {
      const s = raft.swimmers[target];
      prey = { at: [s.x, rafted[target * 8 + 1], s.z], vel: [0, 0, 0], when: flock.flown, seen: flown };
    }
  };
  // Whether the bird standing at (bx, by, bz) sees past the hedges, trees and
  // rises between it and (x, y, z).
  const inSight = (bx: number, by: number, bz: number, x: number, y: number, z: number) => {
    const far = Math.hypot(x - bx, z - bz);
    for (let s = COVER_PAST; s < far - COVER_PAST; s += COVER_STEP) {
      const t = s / far;
      const [px, pz] = [bx + (x - bx) * t, bz + (z - bz) * t];
      const over = by + (y - by) * t - SEA - landAt(px, pz);
      if (coverAt(px, pz) > over || over < -GROUND_HIDES) return false;
    }
    return true;
  };
  // The zoom at a hare: held with X, the right button or R1, or turned on by
  // the button on the page, on the hare once it wears its mark and nothing is
  // between.
  let zoomOn = false; // by the button on the page
  let mouseZoom = false;
  let padZoom = false;
  let zoomed = 0; // 0 to 1
  const zoomButton = el('button', 'falcon-zoom', 'Zoom');
  zoomButton.append(el('span', 'falcon-key', ' (X)')); // no keys to tell of on a touch screen
  zoomButton.hidden = true;
  zoomButton.addEventListener('click', () => {
    zoomOn = !zoomOn;
    zoomButton.blur();
  });
  document.body.append(zoomButton);
  const marked = () => hunting && !!landed && playing && !cinema && mode() !== 'overview' && foundAt !== Infinity && grabbed === -Infinity;
  // Past the woods and rises, and past each tree (which hide from the zoom
  // only: the hare sees past them, and is seen).
  const hareShows = () => {
    if (!landed) return false;
    if (afloat()) return !marsh || overReeds(landed.birds[0], landed.birds[2]); // (open water: nothing to hide it)
    const [hx, hy, hz] = landed.birds;
    const [x, y, z] = falcon.pos;
    if (!inSight(hx, hy, hz, x, y, z)) return false;
    const up = hy + (quarryLong() * PREDATOR_SIZE_3D * settings.birdSize) / 2;
    const steps = Math.ceil(Math.hypot(x - hx, y - up, z - hz) / 0.006);
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      if (flock?.solids?.at(mix(hx, x, t), mix(up, y, t), mix(hz, z, t), 0, SEA, eyeHeight)) return false;
    }
    return true;
  };
  // The view, `from` closing in on the hare from the eagle's eyes.
  const zoomPose = (from: Pose, dt: number): Pose => {
    if (plunge) return lookDown(from, dt);
    const can = marked();
    const shows = can && hareShows();
    zoomButton.hidden = !can;
    zoomButton.classList.toggle('blocked', !shows);
    if (!can) zoomOn = false;
    const wants = shows && (zoomOn || keys.has('x') || (mouseZoom && mousePressed) || padZoom);
    zoomed += ((wants ? 1 : 0) - zoomed) * (1 - Math.exp(-9 * dt));
    if (!wants && zoomed < 0.01) zoomed = 0;
    document.body.classList.toggle('falcon-zoomed', zoomed > 0);
    if (!zoomed || !landed) return from;
    const [hx, hy, hz] = landed.birds;
    const long = quarryLong() * PREDATOR_SIZE_3D * settings.birdSize;
    const aim: Vec3 = [hx, hy + long / 2, hz];
    // It goes up to the hare along the eagle's line of sight, so that the land
    // about it is drawn as from close by, and stops where the view is
    // ZOOM_SHOWS of its lengths high.
    const sight = add(aim, add(falcon.pos as Vec3, heading(), 0.03 * HARE_VIEW), -1);
    const near = Math.min((ZOOM_SHOWS * long) / 2 / Math.tan(from.fov / 2), Math.hypot(...sight));
    const back = add(aim, from.eye, -1);
    // (It turns to the hare sooner than it closes in, to keep it in view; and
    // closes by shares of what is left, so that the hare grows evenly.)
    const [t, turn] = [smooth(zoomed), smooth(Math.min(zoomed * 1.8, 1))];
    const far = Math.hypot(...back);
    const eye = add(aim, norm(mixV(norm(back), norm(sight), turn)), -far * (near / far) ** t);
    eye[1] = Math.max(eye[1], SEA + landAt(eye[0], eye[2]) + 2 * long);
    return {
      eye,
      ahead: norm(mixV(from.ahead, norm(add(aim, eye, -1)), turn)),
      up: norm(mixV(from.up, [0, 1, 0], turn)),
      fov: from.fov,
    };
  };
  const stalk = (dt: number) => {
    if (!landed) {
      if (afloat()) settleRaft();
      else if (!hunting) settle();
      else if (flock?.updraught) settleHare();
    }
    if (!landed || !flock) return;
    if (!playing) {
      if (afloat() && raft) drawRaft(); // (they bob on behind the briefing)
      return;
    }
    // In free flight the catch is carried a while, and then there is another.
    if (free && hunting && grabbed > -Infinity && flown - grabbed > CARRY) {
      startOver();
      return;
    }
    if (afloat()) {
      wet.step(dt);
      if (marsh) {
        ripples = agedRipples(ripples, dt);
        const shapes: number[] = [];
        for (const r of ripples) rippleShape(shapes, r, SEA + 0.03 / 330, 1 / 330);
        flock.fish = new Float32Array(shapes);
      }
      if (grabbed > -Infinity) return;
      moveRaft(dt);
      drawRaft();
      return;
    }
    if (fowl()) {
      if (grabbed > -Infinity) return;
      if (flown - hare.loosed >= HARE_LOOSE) moveFowl(dt);
      drawFowl();
      if (burstAt !== Infinity && Math.hypot(landed.birds[0] - falcon.pos[0], landed.birds[2] - falcon.pos[2]) > FOWL_GONE) gotAway();
      return;
    }
    if (hunting) {
      moveHare(dt);
      drawHare();
      if (grabbed > -Infinity) return;
    }
    const { birds, goes } = landed;
    const [x, y, z] = falcon.pos;
    const off = (i: number) => Math.hypot(birds[i * 8] - x, birds[i * 8 + 1] - y, birds[i * 8 + 2] - z);
    if (burstAt === Infinity) {
      if (!hunting) feed(dt);
      // (A hare watches the land, not the sky: dropping doesn't catch its eye.)
      const drop = hunting ? 0 : smooth((-falcon.vel[1] - DROPS_FROM) / (DROPS_FULL - DROPS_FROM));
      const sees = SEES * (flush?.sees ?? 1) * (1 + DROP_FARTHER * drop) * (hunting ? HARE_SIGHT : 1);
      // The bird that has the best sight of it: near, facing it, and not dazzled.
      const light = skyAt(skyNow(), autumnIn(settings.season), springIn(settings.season), winterIn(settings.season)).light;
      let nearest = Infinity;
      let close = 0; // 0 out of their sight, to 1 right by one
      let atAll = false;
      let within = false; // near enough to be seen, if nothing were in the way
      for (let i = 0; i < goes.length; i++) {
        const b = i * 8;
        const d = off(i);
        const [dx, dz, hx, hz] = [x - birds[b], z - birds[b + 2], birds[b + 4], birds[b + 6]];
        const ahead = (dx * hx + dz * hz) / (Math.hypot(dx, dz) * Math.hypot(hx, hz) || 1);
        const sunward = ((x - birds[b]) * light.dir[0] + (y - birds[b + 1]) * light.dir[1] + (z - birds[b + 2]) * light.dir[2]) / ((d || 1) * Math.hypot(...light.dir));
        const dazzled = smooth((sunward - Math.cos(SUN_WIDE[1])) / (Math.cos(SUN_WIDE[0]) - Math.cos(SUN_WIDE[1])));
        // (A hare sees nearly all round.)
        const sight = (hunting ? 1 : mix(SEES_BEHIND, 1, smooth(ahead + 0.5))) * mix(1, SUN_BLINDS, dazzled * Math.min(light.strength, 1));
        const reach = sees * fields[landed.home[i]].sees * (i < landed.lookouts ? LOOKOUT_SEES : 1);
        const clear = (1 - d / (reach * sight)) * sight;
        const near = d <= SEES_AT_ALL * sight * (hunting ? HARE_SIGHT : 1);
        // (The way to it is looked along only where it would tell something.)
        if (clear <= 0 && !near) continue;
        within = true;
        if (clear <= close && d >= nearest && !near) continue;
        if (!inSight(birds[b], birds[b + 1], birds[b + 2], x, y, z)) continue;
        nearest = Math.min(nearest, d);
        close = Math.max(close, clear);
        atAll ||= near;
      }
      hidden = within && close <= 0 && !atAll;
      const tall = Math.min(Math.max((y - floorAt(x, z)) / (SEEN_TALL * slowed()), 0), 1);
      const moves = Math.max(falcon.diving ? SEEN_FAST : 1, mix(1, DROP_FASTER, drop));
      if (close > 0) seen += mix(SEEN_LOW, SEEN_HIGH, tall) * close * moves * (hunting ? HARE_NOTICES : 1) * dt;
      else seen -= SEEN_FORGETS * dt;
      seen = Math.min(Math.max(seen, 0), 1);
      if (seen < 1 && !atAll && !(hunting && nearest <= HARE_BOLTS)) return;
      seen = 1;
      burstAt = flown;
      seenFrom = nearest;
      hidden = false;
      if (nearest === Infinity) nearest = Math.min(...Array.from(goes, (_, i) => off(i)));
      for (let i = 0; i < goes.length; i++) goes[i] = flown + (off(i) - nearest) * BURST_SPREADS + Math.random() * BURST_TIMES;
      // One already fluttering goes on from where it is, at once.
      landed.feeds.forEach((bird, i) => {
        if (bird.hop < 0) return;
        birds.set(landed!.shown.subarray(i * 8, i * 8 + 3), i * 8);
        goes[i] = flown;
      });
      if (hunting) {
        hare.aim = Math.atan2(birds[2] - z, birds[0] - x) + (Math.random() - 0.5) * 0.6;
        hare.turnIn = HARE_DASH;
      }
      showToast(tooSoon() ? 'Seen too soon!' : 'Seen!', 1);
    }
    for (let i = 0; i < goes.length; i++) {
      if (hunting || goes[i] > flown) continue;
      goes[i] = Infinity;
      const b = birds.subarray(i * 8, i * 8 + 8);
      // Away from it; off a cliff top, out over the edge and down into the wind.
      const away = (walled ? landed.facing : Math.atan2(b[2] - z, b[0] - x)) + (Math.random() - 0.5) * 1.2;
      const fast = 0.2 + Math.random() * 0.08;
      const up = walled ? Math.random() * 0.07 - 0.02 : 0.2 + Math.random() * 0.12;
      flock.writeBirds(i, new Float32Array([b[0], b[1] + (walled ? 0.01 : 0), b[2], Math.random() * Math.PI * 2, Math.cos(away) * fast, up, Math.sin(away) * fast, 1]));
    }
    // The approach over, with a catch or without, they settle again for the
    // next: unless that catch was the last one wanted.
    if (reached(current()) >= current().goal) return;
    const got = grabbed > burstAt;
    if (got ? flown - grabbed > CARRY : flown - burstAt > (tooSoon() ? FLUSH_GONE : FLUSH_CHASE)) again(got);
  };
  const tooSoon = () => seenFrom > (flush?.unawares ?? UNAWARES);
  // A quarry gone: a level is lost, and free flight finds another.
  const gotAway = () => {
    if (!free) {
      lost();
      return;
    }
    showToast('It got away', 2.5);
    startOver();
  };
  const again = (got: boolean) => {
    if (hunting) {
      gotAway();
      return;
    }
    const near = (flush?.unawares ?? UNAWARES) * metres();
    showToast(got ? 'Another flock' : tooSoon() ? `Seen ${(seenFrom * metres()).toFixed(0)} m off: be within ${near.toFixed(0)} m` : 'They got away', 2.5);
    startOver();
  };
  // The next approach, from the start of one.
  const startOver = () => {
    placeFalcon();
    landed = null;
    seen = 0;
    hidden = false;
    burstAt = Infinity;
    seenFrom = 0;
    prey = null;
    falcon.diving = false;
    wings = 1;
    tired = false;
    grabbed = -Infinity;
    raft = null;
    ripples = [];
    if (flock) flock.fish = null;
  };

  const setUp = () => {
    if (free && !learning) freeNow = freeLevel();
    unstarted = false;
    freeWorld = freely();
    if (freeWorld) freeSky = freeChoice.sky;
    const L = current();
    flush = L.flush ?? null;
    hunting = !!L.hare || !!L.fish || !!L.raft;
    raft = null;
    ripples = [];
    if (flock) flock.fish = null;
    bird = (learning ? undefined : free ? freeBird() : birdOf(level)) || chosen;
    showCameraLabel();
    hour = L.hour;
    const land = freely() ? freePick().land : L.land ?? 'Sea';
    levelClouds = L.clouds ?? null;
    levelWind = L.wind ?? null;
    settings.landscape = LANDSCAPES.indexOf(land);
    settings.season = freely() ? freeChoice.season : L.season ?? 0;
    const { pace, together, share = 1 } = PREY[L.prey];
    const usual = defaultsFor(MODE_3D);
    settings.birdSize = usual.birdSize * (hunting ? HARE_SMALL : 1);
    settings.birdColour = BIRD_COLOURS.find(({ name }) => name === (hunting && L.prey !== 'Ptarmigan' && !L.raft ? 'Sparrow' : L.prey))!.colour;
    settings.minSpeed = usual.minSpeed * pace / kindSize(L.prey);
    settings.maxSpeed = usual.maxSpeed * pace / kindSize(L.prey);
    settings.alignment = usual.alignment * together;
    settings.cohesion = usual.cohesion * together;
    settings.roost = 1; // starlings gather over their roost (the others have none, see flock.ts): one flock, not strays all over the sky
    sound.setBird(L.prey);
    coast = land === 'Coast';
    cliffs.canyon = land === 'Canyon';
    walled = coast || cliffs.canyon;
    marsh = land === 'Marsh';
    // (The canyons' few trees are lower than that.)
    floor = (land === 'Sea' && !L.raft) || walled ? FLOOR : hunting ? SEA + FLUSH_FLOOR * HARE_SMALL * 2 : flush ? SEA + FLUSH_FLOOR : marsh ? SEA + 0.06 : SEA + TREES_TALL * eyeHeight + 0.05;
    thermals.reset(land !== 'Sea' && !coast && !learning && !flush && !L.fish, floor, land === 'Mountains'); // the tutorial raises its own, when it comes to it
    toldOfLift = learning; // a lesson has it soar
    overLand = land !== 'Sea' && !coast;
    toldOfSlope = false;
    toldOfStamina = learning; // a lesson tells of it
    toldOfTired = learning;
    endCinema();
    from = null;
    sinceCatch = Infinity;
    flock?.destroy();
    note('making the land and the flock');
    const count = Math.max(1, Math.round(L.birds * share)); // (none would be taken for the usual number)
    flock = new Flock(gpu, { ...settings, count, predators: 1 + (L.rivals ?? 0), hour }, startGroups(count, L.prey));
    flock.round = FLOCK_REACH;
    flock.falcon = falcon;
    note('land and flock made');
    flock.paleOverSea = true;
    flock.quarry = L.hare || L.raft ? quarryLong() : 0; // (drawn as big as it is)
    flock.afloat = !!L.raft;
    flock.drakes = L.raft?.drakes ?? 0;
    under = 0;
    reaching = heaving = 0;
    if (coast) flock.windWay = cliffs.onshore() + (Math.random() * 2 - 1) * SEA_BREEZE;
    armLong = 1;
    flock.playerKind = bird;
    sound.setRaptor(bird);
    flock.rivalsAre(L.rival ?? rivalOver(land)); // as the briefing says
    flock.watchPredators = (L.rivals ?? 0) > 0;
    rivalCaught.fill(0);
    falcon.crowd = L.crowd;
    falcon.aim = L.aim.cone;
    falcon.range = L.aim.range;
    falcon.jink = L.jink;
    falcon.diving = falcon.gripping = false;
    falcon.swoop = -1e3; // nothing is in reach, so no ring, until it has flown a frame
    falcon.chase = 0;
    sprinting = false;
    approaching = dropping = flapSpeed = false;
    chasing = 0;
    borne = 0;
    climbRate = liftLag = liftView = 0;
    laden = 0;
    levelFor = 0;
    pulledUp = false;
    thrown = false;
    falcon.fold = 0;
    placeFalcon();
    landed = null;
    seen = 0;
    hidden = false;
    burstAt = Infinity;
    seenFrom = 0;
    flockAt = null;
    flock.onHear = (h) => {
      // Eased, as a few birds more or less at its edge would make the band twitch.
      if (h.heights) flockAt = flockAt ? [mix(flockAt[0], h.heights[0], HEIGHT_EASE), mix(flockAt[1], h.heights[1], HEIGHT_EASE)] : h.heights;
      if (sound.on) sound.hear(h);
      // A bird missed in a dive: a moment passes before the ring marks another.
      const hunted = prey;
      const other = h.prey && prey && diveHeld() && flown - prey.seen < NEXT_BIRD && Math.hypot(...add(h.prey.at, prey.at, -1)) > 0.15;
      prey = h.prey && !other && h.prey.distance < current().aim.range ? { at: h.prey.at, vel: h.prey.vel, when: h.prey.when, seen: flown } : prey;
      if (h.caught > caught) {
        const more = h.caught - caught;
        caught = h.caught;
        if (h.caughtWhen > lastCatch) {
          lastCatch = h.caughtWhen;
          grabbed = flown - Math.max(0, Math.min((flock?.flown ?? 0) - h.caughtWhen, GRAB)); // the word comes a little late
          thrown = true;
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
    grabbed = snatchedAt = -Infinity;
    snatchEarly = false;
    onContact = null;
    plumes.length = 0;
    lastCrowd = 0;
    score = combo = comboLeft = bestCombo = 0;
    nearest = missedAt = emptyAt = Infinity;
    high = chased = below = missed = 0;
    striking = false;
    hinted = -Infinity;
    wings = 1;
    tired = false;
    dry = false;
    spentFor = 0;
    hint.hidden = true;
    lessonBox.hidden = true;
    hud.classList.remove('stamina');
    heightBar.classList.remove('lesson');
    hudLevelText.data = learning ? 'Tutorial' : free ? 'Free flight' : `Level ${level + 1}`;
    hud.classList.toggle('free', free);
    hud.classList.toggle('learning', learning);
    seenLabel.hidden = seenMeter.hidden = !flush || fowl() || afloat(); // a ptarmigan sits tight, seen or not
    startPlunge();
    if (import.meta.env.DEV) Object.assign(window, { flock, sound, thermals });
  };

  // The catch that wins the level: the falcon flies on by itself, seen from
  // the side the light falls on.
  const startCinema = () => {
    const [x, , z] = heading();
    const sun = skyAt(skyNow(), autumnIn(settings.season), springIn(settings.season), winterIn(settings.season)).light.dir;
    const lit = (sun[0] * z - sun[2] * x) / Math.hypot(x, z);
    cinema = { t: 0, side: Math.abs(lit) > 0.1 ? Math.sign(lit) : grabSide < 0 ? -1 : 1, dir: heading() };
    from = { ...pose };
    moved = 0;
    letGo();
    hint.hidden = true;
    toast.classList.remove('shown');
    skipLabel.textContent = padding() ? 'Press a button to skip' : touching() ? 'Tap to skip' : 'Any key to skip';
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
  const pageView = () => {
    const r = canvas.getBoundingClientRect();
    return { r, m: rig.viewProj(r.width / r.height || 1) };
  };
  // `view`: for many points in one frame, worked out once.
  const onPage = (at: Vec3, { r, m } = pageView()): [number, number] | null => {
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
    const ranDown = !fromHigh && sprintSpent > CHASE_SPENDS;
    if (ranDown) chased++;
    const fromBelow = !fromHigh && sprintSpent > 0 && falcon.pos[1] - sprangFrom > BELOW_RISES;
    if (fromBelow) below++;
    sprintSpent = 0;
    const points = (POINTS + (fromHigh ? HIGH_POINTS : 0)) * combo;
    score += points;
    const earned = [`+${points}`, combo > 1 ? `Combo ×${combo}` : '', fromHigh ? 'High dive' : current().rule === 'high' ? 'Too low to count' : '', current().rule !== 'chase' ? '' : ranDown ? 'Run down' : 'Not a chase', current().rule !== 'below' ? '' : fromBelow ? 'From beneath' : 'Not from beneath'].filter(Boolean).join(' · ');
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
    course = yaw;
    flyby.reset();
    head.reset();
    looker = null;
    showCameraLabel();
  };
  const showCameraLabel = () => {
    // The key only where there is likely one to press (see falcon.css).
    cameraLabel.replaceChildren(el('span', 'falcon-key', 'C · '), CAMERAS[cameraIndex].name.replace(/\b([Tt]he) falcon/, `$1 ${raptor(bird).name}`));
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
  const addCorners = (shown: () => void, back?: () => void, backTo = 'Levels') => {
    const cog = el('button', 'falcon-corner cog');
    cog.innerHTML = COG_PICTURE;
    cog.title = 'Settings (S)';
    cog.setAttribute('aria-label', 'Settings');
    cog.addEventListener('click', () => settingsCard(shown));
    card.prepend(cog);
    if (!back) return;
    const b = el('button', 'falcon-corner back', `‹ ${backTo}`);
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
    store(BIRDS_KEY, '1');
    unlocked = true;
    if (cardShown === mainMenu || cardShown === levels) cardShown();
  });

  // The pictures of the first menu: a nest to leave, a summit to reach with a
  // star over it, and the falcon against the sun.
  const menuPicture = (inside: string) => `<svg viewBox="0 0 48 48" aria-hidden="true">${inside}</svg>`;
  // The falcon leaving: its own solid (see raptor-mesh.ts) with the wings
  // raised 45 degrees, traced three-quarters on from above and mirrored.
  const LEAVING = 'M4 2L7 5L10 12L11 6L14 10L18 12L22 18L23 15L28 22L32 26L44 40L49 46L54 49L53 50L56 56L59 60L64 66L73 76L85 91L95 100L101 112L116 108L126 98L135 93L143 92L152 95L170 82L194 61L198 59L197 64L190 74L177 84L166 93L160 99L166 99L165 104L166 106L141 114L130 123L123 132L108 143L93 149L80 149L70 152L71 136L61 126L57 119L48 108L32 87L23 61L16 42L8 25L2 4L5 7z';
  const NEST_PICTURE = menuPicture('<ellipse cx="12" cy="32" rx="3.6" ry="5" transform="rotate(-12 12 32)"/><ellipse cx="20" cy="32" rx="3.6" ry="5" transform="rotate(12 20 32)"/>'
    + '<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path transform="translate(16 36) scale(.75)" stroke-width="2.6" d="M-18 0Q0 8 18-1M-15 5Q0 13 15 4M-17 3Q0 4 12 11M17 3Q4 5-9 11M-19-2l7 5M19-3l-7 6"/></g>'
    + `<svg x="19" y="3" width="29" height="23" viewBox="0 0 200 153"><path transform="matrix(-1 0 0 1 200 0)" d="${LEAVING}"/></svg>`);
  const PEAKS_PICTURE = menuPicture('<path opacity=".5" d="M2 43 14 24l7 11 3 8z"/><path d="M10 43 29 17l17 26zM29 23l-6 9 4-2 3 3 3-3 3 2z" fill-rule="evenodd"/>'
    + '<path d="m29 1 2.1 4.4 4.9.7-3.5 3.4.8 4.8-4.3-2.3-4.3 2.3.8-4.8L22 6.1l4.9-.7z"/>');
  const soaringPicture = () => {
    const { box, tip, path } = raptor('falcon').picture;
    // The sun going down under it, apart, so that the bird's shape stays clear.
    return menuPicture('<path opacity=".5" d="M11 41a13 11 0 0 1 26 0zM2 43h44v2H2z"/>'
      + `<svg x="0" y="0" width="48" height="34" viewBox="${box}"><path transform="${tip}" d="${path}"/></svg>`);
  };
  // The first menu: the tutorial, the levels and the free flight.
  const openCard = (shown: () => void, ...content: HTMLElement[]) => {
    free = learning = false;
    setUp();
    cardShown = shown;
    inSettings = null;
    card.classList.remove('wide', 'controls');
    card.replaceChildren(...content);
    card.hidden = false;
    hud.style.visibility = 'hidden';
    playing = false;
    hint.hidden = true;
    letGo();
  };
  const starTotal = (stars: number[]) => el('p', 'herd-total', `${stars.reduce((a, n) => a + (n || 0), 0)} of ${3 * LEVELS.length} ★`);
  const about = createAbout('Falcon 3D');
  const mainMenu = () => {
    const stars = loadStars();
    const learnt = localStorage.getItem(LEARNT_KEY) !== null || stars.some((n) => n > 0);
    const menu = el('div', 'falcon-menu');
    // The one to press next stands out: the tutorial until it is learnt.
    const [learnButton] = ([
      ['Tutorial', 'Learn to fly and hunt, a lesson at a time', tutorial, !learnt, NEST_PICTURE],
      ['Levels', 'Catch birds against the clock and earn stars', levels, learnt, PEAKS_PICTURE],
      ['Free flight', 'No clock and no goal: hunt, or just fly', () => { free = true; freeBrief(); }, false, soaringPicture()],
    ] as const).map(([label, title, act, first, picture]) => {
      const b = el('button', first ? 'falcon-free first' : 'falcon-free');
      b.innerHTML = picture;
      b.append(el('span', '', label));
      b.title = title;
      b.addEventListener('click', act);
      menu.append(b);
      return b;
    });
    openCard(mainMenu, el('h1', '', 'Falcon 3D'), starTotal(stars), ...(learnt ? [] : [el('p', '', 'New here? Start with the tutorial.')]), menu);
    addCorners(mainMenu);
    const info = el('button', 'falcon-corner info', 'i');
    info.title = 'About Falcon 3D, and the keys (I)';
    info.setAttribute('aria-label', 'About Falcon 3D');
    info.addEventListener('click', () => about.open());
    card.prepend(info);
    (learnt ? menu.children[1] as HTMLButtonElement : learnButton).focus();
  };
  const levels = () => {
    const stars = loadStars();
    const content: HTMLElement[] = [el('h1', '', 'Levels'), starTotal(stars)];
    let grid = el('div', '');
    let focus: HTMLButtonElement | null = null;
    LEVELS.forEach((_, i) => {
      const chapter = CHAPTERS.find((c) => c.first === i);
      const open = unlocked || isOpen(i, stars);
      if (chapter) {
        grid = el('div', 'herd-levels');
        const name = el('h2', '', chapter.name);
        if (!open) name.append(el('span', 'falcon-locked', ` · win level ${chapter.after! + 1} to open`));
        else {
          const prize = prizeOf(chapter);
          if (prize && lockedBy(prize.id, stars)) name.append(el('span', 'falcon-locked', ` · ${starsIn(chapter, stars)} of ${prize.stars} ★ to open the ${raptor(prize.id).name}`));
        }
        content.push(name, grid);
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
    openCard(levels, ...content);
    card.classList.add('wide');
    addCorners(levels, mainMenu, 'Menu');
    (focus as HTMLButtonElement | null)?.focus();
  };
  const play = () => {
    // The bird flies on behind the card: a hunt for a hare starts from its place, and one
    // over the marsh too, or it would open over the bare wood, the reeds behind it.
    if ((hunting || (marsh && !flush)) && played === 0) placeFalcon();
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
  // the view, and its button held attacks; away from the page, the bird flies
  // level. A finger steers by how far it has moved from where it came down,
  // and a second finger, or the Attack button, attacks. The right button's drag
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
  let mouseGrabs = false; // one of its buttons is down for a grab: one press, one grab
  // Whether what is set to `act` zooms instead, after a hare.
  const zoomsFor = (act: string) => marked() && (act === 'look' || (act === 'grab' && !falcon.diving));
  // What the mouse's buttons now held do. A second button pressed or let go
  // while another is down comes as a move, so moves ask too.
  const mouseButtons = (e: PointerEvent) => {
    const g = falconOptions.gestures;
    // (With the hare to zoom in on, the right button does that, unless a grab is due.)
    mouseZoom = mousePressed && steering() && !!(e.buttons & 2) && zoomsFor(g.right);
    const held = mousePressed && steering() ? [e.buttons & 1 ? g.press : 'none', e.buttons & 2 && !mouseZoom ? g.right : 'none'] : [];
    if (held.includes('dive')) diveBy.add('mouse');
    else diveBy.delete('mouse');
    if (held.includes('grab') && !mouseGrabs) snatch();
    mouseGrabs = held.includes('grab');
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
    lookBy(-e.deltaX * k.x, -e.deltaY * k.y);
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
      lookBy((e.clientX - looker.x) * k.x, (e.clientY - looker.y) * k.y);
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
      if (r > REACH_TOUCH / 2) stickLabel.hidden = true;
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
    mousePressed = mouseGrabs = false;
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
        stickBase.classList.remove('resting');
        stickBase.hidden = false;
        stick.x = stick.y = 0;
        stick.on = true;
      } else if (second === 'dive') {
        // A second finger, or any while tilt steers.
        diveBy.add('touch');
      } else if (second === 'grab') {
        snatch();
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
  hoverButton.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { hoverButton.setPointerCapture(e.pointerId); } catch { /* gone already */ }
    touchHover = true;
  });
  for (const end of ['pointerup', 'pointercancel'] as const) hoverButton.addEventListener(end, () => (touchHover = false));
  // Tapped, or slid onto by the thumb that holds Attack.
  grabButton.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    snatch();
  });
  let onGrab = false;
  diveButton.addEventListener('pointermove', (e) => {
    const r = grabButton.getBoundingClientRect();
    const on = !!r.width && e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom;
    if (on && !onGrab) snatch();
    onGrab = on;
  });
  pauseButton.addEventListener('click', () => {
    if (playing) pause();
  });
  // The touch buttons, once a finger has been seen (or from the start, on a
  // page with no mouse to hover).
  const showTouch = (on: boolean) => {
    touchBar.hidden = !on;
    document.body.classList.toggle('falcon-touching', on);
    // By touch, Zoom sits with the buttons, left of Attack. (Moved only when
    // it must be: a button moved under a finger loses its tap.)
    const home = on ? touchBar : document.body;
    if (zoomButton.parentElement !== home) home.insertBefore(zoomButton, on ? grabButton : null);
  };
  showTouch(matchMedia('(hover: none)').matches);
  addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') showTouch(false);
    else if (e.pointerType === 'touch') showTouch(true);
  }, { capture: true });
  // The thumb's stick: under the thumb while it steers, else at rest where a
  // finger can steer.
  const drawStick = () => {
    const can = steering() && !touchBar.hidden && falconOptions.gestures.finger === 'steer' && !(tilting() && tiltSeen);
    stickBase.hidden = !can;
    if (!can || thumb) return;
    stickBase.classList.add('resting');
    stickBase.style.left = stickBase.style.top = stickKnob.style.transform = '';
  };
  const drawAim = () => {
    drawStick();
    const shown = steering() && stick.on && !keysLead && !thumb && !looker?.mouse && mouseAt !== null;
    aim.style.display = shown ? '' : 'none';
    const flying = playing && !cinema;
    pauseButton.hidden = !flying || touchBar.hidden;
    settingsButton.hidden = !flying;
    cameraLabel.hidden = !flying;
    skipLabel.hidden = !cinema || !playing;
    // Dive, only while flying: not under a card.
    touchBar.style.visibility = flying ? '' : 'hidden';
    grabButton.hidden = !falconOptions.grab;
    hoverButton.hidden = !plunge;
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

  // Over the feeding flock, how far off it is; held at the view's edge, its
  // arrow the way to turn, while the flock is out of the view. Gone once the
  // birds are up, and faint and then gone close by, where they show themselves.
  // After a hare: near enough, on screen and not hidden, the hare is picked
  // out. A dot blinks on it, and only then has it a mark. Looked for too long,
  // it is pointed to wherever it is, and running, it keeps its mark.
  const pickOutHare = () => {
    hareDot.hidden = true;
    if (!hunting || !landed || !playing || cinema) return;
    const blinking = 2 * HARE_BLINK * HARE_BLINKS;
    if (burstAt < Infinity) foundAt = Math.min(foundAt, flown - blinking);
    if (flown - foundAt >= blinking) return;
    const [hx, hy, hz] = landed.birds;
    const [x, y, z] = falcon.pos;
    const view = pageView();
    const p = onPage([hx, hy, hz], view);
    const under = Math.max(view.r.top, hud.getBoundingClientRect().bottom);
    const seen = p && p[0] >= view.r.left && p[0] <= view.r.right && p[1] >= under && p[1] <= view.r.bottom;
    if (foundAt === Infinity) {
      const near = seen && Math.hypot(hx - x, hz - z) <= (fowl() ? FOWL_NEAR : HARE_NEAR) && inSight(hx, hy, hz, x, y, z);
      if (!near && flown - soughtFrom < (fowl() ? FOWL_HELPS : HARE_HELPS)) return;
      foundAt = flown;
    }
    if (!seen) return;
    hareDot.hidden = Math.floor((flown - foundAt) / HARE_BLINK) % 2 === 1;
    hareDot.style.left = `${p[0]}px`;
    hareDot.style.top = `${p[1]}px`;
  };
  const stood: [number, number][] = []; // where this frame's marks stand, so none covers another
  const drawFlockMarks = () => flockMarks.forEach(({ box, arrow, text }, k) => {
    if (k === 0) stood.length = 0;
    // (After a hare, only once it has been picked out and has blinked.)
    const shows = flush && landed && playing && !cinema && (hunting || burstAt === Infinity) && grabbed === -Infinity;
    const field = !shows || (hunting && !(flown - foundAt >= 2 * HARE_BLINK * HARE_BLINKS)) ? undefined : fields[k];
    const fish = plunge && playing && !cinema ? plunge.marks[k] : undefined; // (the plunge's fish)
    box.hidden = !field && !fish;
    if (box.hidden) return;
    // (A ptarmigan's goes up with it.)
    const at: Vec3 = fish ? fish.at : [field!.at[0], fowl() ? landed!.birds[1] : standAt(...field!.at), field!.at[1]];
    const view = pageView();
    const { left, top, right, bottom } = view.r;
    const under = Math.max(top, hud.getBoundingClientRect().bottom) + MARK_IN[0];
    const [minX, maxX, maxY] = [left + MARK_IN[0], right - MARK_IN[0], bottom - MARK_IN[1] - (fish ? 90 : 0)]; // (a fish's clear of Zoom)
    let p = onPage(at, view);
    const off = !p || p[0] < minX || p[0] > maxX || p[1] < under || p[1] > maxY;
    let turn = Math.PI / 2; // the arrow's, clockwise from the right: down, at the flock
    if (off) {
      const to = add(at, pose.eye, -1);
      const { ahead, up } = pose;
      const side: Vec3 = [ahead[1] * up[2] - ahead[2] * up[1], ahead[2] * up[0] - ahead[0] * up[2], ahead[0] * up[1] - ahead[1] * up[0]];
      const dot = (v: Vec3) => to[0] * v[0] + to[1] * v[1] + to[2] * v[2];
      let [dx, dy] = [dot(side), -dot(up)];
      if (dot(ahead) < 0 && Math.hypot(dx, dy) < 1e-3) dy = 1; // right behind
      turn = Math.atan2(dy, dx);
      const [cx, cy] = [(minX + maxX) / 2, (under + maxY) / 2];
      const out = Math.min((maxX - cx) / Math.abs(Math.cos(turn) || 1e-6), (maxY - cy) / Math.abs(Math.sin(turn) || 1e-6));
      p = [cx + Math.cos(turn) * out, cy + Math.sin(turn) * out];
    }
    const far = Math.hypot(...add(at, falcon.pos as Vec3, -1));
    // (The hare's stays all the way in: so small a thing is soon lost.)
    // (A fish's goes as it comes over it, to leave the water clear to look into.)
    box.style.opacity = String(off || hunting ? 1 : fish ? smooth((far / plungeWorld.metre - 30) / 20) : smooth((far - MARK_FADES[0]) / (MARK_FADES[1] - MARK_FADES[0])));
    // (On the flock, it stands above the birds, not over them.)
    const [mx, my] = [p![0], p![1] - (off ? 0 : 30)];
    // (One that would cover another, as two fish nearly in line, goes above or below it.)
    const [wide, high] = MARK_ROOM;
    const y = [0, -1, 1, -2, 2].map((n) => my + n * high)
      .find((y) => (y === my || y >= under) && !stood.some(([x, other]) => Math.abs(x - mx) < wide && Math.abs(other - y) < high)) ?? my;
    if (Number(box.style.opacity) > 0.05) stood.push([mx, y]);
    box.style.left = `${mx}px`;
    box.style.top = `${y}px`;
    arrow.style.transform = `rotate(${turn}rad)`;
    text.textContent = fish ? `${fish.name} · ${Math.round(far / plungeWorld.metre)} m` : `${Math.round(far * metres())} m`;
  });

  // Where the bird of prey is flying: the point on its line as far off as the
  // ringed bird, or as it can see if there is none. A bird is caught only close
  // to that line, so the strike circle is as wide as that, seen from here.
  let markFar = 0; // the distance the mark was last drawn for
  let markOff = 0; // and what is still left to ease of a jump to another bird's
  const drawFlight = (dt: number) => {
    const kind = falconOptions.aim;
    const shown = kind !== 'ring' && steering();
    flightMark.style.display = shown ? '' : 'none';
    if (!shown) return;
    const bird = sighted();
    const range = current().aim.range;
    const far = bird?.distance ?? range;
    if (markFar && Math.abs(far - markFar) > MARK_JUMP) markOff += markFar - far;
    markFar = far;
    markOff *= Math.exp(-10 * dt);
    const off = Math.max(far + markOff, 0.02);

    const dir = heading();
    const at = add(falcon.pos as Vec3, dir, off);
    const view = pageView();
    const p = onPage(at, view);
    const to = add(at, pose.eye, -1);
    const depth = to[0] * pose.ahead[0] + to[1] * pose.ahead[1] + to[2] * pose.ahead[2];
    if (!p || depth < 0.02) {
      flightMark.style.display = 'none';
      return;
    }
    // A hard turn may take it off a narrow screen: it waits at the edge, unless the player looks about.
    const { left, top, right, bottom, height } = view.r;
    const straight = head.lean > 0.95;
    const x = straight ? Math.max(left + MARK_EDGE, Math.min(right - MARK_EDGE, p[0])) : p[0];
    const y = straight ? Math.max(top + MARK_EDGE, Math.min(bottom - MARK_EDGE, p[1])) : p[1];

    // Whether the bird is on its line, by the rule it is caught by, and near enough.
    const rel = bird ? add(bird.at, falcon.pos as Vec3, -1) : null;
    const along = rel ? rel[0] * dir[0] + rel[1] * dir[1] + rel[2] * dir[2] : 0;
    const online = !!rel && along > 0 && Math.hypot(...add(rel, dir, -along)) < CATCH_SIDE;
    const reach = falcon.reach ?? REACH;
    flightMark.classList.toggle('idle', !bird);
    flightMark.classList.toggle('online', online);
    flightMark.classList.toggle('reached', online && bird!.distance < reach);

    flightCircle.style.display = kind === 'square' ? 'none' : '';
    flightSquare.style.display = kind === 'square' ? '' : 'none';
    flightMark.classList.toggle('dot', kind === 'dot');
    if (kind === 'square') {
      const k = Math.max(0, Math.min(1, (off - reach) / Math.max(range - reach, 0.01)));
      const half = mix(SQUARE_NEAR, Math.max(SQUARE_FAR * height, 2 * SQUARE_NEAR), k);
      flightSquare.setAttribute('x', String(x - half));
      flightSquare.setAttribute('y', String(y - half));
      flightSquare.setAttribute('width', String(2 * half));
      flightSquare.setAttribute('height', String(2 * half));
    } else {
      const wide = (CATCH_SIDE / depth / Math.tan(pose.fov / 2)) * (height / 2);
      flightCircle.setAttribute('cx', String(x));
      flightCircle.setAttribute('cy', String(y));
      flightCircle.setAttribute('r', String(kind === 'dot' ? (online ? 5 : 4) : Math.min(wide, CIRCLE_MOST * height)));
    }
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
    const swishBox = el('input', '');
    swishBox.type = 'checkbox';
    swishBox.checked = swishes;
    swishBox.addEventListener('change', () => {
      swishes = swishBox.checked;
      store(SWISH_KEY, swishes ? '1' : '0');
    });
    soundPage.append(
      option('Sound on', soundBox, 'The birds\' calls, the wind and the rush of a dive (M)', 'check'),
      slider('Bird calls', settings.birdVolume, (v) => { settings.birdVolume = v; saveVolumes(); }, 'How loud the birds are'),
      slider('Wind', settings.windVolume, (v) => { settings.windVolume = v; saveVolumes(); }, 'How loud the wind and a dive\'s rush are'),
      option('Swishing wind in rising air', swishBox, 'Wind swishes past as rising air lifts you, quicker and louder the faster you climb; as loud as Wind above', 'check'),
    );

    // The scene: the camera, the sky and the clouds.
    const scenePage = el('fieldset', '');
    const skies = ["The level's own", ...PRESETS.map((p) => p.name), 'Clock'];
    const skyAtNow = () => {
      const sky = skyChoice();
      return sky === null ? 0 : sky === 'clock' ? skies.length - 1 : 1 + PRESETS.findIndex((p) => p.hour === sky);
    };
    const cloudOrder = CLOUD_ORDER;
    scenePage.append(
      menu('Camera', CAMERAS.map((c) => c.name.replace(/\b([Tt]he) falcon/, `$1 ${raptor(bird).name}`)), cameraIndex, (i) => setCamera(i), 'Which camera to fly with (C or Tab)'),
      menu('Time of day', skies, skyAtNow(), (i) => {
        chooseSky(i === 0 ? null : i === skies.length - 1 ? 'clock' : PRESETS[i - 1].hour);
      }, 'The sky of the level, or another (T)'),
      menu('Weather', cloudOrder.map((c) => cloudsName(c, winterIn(settings.season) > 0.5)), cloudOrder.indexOf(cloudsNow()), (i) => setClouds(cloudOrder[i]), 'The clouds, and rain or snow (W)'),
      menu('Wind', WINDS, levelWind ?? settings.wind, (i) => setWind(i), 'How hard the wind blows: as the weather has it, or as strong as you choose'),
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

    const wispBox = el('input', '');
    wispBox.type = 'checkbox';
    wispBox.checked = wisps;
    wispBox.addEventListener('change', () => {
      wisps = wispBox.checked;
      store(WISPS_KEY, wisps ? '1' : '0');
    });
    scenePage.append(option('Wisps in rising air', wispBox, 'Pale streaks wind up where the air rises; the specks and any circling birds of prey show it too', 'check'));
    const soarerBox = el('input', '');
    soarerBox.type = 'checkbox';
    soarerBox.checked = soarers;
    soarerBox.addEventListener('change', () => {
      soarers = soarerBox.checked;
      store(SOARERS_KEY, soarers ? '1' : '0');
    });
    scenePage.append(option('Birds in rising air', soarerBox, 'Now and then a hawk, or an eagle in the mountains, circles where the air rises; they never hunt', 'check'));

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
      ['Reset game…', () => confirmReset(() => settingsCard(back, backLabel))],
    ], body);
    card.classList.add('controls');
    inSettings = back;
  };
  // Back to a new game, once asked for twice: what has been won is forgotten,
  // and the settings are kept. The page loads afresh, with nothing left over.
  const confirmReset = (back: () => void) => {
    show('Reset the game?', ['Your stars, best scores and opened birds will be lost, and the tutorial starts as new. Your settings are kept.', 'This cannot be undone.'], [
      ['Cancel', back],
      ['Reset', () => {
        try {
          for (const key of [BEST_KEY, STARS_KEY, SCORES_KEY, LEARNT_KEY, BIRD_KEY, BIRDS_KEY, WON_BIRDS_KEY]) localStorage.removeItem(key);
        } catch {
          // private browsing
        }
        location.reload();
      }],
    ]);
    inSettings = back; // Escape goes back too
  };
  const openSettings = () => {
    if (inSettings) return;
    if (playing) {
      settingsCard(play, 'Go on');
      sound.quiet(); // as when paused: the birds and the wind fall silent
    } else if (cardShown) settingsCard(cardShown);
  };
  settingsButton.addEventListener('click', () => {
    settingsButton.blur();
    openSettings();
  });
  // The choice of bird, each with its picture, in a strip that scrolls
  // sideways: a finger swipes it, and an arrow at either end shows that there
  // are birds that way and moves to them. Choosing one briefs again. A chapter
  // made for a bird shows only that one.
  let birdsAt = 0; // how far the strip was scrolled, kept from one briefing to the next
  const birdChoice = () => {
    const strip = el('div', 'falcon-birds');
    const made = free ? undefined : birdOf(level);
    const mine = free ? freeBird() : bird;
    const land = free ? freePick().land : undefined;
    const inland = land ? land !== 'Sea' && land !== 'Coast' : overLand;
    const inChapter = chapterOf(level).bird;
    const notes = [raptor(mine).way + (!made && !inland && !raptor(mine).lands.Sea ? ' Over the sea, a falcon is more at home.' : '')];
    if (made && lockedBy(made)) {
      notes.push(inChapter ? `You fly the ${raptor(made).name} in this chapter. Win ${inChapter.stars} ★ here to fly it anywhere: you have ${starsIn(chapterOf(level), loadStars())}.`
        : LEVELS[level].flush || LEVELS[level].lent ? `You are lent the ${raptor(made).name} here.`
        : `You fly the ${raptor(made).name} here. Win this level to fly it anywhere.`);
    }
    // What opens a locked bird, told when it is tapped.
    const opens = el('p', 'falcon-ways', 'Tap a locked bird to see what opens it.');
    // Free flight offers those opened, the fisher with its lake; to the levels, the fisher goes only where it is lent.
    // The open birds first, so that most of those out of sight are locked ones.
    const fishable = free && freePick().fishing;
    const birds = RAPTORS.filter(({ id, fisher }) => (made ? id === made : free ? (fisher ? fishable : !lockedBy(id)) : !fisher)).map((r) => ({ ...r, lock: made || free ? undefined : lockedBy(r.id) }));
    birds.sort((a, b) => Number(!!a.lock) - Number(!!b.lock));
    for (const { id: kind, name, picture, lock } of birds) {
      // With a quarry on its own chosen, any bird but its hunter changes the quarry.
      const other = free && !lock && !!freePick().hunt && kind !== mine;
      const b = el('button', kind === mine ? 'chosen' : other ? 'dim' : '');
      b.setAttribute('aria-pressed', String(kind === mine));
      if (other) b.title = 'Changes what you hunt';
      const { box: viewBox, tip, path } = picture;
      const title = name[0].toUpperCase() + name.slice(1);
      b.innerHTML = `<svg viewBox="${viewBox}" aria-hidden="true"><path transform="${tip}" d="${path}"/></svg>`;
      b.append(el('span', '', (lock ? '🔒 ' : '') + title));
      if (lock) {
        b.setAttribute('aria-disabled', 'true'); // not disabled, so that a tap can tell why
        b.title = `Opens with ${lock}`;
      }
      b.addEventListener('click', () => {
        if (lock) {
          opens.textContent = `${title}: opens with ${lock}.`;
          return;
        }
        if (kind === mine) return;
        if (free) {
          // The fisher means fish; another bird, after a hunt of one's own, a flock again.
          if (raptor(kind).fisher) goFishing();
          else {
            if (freePick().prey === 'Fish') Object.assign(freeChoice, freeChoice.before ?? { prey: '' });
            const { hunt } = freePick();
            if (hunt && hunt.hunter !== kind) freeChoice.prey = '';
            freeChoice.bird = kind;
          }
          store(FREE_KEY, JSON.stringify(freeChoice));
        } else {
          chosen = kind;
          store(BIRD_KEY, chosen);
        }
        brief();
      });
      strip.append(b);
    }
    const arrow = (way: -1 | 1, label: string) => {
      const b = el('button', 'falcon-more-birds', way < 0 ? '‹' : '›');
      b.setAttribute('aria-label', label);
      b.addEventListener('click', () => strip.scrollBy({ left: way * strip.clientWidth * 0.8, behavior: 'smooth' }));
      return b;
    };
    const back = arrow(-1, 'Birds before these');
    const on = arrow(1, 'More birds');
    // The arrows show only where there is somewhere to go.
    const mark = () => {
      const most = strip.scrollWidth - strip.clientWidth;
      back.style.visibility = strip.scrollLeft > 1 ? '' : 'hidden';
      on.style.visibility = strip.scrollLeft < most - 1 ? '' : 'hidden';
      back.hidden = on.hidden = most <= 1;
    };
    strip.addEventListener('scroll', () => {
      birdsAt = strip.scrollLeft;
      mark();
    });
    // Once laid out: where it was left, or further, so that the chosen bird is in sight.
    let placed = false;
    new ResizeObserver(() => {
      if (!strip.clientWidth) return;
      if (!placed) {
        placed = true;
        strip.scrollLeft = birdsAt;
        const at = strip.querySelector<HTMLElement>('.chosen');
        if (at) {
          const left = at.offsetLeft - strip.offsetLeft;
          strip.scrollLeft = Math.max(left + at.offsetWidth - strip.clientWidth, Math.min(strip.scrollLeft, left));
        }
      }
      mark();
    }).observe(strip);
    const shelf = el('div', 'falcon-shelf');
    shelf.append(back, strip, on);
    const box = el('div', '');
    box.append(shelf, ...notes.map((note) => el('p', 'falcon-ways', note)));
    if (birds.some(({ lock }) => lock)) box.append(opens);
    return box;
  };
  // A row of choices, one of them chosen, for the free flight's briefing. Those
  // that don't go with the rest are dim: still to be tapped, changing the rest.
  const choiceRow = (label: string, names: string[], chosen: number, pick: (i: number) => void, dim?: (i: number) => boolean) => {
    const row = el('div', 'falcon-choice');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', label);
    const options = el('div', names.length <= 3 ? 'falcon-options few' : 'falcon-options');
    row.append(el('span', '', label), options);
    names.forEach((name, i) => {
      const b = el('button', i === chosen ? 'chosen' : dim?.(i) ? 'dim' : '', name);
      if (b.className === 'dim') b.title = 'Changes your other choices';
      b.setAttribute('aria-pressed', String(i === chosen));
      b.addEventListener('click', () => {
        if (i === chosen) return;
        pick(i);
        store(FREE_KEY, JSON.stringify(freeChoice));
        freeBrief();
        (card.querySelector(`[aria-label="${label}"] button:nth-of-type(${i + 1})`) as HTMLButtonElement | null)?.focus();
      });
      options.append(b);
    });
    return row;
  };
  const freeBrief = () => {
    // A choice builds the card anew: it stays scrolled where it was, and opens at its top.
    const top = cardShown === freeBrief ? card.scrollTop : 0;
    unstarted = true;
    const { lands, land, offered, prey, hunt, inWinter } = freePick();
    const fishing = prey === 'Fish';
    const above = el('div', '');
    // Its own evening shows as the sunset, which it all but is.
    const times = [...PRESETS.map((p) => p.hour), 'clock' as const];
    const time = times.indexOf(freeChoice.sky ?? (hunt ? FISH_HOUR : PRESETS.find((p) => p.name === 'Sunset')!.hour));
    // (The canyon has only the one swift, so its short name will do.)
    const many = (name: string) => (name === 'Fish' || name === 'Ptarmigan' ? name : name === 'White-throated swift' ? 'Swifts' : `${name}s`);
    above.append(
      birdChoice(),
      // A quarry on its own has no flock or rivals: choosing either goes back to a flock.
      choiceRow('Flock', FREE_SIZES.map((f) => f.name), hunt ? -1 : freeChoice.size, (i) => {
        freeChoice.size = i;
        if (hunt) freeChoice.prey = '';
      }, () => !!hunt),
      choiceRow('Rivals', FREE_RIVALS, hunt ? -1 : freeChoice.hawks, (i) => {
        freeChoice.hawks = i;
        if (hunt) freeChoice.prey = '';
      }, () => !!hunt),
      choiceRow('Over', lands, lands.indexOf(land), (i) => {
        freeChoice.landscape = FREE_LANDSCAPES.indexOf(lands[i]);
        if (fishing) freeChoice.prey = '';
      }, (i) => fishing && lands[i] !== 'Mountains'),
      choiceRow('Season', SEASONS_DRAWN.map((i) => SEASONS[i].replace('’s date', '')), SEASONS_DRAWN.indexOf(freeChoice.season), (i) => { freeChoice.season = SEASONS_DRAWN[i]; }),
      choiceRow('Time', [...PRESETS.map((p) => p.name), 'Clock'], time, (i) => { freeChoice.sky = times[i]; }),
      // Winter's own prey is there all year, dim: choosing it brings the winter.
      choiceRow('Prey', offered.map(many), offered.indexOf(prey), (i) => {
        if (offered[i] === 'Fish') return goFishing();
        if (inWinter.includes(offered[i])) freeChoice.season = WINTER;
        freeChoice.prey = offered[i];
      }, (i) => inWinter.includes(offered[i]) || (fishing && offered[i] !== 'Fish')),
    );
    // One line at the top, whatever is chosen, short enough for the narrowest screen.
    show('Free flight', ['No clock and no goal: just fly.'], [
      ['Start', () => {
        setUp();
        hud.style.visibility = '';
        play();
      }],
    ], above);
    hud.style.visibility = 'hidden'; // it tells of the flight before this one
    const foot = card.querySelector('.herd-buttons')!;
    foot.classList.add('pinned');
    // Says there is more below, until the end is reached: on its side a phone
    // shows so little that the card can look complete.
    const cue = () => foot.classList.toggle('more', card.scrollHeight - card.clientHeight - card.scrollTop > 4);
    card.onscroll = cue;
    new ResizeObserver(cue).observe(card);
    addCorners(freeBrief, mainMenu, 'Menu');
    card.scrollTop = top;
    cardShown = freeBrief;
  };
  // What a level asks for, on its briefing.
  const goalText = (L: Level) => {
    const within = `within ${clock(L.seconds)}`;
    if (L.fish) return `Take fish from the lake: ${L.goal} points ${within}. A roach is 1; the pike, lying still, is 3, but heavy.`;
    if (L.hare && L.prey === 'Ptarmigan') return `Catch the ptarmigan ${within}. It sits tight till you are all but on it, then flies: stay with it till it tires.`;
    if (L.raft) return `Take ${L.raft.birds === 1 ? `the ${PREY[L.prey].one}` : `one of the ${PREY[L.prey].many}`} ${within}. ${L.prey === 'Eider' ? 'An eider' : 'A coot'} dives as you close: each dive tires it, till it can no longer get under.`;
    if (L.hare) return `Catch the hare ${within}. It sees you from ${Math.round(SEES * L.flush!.sees! * HARE_SIGHT * HARE_METRES)} m: be within ${Math.round(L.flush!.unawares! * HARE_METRES)} m when it does, or it gets away.`;
    if (L.flush) return `Catch ${birdsText(L.goal, L.prey)} ${within}, each from a flock on the ground. Be within ${(L.flush.unawares ?? UNAWARES) * METRES} m when they see you, or they get away.`;
    if (L.rule === 'high') return `Catch ${birdsText(L.goal, L.prey)} ${within}, each from a high dive: climb well above the flock first.`;
    if (L.rule === 'chase') return `Run down ${birdsText(L.goal, L.prey)} ${within}: each at the end of a sprint, not from a dive.`;
    if (L.rule === 'below') return `Catch ${birdsText(L.goal, L.prey)} ${within}, each from beneath: sprint up at it from lower down.`;
    if (L.rule === 'combo') return `Build a combo of ${L.goal} ${within}: catch again before the yellow bar runs out.`;
    if (L.rule === 'points') return `Score ${pointsText(L.goal)} points ${within}. Combos and high dives earn more.`;
    return `Catch ${birdsText(L.goal, L.prey)} ${within}${L.misses !== undefined ? `, with at most ${L.misses} missed attacks` : ''}.`;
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
      ...(L.hare && chapterOf(level).first === level ? (L.prey === 'Ptarmigan' ? fowlWays() : hareWays()) : []),
      ...(L.fish && chapterOf(level).first === level ? fishWays() : []),
      ...(L.tip ? [L.tip] : []),
      ...(L.rivals ? [`${L.rivals === 1 ? `A ${raptor(rivalIn(L)).name} hunts` : `Two ${raptor(rivalIn(L)).many} hunt`} the same flock.`] : []),
      `★★★ within ${clock(L.stars[0])}, ★★ within ${clock(L.stars[1])}.` + (best ? ` Your best: ${starText(best)}${bestScore && !L.fish ? `, ${pointsText(bestScore)} points` : ''}` : ''),
    ], [
      ['Start', play],
    ], birdChoice());
    addCorners(brief, levels);
    cardShown = brief;
  };
  // How a hare is hunted, told on the first of its levels.
  const hareWays = () => [
    `You start high, where it can’t see you. Fly about till a dot blinks on it and a mark stands over it; not found in ${HARE_HELPS} seconds, the mark points the way.`,
    'Drop well off, behind a rise or a wood, and come in low: steer down, or hold the mouse button to fold. Steer neither up nor down and the eagle keeps about 10 m over the land.',
    'Once it wears its mark, hold X, the right mouse button or R1 (or tap Zoom) to look at it close. To take it, dive on it and grab.',
  ];
  const fowlWays = () => [
    `A white bird sits still on white snow. Fly low over the fell till a dot blinks on it and a mark stands over it; not found in ${FOWL_HELPS} seconds, the mark points the way.`,
    'It will miss your first strike as often as not. Hold the attack level behind it to run it down, glide to get your strength back, and strike again: it tires before you do.',
  ];
  const fishWays = () => [
    `${padding() ? `Hold ✕ to hover${falconOptions.gestures.right === 'dive' ? '' : ', and R1 or R2 to look closely'}.` : touching() ? 'Hold Hover to hover, and tap Zoom to look closely.' : 'Hold Shift to hover, and X to look closely.'} Dark shapes are fish: the sharper, the shallower. Keep your shadow off them.`,
    'Over them, hold Space or the mouse button to plunge, and steer the ring onto where the fish will be. A higher plunge reaches deeper.',
    ...(falconOptions.grab ? ['Press X just before the water to grab.'] : ['Your feet close by themselves.']),
  ];
  const seenText = () => (burstAt === Infinity ? 'It never saw you.' : `It saw you from ${(seenFrom * metres()).toFixed(0)} m.`);
  // How a ptarmigan's hunt ended.
  const fowlText = (got: boolean) => (got ? `It flew ${clock(flown - burstAt)} before you had it.` : burstAt === Infinity ? 'It is still sitting out there.' : 'It flew off over the fell.');
  // The tutorial: a flight with no clock and a lesson at a time, each done by
  // doing it.
  const touching = () => document.body.classList.contains('falcon-touching');
  let turnedLeft = 0; // radians, this lesson
  let turnedRight = 0;
  let rested = 0; // seconds gliding, this lesson
  let ringed = 0; // seconds with a bird in the ring, this lesson
  let caughtBefore = 0; // the birds caught before this lesson
  let shown = 0; // seconds this lesson has been up
  const READ = 4; // seconds to read a lesson, for one who has done it already
  let lowest = Infinity; // the lowest ground it has flown over, this lesson
  let soared = 0; // seconds in a thermal, this lesson
  // Whether a controller was the last thing played with, and how to attack.
  const padding = () => document.body.classList.contains('falcon-pad');
  const attackButton = () => {
    const { press, right } = falconOptions.gestures;
    if (padding() && (press === 'dive' || right === 'dive')) return press === 'dive' ? 'L1 or L2' : 'R1 or R2';
    return touching() ? 'Attack' : press === 'dive' ? 'the mouse button or Space' : 'Space';
  };
  const LESSONS: { text: () => string; done: () => boolean; praise: string; stamina?: boolean; height?: boolean; heat?: number; begin?: () => void }[] = [
    {
      text: () => (padding() ? 'Steer: push the left stick left, then right.' : touching() ? 'Steer: slide your thumb left, then right.' : 'Steer: move the mouse left, then right. Or press ← and →.'),
      done: () => turnedLeft > 0.4 && turnedRight > 0.4,
      praise: 'Well steered',
    },
    // Down first: from there the climb is long enough to run out of stamina, and
    // the rising air after it brings the bird up to the top again.
    {
      text: () => 'The line at the right is your height: you are the white bird, and the green at its foot is the ground. Fly down until the foot turns yellow.',
      done: () => falcon.pos[1] < floorAt(falcon.pos[0], falcon.pos[2]) + NEAR_GROUND,
      praise: 'Yellow: near the ground',
      height: true,
    },
    {
      text: () => 'Stay low and fly on over higher ground, and watch the green rise with it.',
      done: () => shown > READ && floorAt(falcon.pos[0], falcon.pos[2]) > lowest + 0.12,
      praise: 'The ground has risen',
      height: true,
    },
    {
      text: () => `Climb until the green bar at the top, your stamina, runs out: ${padding() ? 'push the left stick' : touching() ? 'slide your thumb' : 'move the mouse'} ${falconOptions.invertClimb ? 'down' : 'up'}${padding() || touching() ? '' : ', or press ↑'}.`,
      done: () => tired,
      praise: 'Worn out: no more climbing until you rest',
      stamina: true,
      heat: 2, // so that it runs out well below the ceiling, whichever bird it is
    },
    {
      text: () => 'Glide: fly level, or gently down, and the stamina comes back.',
      done: () => rested > 2 && wings > 0.5,
      praise: 'Rested',
      stamina: true,
    },
    {
      text: () => `Rising air: fly in under the ${soarers ? 'circling hawks' : 'rising specks'} ahead, and circle there too. The bird on the height line turns green as you rise.`,
      done: () => soared > 4,
      praise: 'Lifted for free',
      stamina: true,
      begin: () => {
        // Ahead of it, but not out where the flight ends.
        const [x, , z] = add(falcon.pos as Vec3, heading(), 1.4);
        const inside = Math.min(1, 1.8 / Math.hypot(x, z));
        thermals.raise(x * inside, z * inside);
      },
    },
    {
      text: () => 'Climb until the top of the line turns yellow: near the highest you can go. The pale band is where most of the flock flies.',
      done: () => shown > READ && falcon.pos[1] > CEILING - NEAR_CEILING,
      praise: 'Yellow: near the top',
      height: true,
    },
    {
      text: () => 'Aim: from above the flock (the pale band on the line at the right), point at a bird on its own until a gold ring marks it.' + AIM_TIPS[falconOptions.aim],
      done: () => ringed > 0.5,
      praise: 'On target',
    },
    {
      text: () => `Catch it: ${flight().sprint ? `hold ${attackButton()} to sprint after a bird level with you, or steer down as you hold it to dive on one below,` : `hold ${attackButton()} to dive on a bird below,`} and keep steering after it as it dodges.${falconOptions.grab ? ` ${padding() && falconOptions.gestures.right === 'grab' ? 'Press R1 or R2' : touching() ? 'Tap Grab' : falconOptions.gestures.right === 'grab' ? 'Press the right mouse button or X' : 'Press X'} just as it comes within reach.` : ''}`,
      done: () => caught > caughtBefore,
      praise: 'Caught!',
    },
  ];
  const showLesson = () => {
    turnedLeft = turnedRight = rested = ringed = praised = shown = soared = 0;
    lowest = Infinity;
    caughtBefore = caught;
    const L = LESSONS[lesson];
    lessonBox.textContent = L.text();
    lessonBox.classList.remove('done');
    lessonBox.hidden = false;
    hud.classList.toggle('stamina', !!L.stamina);
    heightBar.classList.toggle('lesson', !!L.height);
    L.begin?.();
  };
  const tutorial = () => {
    free = learning = true;
    lesson = 0;
    setUp();
    // The pointer doesn't steer in the view of the whole flock, and the lessons are flown from behind or through its eyes.
    if (mode() !== 'eye') setCamera(CAMERAS.findIndex((c) => c.mode === 'behind'));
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
    shown += dt;
    const [x, y, z] = falcon.pos;
    lowest = Math.min(lowest, floorAt(x, z));
    if (thermals.liftAt(x, y, z) > 0.03) soared += dt;
    if (turning < 0) turnedLeft -= turning * dt;
    else turnedRight += turning * dt;
    if (Math.sin(pitch) < CLIMBING) rested += dt;
    if (sighted()) ringed += dt;
    if (!LESSONS[lesson].done()) return;
    praised = PRAISE;
    lessonBox.textContent = `✓ ${LESSONS[lesson].praise}`;
    lessonBox.classList.add('done');
  };
  const taught = () => {
    store(LEARNT_KEY, '1');
    lessonBox.hidden = true;
    show('Ready to hunt', [
      'Birds in the thick of the flock are safe: go for those on their own.',
      ...(flight().sprint ? [`Hold ${attackButton()} to flap over to the flock, even with no ring yet. Steer down as you hold it to dive instead.`] : []),
      ...(flight().swoop ? [`To catch a bird above you, swoop: dive first, then keep holding ${attackButton()} and climb while you are still fast.`] : []),
      padding() ? '△ changes the camera, ○ pauses. Look around with the right stick.' : touching() ? 'The button at the bottom right changes the camera.' : 'C or Tab changes the camera, T the time of day, W the clouds. Drag with the right button to look around.',
    ], [
      [`Level ${level + 1}`, () => {
        free = learning = false;
        brief();
      }],
      ['Again', tutorial],
      ['Menu', mainMenu],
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
    const made = birdOf(level);
    const prize = prizeOf(chapterOf(level))?.id ?? made;
    const wasLocked = prize && lockedBy(prize, all);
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
    const birdOpens = wasLocked && !lockedBy(prize, all);
    show(last ? 'The sky is yours' : 'Well flown!', [
      starText(stars) + (better && before > 0 ? ' · new best' : ''),
      `Level ${level + 1}: ${plunge ? `${caught} points of fish` : `${fowl() ? 'the ptarmigan' : afloat() ? `the ${PREY[current().prey].one}` : hunting ? 'the hare' : birdsText(caught, current().prey)} caught`} in ${clock(time)}.`,
      ...(hunting && !fowl() && !plunge && !afloat() ? [seenText()] : []),
      ...(plunge ? [] : [scoreLine() + (bestScore === 0 ? '' : score > bestScore ? ' New best!' : ` Your best: ${pointsText(bestScore)}.`)]),
      ...(opens ? [`New levels: ${opens.name}, ${opens.where}.`] : []),
      ...(stars < 3 ? [`${starText(stars + 1)} within ${clock(LEVELS[level].stars[3 - stars - 1])}.`] : []),
      ...(last ? [`All levels: ${all.reduce((a, n) => a + (n || 0), 0)} of ${3 * LEVELS.length} stars.`] : []),
    ], last
      ? [['Levels', levels], ['Play again', brief]]
      : [['Next level', () => { level++; brief(); }], ['Play again', brief], ['Levels', levels]]);
    if (birdOpens) card.querySelector('h1')!.after(birdUnlocked(prize));
  };
  // The achievement of opening a bird, at the head of the winning card.
  const birdUnlocked = (id: RaptorId) => {
    const { name, picture: { box: viewBox, tip, path } } = raptor(id);
    const box = el('div', 'falcon-unlocked');
    box.innerHTML = `<svg viewBox="${viewBox}" aria-hidden="true"><path transform="${tip}" d="${path}"/></svg>`;
    const words = el('div', '');
    words.append(
      el('small', '', 'New bird unlocked'),
      el('strong', '', `The ${name}`),
      el('span', '', 'Fly it in any level.'),
    );
    box.append(words);
    return box;
  };
  const lost = () => {
    const L = LEVELS[level];
    if (L.raft) {
      show(left > 0 ? 'It got away' : "Time's up", [`No ${PREY[L.prey].one} taken. They dived ${raft?.dived ?? 0} times.`], [
        ['Try again', brief],
        ['Levels', levels],
      ]);
      return;
    }
    if (L.hare) {
      show(left > 0 ? 'It got away' : "Time's up", [L.prey === 'Ptarmigan' ? fowlText(false) : seenText()], [
        ['Try again', brief],
        ['Levels', levels],
      ]);
      return;
    }
    const got = L.rule === 'high' ? `${birdsText(high, current().prey)} caught from high dives; ${L.goal} needed.`
      : L.rule === 'chase' ? `${birdsText(chased, current().prey)} run down; ${L.goal} needed.`
      : L.rule === 'below' ? `${birdsText(below, current().prey)} caught from beneath; ${L.goal} needed.`
      : L.rule === 'combo' ? `Your best combo was ${bestCombo}; ${L.goal} needed.`
      : L.rule === 'points' ? `${pointsText(L.goal)} points needed.`
      : L.fish ? `${caught} of ${L.goal} points of fish.`
      : `${birdsText(caught, current().prey)} caught; ${L.goal} needed.`;
    show(left > 0 ? 'Too many misses' : "Time's up", [got, ...(L.fish ? [] : [scoreLine()])], [
      ['Try again', brief],
      ['Levels', levels],
    ]);
  };
  const pause = () => {
    const out: [string, () => void] = free || learning ? ['Menu', mainMenu] : ['Levels', levels];
    show('Paused', [learning ? `Tutorial: step ${lesson + 1} of ${LESSONS.length}.` : free ? `Flying for ${clock(played)}, ${current().fish ? fishText(caught) : current().hare ? `${caught} caught` : `${birdsText(caught, current().prey)} caught`}.` : `${clock(left)} left.`], [['Go on', play], ['Start over', brief], out, ['Settings', () => settingsCard(pause)]]);
    cardShown = pause;
    sound.quiet();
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

  // A game controller (see gamepad.ts). Flying: the left stick steers, the
  // right one looks about (the head eases back once it is let go), L and R do
  // what the mouse's buttons are set to, △ changes the camera, ○ pauses and
  // OPTIONS opens the settings. On a card: the pad or the left stick moves, ✕,
  // L1 or L2 chooses, ○ goes back, and OPTIONS opens or closes the settings.
  const PAD_LOOK = 2.4; // radians a second, the right stick right over
  const PAD_REPEAT = [0.4, 0.14]; // s, a way held on a card: before it moves again, and then each time
  const padSteer = { x: 0, y: 0 }; // right and up
  const padButtons = new Set<'l' | 'r'>(); // those pressed in flight, and not let go since
  let padWay: Way | null = null;
  let padAgain = Infinity; // s, until the way held moves again
  const padStep = (dt: number) => {
    const pad = readPad();
    const flying = playing && !cinema;
    padSteer.x = padSteer.y = 0;
    orbit.hold = { turn: 0, tilt: 0, zoom: 0 };
    diveBy.delete('pad');
    padHover = false;
    // Over the fish as after a hare, unless R1 and R2 are set to attack.
    const overFish = playing && plunge?.phase === 'fly' && falconOptions.gestures.right !== 'dive';
    padZoom = !!pad && pad.held.has('r') && (zoomsFor(falconOptions.gestures.right) || overFish);
    if (!pad) {
      padButtons.clear();
      return;
    }
    const [lx, ly] = pad.left;
    const [rx, ry] = pad.right;
    const way: Way | null = pad.held.has('up') || ly < -0.6 ? 'up' : pad.held.has('down') || ly > 0.6 ? 'down'
      : pad.held.has('left') || lx < -0.6 ? 'left' : pad.held.has('right') || lx > 0.6 ? 'right' : null;
    const turned = way !== padWay;
    padWay = way;
    if (pad.hit.size || lx || ly || rx || ry) document.body.classList.add('falcon-pad');
    if (cinema) {
      if (pad.hit.size && skippable() && cinema.t > CINEMA_GRACE) cinemaOver();
      padButtons.clear();
      padAgain = Infinity;
      return;
    }
    if (flying) {
      padAgain = Infinity; // a stick still over when a card comes up does not move on it
      if (pad.hit.has('options')) {
        openSettings();
        return;
      }
      if (pad.hit.has('circle')) {
        pause();
        return;
      }
      if (pad.hit.has('triangle')) switchCamera();
      padHover = pad.held.has('cross');
      if (lx || ly) {
        const k = falconOptions.sensitivity;
        padSteer.x = Math.max(-1, Math.min(1, lx * k));
        padSteer.y = Math.max(-1, Math.min(1, -ly * k));
        keysLead = true; // the pointer steers again once it moves
      }
      if (rx || ry) {
        if (mode() === 'overview') orbit.hold = { turn: -rx, tilt: ry, zoom: 0 };
        else {
          lookBy((-rx * PAD_LOOK * dt) / 0.006, (ry * PAD_LOOK * dt) / 0.006);
          lookUntil = Math.max(lookUntil, performance.now() + 80);
        }
      }
      for (const [button, act] of [['l', falconOptions.gestures.press], ['r', falconOptions.gestures.right]] as const) {
        if (pad.hit.has(button)) {
          padButtons.add(button);
          if (act === 'grab' && !(button === 'r' && padZoom)) snatch();
        }
        if (!pad.held.has(button)) padButtons.delete(button);
        else if (padButtons.has(button) && act === 'dive') diveBy.add('pad');
      }
      return;
    }
    padButtons.clear();
    if (card.hidden || card.inert) return; // (inert behind the loading screen)
    if (about.isOpen) {
      if (pad.hit.has('circle') || pad.hit.has('cross')) about.close();
      return;
    }
    if (ry) card.scrollBy({ top: ry * 600 * dt });
    if (way && turned) {
      padAgain = PAD_REPEAT[0];
      padMove(card, way);
    } else if (way && (padAgain -= dt) <= 0) {
      padAgain = PAD_REPEAT[1];
      padMove(card, way);
    }
    if (pad.hit.has('cross') || pad.hit.has('l')) padChoose(card);
    else if (pad.hit.has('options')) {
      if (inSettings) inSettings();
      else openSettings();
    } else if (pad.hit.has('circle')) {
      if (inSettings) inSettings();
      else if (cardShown === pause) play();
      else card.querySelector<HTMLButtonElement>('.falcon-corner.back')?.click();
    }
  };
  addEventListener('gamepadconnected', () => showToast('Controller connected'));
  for (const type of ['pointerdown', 'pointermove', 'keydown']) {
    addEventListener(type, () => document.body.classList.remove('falcon-pad'), { capture: true });
  }

  const STEER_KEYS = ['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '];
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || about.isOpen) return;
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
    } else if (key === 'i' && !playing && cardShown === mainMenu) {
      about.open();
    } else if (((e.key === 'Tab' && !e.shiftKey) || key === 'c') && playing) {
      e.preventDefault();
      switchCamera();
    } else if (key === 't') {
      // The level's own sky, then each named sky, then the clock, then the level's again.
      const sky = skyChoice();
      const at = sky === null ? -1 : sky === 'clock' ? PRESETS.length : PRESETS.findIndex((p) => p.hour === sky);
      const next = at + 1;
      const chosenSky = next < PRESETS.length ? PRESETS[next].hour : next === PRESETS.length ? 'clock' : null;
      chooseSky(chosenSky);
      if (!playing && !inSettings && cardShown === freeBrief) freeBrief();
      showToast(`Sky: ${chosenSky === null ? "The level's own" : chosenSky === 'clock' ? 'Clock' : PRESETS[next].name}`);
    } else if (key === 'w') {
      setClouds(nextClouds(cloudsNow()));
      showToast(`Clouds: ${cloudsName(settings.clouds, winterIn(settings.season) > 0.5)}`);
    } else if (key === 'y' && freely()) { // the levels keep to summer
      freeChoice.season = nextSeason(freeChoice.season);
      if (!unstarted) {
        settings.season = freeChoice.season;
        if (flock) flock.settings.season = settings.season;
      }
      store(FREE_KEY, JSON.stringify(freeChoice));
      if (!playing && !inSettings && cardShown === freeBrief) freeBrief();
      showToast(`Season: ${SEASONS[freeChoice.season]}`);
    } else if (e.key === 'Escape' && inSettings) {
      inSettings();
    } else if (e.key === 'Escape' && playing) {
      pause();
    } else if (key === 'shift' && plunge && playing) {
      keys.add(key); // held, to hover
    } else if (key === 'x' && plunge && playing && plunge.phase !== 'plunge') {
      if (plunge.phase === 'fly') keys.add(key); // held, to look closely
      else if (!e.repeat) plunge.drop();
    } else if (key === 'x' && playing && marked() && !(falconOptions.grab && falcon.diving)) {
      keys.add(key); // held, to zoom in on the hare
    } else if (key === 'x' && playing) {
      if (!e.repeat) snatch();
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
    const f = flight();
    const { sprint } = f;
    // Speed it flapped up, on the approach or in a sprint, is no dive's speed, to swoop or coast on.
    if (!folding && falcon.sprinting) flapSpeed = true; // (let go of the sprint just now)
    if (speed <= DIVE_COASTS * f.cruise) flapSpeed = false;
    const fast = speed > DIVE_COASTS * f.cruise && !flapSpeed;
    const steerKeys = (held('arrowleft') ? 1 : 0) - (held('arrowright') ? 1 : 0);
    const climbKeys = (held('arrowup') ? 1 : 0) - (held('arrowdown') ? 1 : 0);
    const pointing = stick.on && !keysLead && !looker?.mouse && !cinema && mode() !== 'overview';
    // Climbing and sinking, as the player asks.
    let climb = climbKeys || (padSteer.y || (pointing ? stick.y : 0)) * (falconOptions.invertClimb ? -1 : 1);
    if (aloft && pointing && !climbKeys && !padSteer.y && !thumb && !tilting()) {
      climb = 0; // up high after a hare, where the mouse happens to rest doesn't start the drop
    }
    // Sent down, or folded, the drop begins.
    if (aloft && flying && (climb < -0.3 || folding)) aloft = false;
    divesOnly = folding && (divesOnly || climb < -STEERED_DOWN);
    // From the moment it folds its wings it keeps to one bird; steered down, not to one it would have to sprint after.
    const seen = folding ? sighted() : null;
    const marked = seen && divesOnly && !fast && seen.pitch >= -SPRINT_LEVEL ? null : seen;
    // A bird not below it, it sprints after, unless it has a dive's speed to spend.
    if (marked) chasedAt = flown;
    if (!folding && !falcon.diving) lastEmpty = -Infinity; // (once the attack it let go of has been counted)
    const sprang = sprinting;
    if (!sprinting) sprinting = !!sprint && !!marked && !tired && !fast && !divesOnly && marked.pitch >= -SPRINT_ENDS / 2 && marked.pitch < 2 * sprint.up;
    else if (!folding || tired || divesOnly || flown - chasedAt > NEXT_BIRD || (marked && marked.pitch < -SPRINT_ENDS)) sprinting = false;
    if (sprinting && !sprang) sprangFrom = falcon.pos[1];
    // Where the player steers, not where the birds are, says whether it dives.
    dropping = folding && (dropping || divesOnly);
    approaching = folding && !!sprint && !sprinting && !dropping && (!fast || sprang); // (nor is a sprint's speed, its bird lost)
    const flapsOver = approaching && !tired; // tired out, it glides on level till the key is let go
    // Only some kinds strike on the way up out of a dive.
    const diving = folding && !sprinting && !approaching && (Math.sin(pitch) < -DIVE_FALLS || (fast && (f.swoop || Math.sin(pitch) < CLIMBING)));
    const attacking = diving || sprinting;
    if (approaching) flapSpeed = true;
    if (attacking && !falcon.diving) {
      divedFrom = falcon.pos[1];
      nearest = missedAt = Infinity;
      striking = false;
      sprintSpent = 0;
    } else if (!attacking && falcon.diving) {
      if (nearest < CLOSE) missedAt = flown + WORD_COMES;
      if (striking && flown - lastEmpty > MISS_APART && (divedFrom - falcon.pos[1] > MISS_FALLS || sprintSpent > MISS_SPENDS)) {
        emptyAt = flown + WORD_COMES;
        lastEmpty = flown;
      }
      striking = false;
    }
    // A sprint is no dive, however high it ends.
    if (sprinting) divedFrom = falcon.pos[1];
    else if (diving) divedFrom = Math.max(divedFrom, falcon.pos[1]);
    // A dive that has fallen some way stays a dive; a short dip at a bird, lost, or a sprint, does not.
    if (sprinting) dropping = false;
    else if (diving && divedFrom - falcon.pos[1] > MISS_FALLS) {
      dropping = true;
      flapSpeed = false;
    }
    falcon.diving = attacking;
    // What it could get to now, for the ring: up on a dive's speed, or on the level on its wings.
    const spare = (speed * speed - (DIVE_COASTS * f.cruise) ** 2) / (2 * GRAVITY);
    falcon.swoop = fast ? (f.swoop ? SWOOPS * spare : 0) : diving ? 0 : -1e3;
    falcon.chase = sprint && !tired && !divesOnly ? CHASES * (sprint.speed - PREY_FLEES * slowed()) * sprint.time * wings / (current().heat ?? 1) : 0;
    falcon.chaseUp = sprint ? Math.sin(sprint.up) : 0;
    // Diving, it keeps its eye on a bird that jinks off its line, if the
    // player steers after it: the ring holds over a wider cone.
    falcon.aim = attacking ? Math.min(2 * current().aim.cone, 0.5) : current().aim.cone;
    flown += dt;
    const target = attacking ? marked : null;
    if (target) nearest = Math.min(nearest, target.distance);
    if (target && flying) striking = true;
    falcon.lock = marked?.at ?? null;
    dived += ((diving ? 1 : sprinting ? SPRINT_RUSH : 0) - dived) * Math.min(3 * dt, 1);
    const [x, y, z] = falcon.pos;

    // Turning: left is toward smaller yaw.
    // From in front or below, its left is on the screen's right: it turns the way pushed on the screen.
    const facing = !cinema && (mode() === 'front' || mode() === 'below');
    const steer = (steerKeys || (padSteer.x ? -padSteer.x : pointing ? -stick.x : 0)) * (facing ? -1 : 1);
    const rate = attacking ? f.diveTurn : f.turn;
    let wantTurn = -steer * rate;
    const out = Math.hypot(x, z);
    if (out > SOFT) {
      // Far out, it is turned back toward the middle, the further out the harder.
      const back = angleTo(yaw, Math.atan2(-z, -x));
      if (Math.abs(back) > 0.25) wantTurn = mix(wantTurn, Math.sign(back) * f.turn, smooth((out - SOFT) / (ROAM - SOFT)));
    }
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
    // By hand, it catches only during a grab; one that was over before the bird came within reach was too early.
    const snatching = flown - snatchedAt < SNATCH;
    const tooLate = !!flush && burstAt < Infinity && tooSoon();
    falcon.cooldown = tooLate || (falconOptions.grab && !snatching) ? NEVER : COOLDOWN;
    if (snatchEarly && (sighted()?.distance ?? Infinity) < falcon.reach) snatchEarly = false;
    if (snatchEarly && !snatching) {
      snatchEarly = false;
      if (flying) showHint('Too early', 700);
    }
    if (target) wantTurn += Math.max(-homing, Math.min(homing, angleTo(yaw, target.yaw) * 6));
    turning += (wantTurn - turning) * Math.min(5 * dt, 1);
    yaw += turning * dt;
    bank += (-turning / f.turn * BANK - bank) * Math.min(4 * dt, 1);
    falcon.bank = bank; // drawn rolled into the turn, as the hawks are

    // Fast, it can zoom up steeply on its speed.
    const zoom = smooth((speed - f.cruise) / (ZOOM_FULL * f.cruise));
    const steepest = mix(f.climb, ZOOM_PITCH, zoom);
    // Diving, a little climb only lifts the stoop a little.
    let wantPitch = climb !== 0 ? (diving ? mix(-STOOP, Math.sign(climb) * f.climb, Math.abs(climb)) : climb * (climb > 0 ? steepest : f.climb)) : sprinting ? marked?.pitch ?? 0 : approaching ? 0 : folding ? (marked ? Math.min(marked.pitch, fast ? ZOOM_PITCH : -DIVE_TIPS) : -STOOP) : 0;
    // After a hare, steered neither up nor down, it keeps its height over
    // the land till it is seen.
    const keeps = hunting && playing && (burstAt === Infinity || fowl() || afloat()) && climb === 0 && !attacking && !folding && !approaching;
    if (keeps) {
      // (Over the woods near ahead too, high enough to clear them.)
      const under = Math.max(...[0, 0.1, 0.2, 0.4, 0.8].map((d) => {
        const [px, pz] = [x + Math.cos(yaw) * d, z + Math.sin(yaw) * d];
        return landAt(px, pz) + (d <= 0.4 ? coverAt(px, pz) : 0);
      }));
      const off = SEA + (aloft ? HARE_SOAR : under + (marsh ? REEDS_UNDER : HARE_HIGH)) - y;
      // (Dropping from high, it goes on down steeply till it is near.)
      wantPitch = Math.max(!aloft && off < -DROP_OVER ? -STOOP : -0.3, Math.min(0.3, off * HARE_HOLDS));
    }
    if (hunting && cinema) wantPitch = HARE_AWAY; // it bears the hare up and away
    if (target && homing > 0 && !(hunting && cinema)) wantPitch = pitch + Math.max(-homing * dt, Math.min(homing * dt, target.pitch - pitch)) + climb * PITCH_RATE * dt;
    if (sprinting && sprint) wantPitch = Math.min(wantPitch, sprint.up);
    // Its wings tired out, it can only fly level or glide down, or zoom up on its speed.
    if (tired) wantPitch = Math.min(wantPitch, ZOOM_PITCH * zoom);
    const ceiling = hunting ? HARE_CEILING : CEILING;
    if (y > ceiling - NEAR_CEILING) wantPitch = Math.min(wantPitch, -0.25 * smooth((y - ceiling + NEAR_CEILING) / 0.3));
    // Low over the ground, or with a hill rising ahead, it pulls up.
    const [hx, , hz] = heading();
    // (Among the hedges it minds what grows there, and only just ahead.)
    const over = (d: number) => floorAt(x + hx * d, z + hz * d) + (flush && !hunting ? coverAt(x + hx * d, z + hz * d) : 0);
    const low = Math.max(over(0), over(flush ? FLUSH_AHEAD : 0.4)) + (flush ? FLUSH_NEAR : NEAR_GROUND);
    const asksUp = wantPitch > CLIMBING;
    if (y < low && wantPitch < 0.1) wantPitch = mix(wantPitch, 0.1, smooth((low - y) / 0.35));
    pitch += Math.max(-PITCH_RATE * dt, Math.min(PITCH_RATE * dt, wantPitch - pitch));
    // That costs it no strength, till it has levelled out again. A climb it was
    // steered into does, till its nose is down to where the ground alone holds it.
    if (keeps) pulledUp = true;
    else if (asksUp) pulledUp = false;
    else if (pitch <= Math.max(CLIMBING, wantPitch) + 1e-3) pulledUp = wantPitch > CLIMBING;

    // Climbing, it flaps, which tires its wings, the steeper the faster;
    // flying level, or pulled up off the ground, rests them, gliding down or
    // diving more quickly. Zooming up on its speed, it hardly beats them.
    const rise = Math.sin(pitch);
    // In rising air it soars: however steeply it climbs, it rests its wings as if
    // gliding, and rises with the air.
    const upSlope = slopeLift(x, y, z);
    const lift = thermals.liftAt(x, y, z) + upSlope;
    soaring = lift > 0.03;
    if (flying && upSlope > 0.08 && !toldOfSlope) {
      toldOfSlope = true;
      showToast(walled ? 'Cliff lift: the wind rises up the cliff here. Fly along it to climb for free' : 'Slope lift: the wind rises up the slope here. Turn into it to hang there', 3.5);
    } else if (flying && lift - upSlope > 0.08 && !toldOfLift) {
      toldOfLift = true;
      showToast('Rising air: circle round its middle, where the arrow points, to climb for free', 3.5);
    }
    // Sprinting tires them soonest of all.
    const flapping = flying && (sprinting || flapsOver || (rise > CLIMBING && zoom < 1 && !pulledUp && !soaring));
    if (flapping) {
      // The approach tires them no faster than a climb, so there is strength left for the chase.
      const climbs = (rise / Math.sin(f.climb)) * (1 - zoom);
      const effort = sprinting && sprint ? dt / sprint.time : (dt / f.climbTime) * (flapsOver ? Math.max(climbs, 1) : climbs);
      const before = wings;
      wings = Math.max(wings - effort * ((learning ? LESSONS[lesson]?.heat : current().heat) ?? 1), 0);
      if (sprinting) sprintSpent += before - wings;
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
    }
    // Run dry, any strength regained serves once the attack and the climb are
    // let go: held on, its wings would stutter on each sliver that came back.
    // With the bar full again it is fresh, whatever is held.
    if (tired && (wings >= FRESH || (wings > 0 && !folding && climb < 0.1))) tired = false;
    falcon.sprinting = sprinting;
    // Run dry with the attack held, or pressed while dry: the bar says why nothing happens.
    spentFor = Math.max(spentFor - dt, 0);
    if (folding && tired && !dry) {
      spentFor = SPENT_SHOWS;
      spentWord = (spentWord + 1) % SPENT_WORDS.length;
    }
    dry = folding && tired;

    const own = f.cruise * (1 - f.climbLoss * Math.max(rise, 0));
    const want = diving ? mix(own, f.dive * (1 + f.drop * Math.max(-rise, 0)), Math.min(Math.max(-rise, 0) / DIVE_SLOPE, 1)) : (sprinting || flapsOver) && sprint ? sprint.speed * (1 - f.climbLoss * Math.max(rise, 0)) : own;
    if (speed > want) {
      // Faster than it flies on its own wings: climbing, gravity takes its
      // speed, and the air takes a little more, until it flies as it would.
      speed = Math.max(speed - (GRAVITY * slowed() * Math.max(rise, 0) + DRAG * (speed - want)) * dt, want);
    } else speed += (want - speed) * Math.min(((sprinting || flapsOver) && sprint ? sprint.gather : EASE) * dt, 1);
    const dir = heading();
    let pos: Vec3 = add([x, y, z], dir, speed * dt);
    pos[1] += lift * slowed() * dt;
    let leaning = 0;
    if (target && target.distance < (hunting ? HARE_SWERVES_FROM : SWERVE_FROM)) {
      const to = target.at.map((v, i) => v - pos[i]);
      const ahead = to[0] * dir[0] + to[1] * dir[1] + to[2] * dir[2];
      const side = to.map((v, i) => v - dir[i] * ahead) as Vec3;
      const off = Math.hypot(...side);
      if (ahead > 0 && off > 1e-4) {
        const most = SWERVE * slowed() * Math.min(1.5 * hand, 1);
        const pace = Math.min(most, off * 10);
        pos = add(pos, side, (pace * dt) / off);
        leaning = (-Math.sign(angleTo(yaw, target.yaw)) * SWERVE_LEAN * (pace / (SWERVE * slowed())) * Math.hypot(side[0], side[2])) / off;
      }
    }
    swerving += (leaning - swerving) * Math.min(8 * dt, 1);
    // A shifting wind blows onto the cliffs, swings away along them, and back.
    const veers = current().veers ?? 0;
    if (flock) {
      // (Held a while at either end: it starts onshore.)
      const swung = playing && veers ? smooth(0.5 - 1.2 * Math.cos((2 * Math.PI * played) / VEER_TIME)) : 0;
      if (veers && playing && (swung > 0.5) !== (flock.veer > veers / 2)) {
        showToast(swung > 0.5 ? 'The wind is swinging off the cliffs: the lift is going' : 'The wind is back off the sea: climb', 3.5);
      }
      flock.veer = veers * swung;
    }
    // The gusts carry it downwind, now harder, now hardly at all.
    const gusts = current().gusts ?? 0;
    if (playing && gusts > 0 && flock) {
      const [wx, wz] = flock.wind;
      const w = Math.hypot(wx, wz);
      const blows = smooth(0.5 + 0.5 * Math.sin(played * 0.7) + 0.35 * Math.sin(played * 1.9 + 1));
      if (w > 0) pos = add(pos, [wx / w, 0.25 * Math.sin(played * 2.6), wz / w], GUST * slowed() * gusts * blows * dt);
    }
    // It can't fly into a cliff: it glances off along the face, slower the more squarely it came.
    const wall = walled ? cliffs.meets([x, y, z], pos, floor) : null;
    if (wall) {
      pos = wall.at;
      const [wx, wz] = wall.way;
      const into = Math.cos(yaw) * wx + Math.sin(yaw) * wz;
      if (into > 0) {
        const left = Math.sin(yaw) * wx - Math.cos(yaw) * wz; // above 0, the face runs on to the side of a greater yaw
        const aside = Math.sign(left || 1) * GLANCE * into;
        yaw += aside * dt;
        turning = Math.max(-f.turn, Math.min(f.turn, aside));
        speed = Math.max(speed * Math.exp(-GLANCE_SLOWS * into * dt), Math.min(speed, f.cruise * 0.5));
      }
    }
    // Nor into a tree, after a hare: it glances off round it, or, too deep
    // among them for that, is up on top.
    const solids = hunting && !cinema ? flock?.solids : null;
    const tree = solids?.at(pos[0], pos[1], pos[2], EAGLE_WIDE, SEA, eyeHeight);
    if (solids && tree) {
      [pos[0], pos[2]] = tree.to;
      const into = -(Math.cos(yaw) * tree.out[0] + Math.sin(yaw) * tree.out[1]);
      if (into > 0) {
        const left = Math.cos(yaw) * tree.out[1] - Math.sin(yaw) * tree.out[0];
        yaw += Math.sign(left || 1) * GLANCE * into * dt;
        speed = Math.max(speed * Math.exp(-GLANCE_SLOWS * into * dt), Math.min(speed, f.cruise * 0.5));
      }
      const still = solids.at(pos[0], pos[1], pos[2], EAGLE_WIDE / 2, SEA, eyeHeight);
      if (still) pos[1] = still.top;
    }
    const lowest = floorAt(pos[0], pos[2]);
    if (hunting && !aloft && pitch < -0.4 && pos[1] - lowest > DROP_OVER) pos[1] -= DROP_SINK * dt;
    if (pos[1] < lowest) {
      pos[1] = lowest;
      pitch = Math.max(pitch, 0);
    } else if (pos[1] > ceiling) {
      pos[1] = ceiling;
      pitch = Math.min(pitch, 0);
    }
    const r = Math.hypot(pos[0], pos[2]);
    if (r > ROAM) pos = [pos[0] / r * ROAM, pos[1], pos[2] / r * ROAM];
    if (dt > 0) climbRate += ((pos[1] - y) / dt - climbRate) * Math.min(4 * dt, 1);
    // An attack takes the camera back at once, to aim by.
    const lifted = soaring && !attacking && !calm.matches ? Math.min(Math.max(climbRate / CLIMB_FULL, 0), 1) : 0;
    liftLag += (lifted - liftLag) * Math.min(3.5 * dt, 1);
    liftView += (lifted - liftView) * Math.min((attacking ? 4 : lifted > liftView ? 1.6 : 0.9) * dt, 1);
    falcon.pos = pos;
    falcon.vel = heading().map((v) => v * speed);
    falcon.stoop = diving && pitch < -0.15;
    // Swinging up on its speed it does not beat its wings; climbing, it rests them between bursts.
    steepFor = rise > 0.35 && zoom < 0.5 && !soaring ? steepFor + dt : 0;
    // Sprinting or on the approach, it beats them all the while.
    chasing += ((sprinting || flapsOver ? 1 : 0) - chasing) * Math.min(6 * dt, 1);
    // Nor does it rest them with a bird in its feet.
    const since = flown - grabbed;
    levelFor = Math.abs(rise) < LEVEL_RISE ? levelFor + dt : 0;
    const limit = mix(LADEN_FAST[1], LADEN_FAST[0], smooth((levelFor - LEVEL_AFTER) / 0.2));
    const carries = since < CARRY ? (1 - smooth((-rise - 0.35) / 0.2)) * (1 - smooth((speed / f.cruise - limit + LADEN_EASE) / LADEN_EASE)) : 0;
    laden += (carries - laden) * Math.min((since < STRIKE_HOLDS ? 15 : 6) * dt, 1);
    const working = Math.max(chasing, laden, hunting ? (since < CARRY ? 1 : heaving) : 0);
    // Rising air carries it up with its wings held still, however steeply it climbs.
    borne += ((soaring ? 1 : 0) - borne) * Math.min(5 * dt, 1);
    falcon.still = mix(Math.max(zoom, climbRest(steepFor), borne), -1, working);
    // Stooping, its wings fold back (as the hawks' do; see fold in flock.wgsl).
    // Soaring, in rising air or circling, it spreads them and its tail wide,
    // slower; straight on, sinking, fast or attacking, it glides.
    const circling = smooth((Math.abs(bank) / BANK - 0.4) / 0.4);
    const spread = attacking || flapsOver ? 0 : Math.max(soaring ? 1 : 0, circling) * (1 - zoom) * (1 - smooth((-rise - 0.1) / 0.15));
    const was = falcon.fold ?? 0;
    falcon.fold = was + ((falcon.stoop ? 1 : -spread) - was) * Math.min((falcon.stoop || attacking || flapsOver || was > 0 ? 4 : 2.5) * dt, 1);
    // (At a hare the feet are out before the catch, and stay out through it.)
    falcon.strike = (hunting ? 1 : smooth(since / STRIKE_OUT)) * (1 - smooth((since - STRIKE_HOLDS) / STRIKE_IN));
    if (hunting) falcon.strike = Math.max(falcon.strike, reaching);
    // A grab throws its feet out too, caught or not.
    const grabs = flown - snatchedAt;
    if (grabs < SNATCH_REST) falcon.strike = Math.max(falcon.strike, SNATCH_THROWS * smooth(grabs / STRIKE_OUT) * (1 - smooth((grabs - SNATCH) / STRIKE_IN)));
    falcon.bank = bank + swerving + STRIKE_LEAN * grabSide * falcon.strike;
    falcon.caught = lastCatch;
    falcon.ownEyes = !cinema && mode() === 'eye';
    if (onContact && since >= GRAB) {
      onContact();
      onContact = null;
      void sound.cry(0, true); // not before: it dives in silence
      if (!hunting || fowl() || afloat()) shedPlumes(); // (a hare has none to lose)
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
    falcon.phase = (falcon.phase + Math.PI * 2 * beatRate(bird, Math.sin(pitch), working) * (hunting && cinema ? Math.max(dt, (dt / cinemaPace(cinema.t)) * HARE_BEATS) : dt)) % (Math.PI * 2);
    if (thrown && since >= STRIKE_BEATS) {
      if (!hunting) falcon.phase = STRIKE_PHASE; // (at a hare they beat right through)
      thrown = false;
    }
  };

  // The plunge's hunt: its own flight (plunge.ts), which the eagle and the cameras follow.
  const plungeWorld: PlungeWorld = { metre: 1 / HARE_METRES, eyeHeight, sea: SEA, roam: ROAM, sun: [0, 1, 0], floorAt: (x, z) => floorAt(x, z) };
  const sunNow = () => skyAt(skyNow(), autumnIn(settings.season), springIn(settings.season), winterIn(settings.season)).light.dir;
  const startPlunge = () => {
    plunge = null;
    const { fish } = current();
    if (!fish) return;
    plungeWorld.sun = sunNow() as Vec3;
    plunge = new Plunge(plungeWorld, fish);
    plungeSnatched = -Infinity;
    falcon.pos = [...plunge.pos];
    yaw = course = plunge.yaw;
    pitch = 0;
    behindDir = eyeDir = heading();
    flyby.reset();
    stooped = 1;
  };
  const flyPlunge = (dt: number) => {
    const p = plunge!;
    const flying = playing;
    const held = (...k: string[]) => k.some((key) => keys.has(key));
    const pointing = stick.on && !keysLead && !looker?.mouse && mode() !== 'overview';
    // From in front or below, it turns the way pushed on the screen.
    const facing = mode() === 'front' || mode() === 'below';
    const steer = ((held('arrowleft') ? 1 : 0) - (held('arrowright') ? 1 : 0) || (padSteer.x ? -padSteer.x : pointing ? -stick.x : 0)) * (facing ? -1 : 1);
    const climb = (held('arrowup') ? 1 : 0) - (held('arrowdown') ? 1 : 0) || (padSteer.y || (pointing ? stick.y : 0)) * (falconOptions.invertClimb ? -1 : 1);
    if (flying) {
      flown += dt;
      plungeWorld.sun = sunNow() as Vec3;
      p.step(dt, { steer, climb, hover: keys.has('shift') || touchHover || padHover, dive: diveHeld(), grab: snatchedAt !== plungeSnatched, byHand: falconOptions.grab });
      plungeSnatched = snatchedAt;
      caught = p.score;
      const said = p.say();
      if (said) showHint(said, 2500);
    }
    // (The flock's one bird has no part in this: it is kept far under the sea.)
    flock?.writeBirds(0, new Float32Array([0, -20, 0, 0, 1e-3, 0, 0, 0]));
    yaw = p.yaw;
    pitch = p.pitch;
    speed = p.speed * plungeWorld.metre;
    wings = p.wings;
    tired = p.tired;
    soaring = false;
    const plunged = p.phase === 'plunge';
    aloft = p.phase === 'fly';
    dived += ((plunged ? 1 : 0) - dived) * Math.min(3 * dt, 1);
    const working = p.hovering || p.phase === 'lift';
    // Hovering and lifting off, its body tips up, though it goes nowhere; in the
    // water it is still head down.
    const tilt = p.hovering ? 0.5 : p.phase === 'lift' ? 0.35 : p.phase === 'water' ? -0.6 : pitch;
    falcon.pos = [...p.pos];
    // Spray as it goes in and as it breaks out, and the glass left wet.
    if (flying) {
      const surface: Vec3 = [p.pos[0], p.seen.water, p.pos[2]];
      if (p.phase === 'water' && wetPhase !== 'water') {
        wet.throwUp(surface, 220, 1);
        wet.plunged();
        sound.splash(1);
      } else if (p.phase !== 'water' && wetPhase === 'water') {
        wet.throwUp(surface, 130, 0.8);
        wet.surfaced();
        sound.splash(0.6);
      }
      wetPhase = p.phase;
      if (p.phase === 'lift') {
        // Heaved up with each stroke.
        falcon.pos[1] += 0.25 * plungeWorld.metre * Math.sin(falcon.phase);
        const stroke = falcon.phase > Math.PI / 2 && falcon.phase < Math.PI * 1.5 ? 1 : 0;
        if (stroke && !flapped) sound.flap();
        flapped = stroke;
      } else flapped = 0;
      wet.step(dt);
    }
    falcon.vel = [Math.cos(tilt) * Math.cos(yaw), Math.sin(tilt), Math.cos(tilt) * Math.sin(yaw)].map((v) => v * Math.max(speed, 0.005));
    falcon.diving = falcon.stoop = plunged;
    falcon.cooldown = NEVER;
    falcon.lock = null;
    // Its wings stay folded all the way down and under, and open as it lifts off.
    const folded = plunged || p.phase === 'water';
    falcon.fold = (falcon.fold ?? 0) + ((folded ? 1 : 0) - (falcon.fold ?? 0)) * Math.min((folded ? 5 : 8) * dt, 1);
    falcon.still = working ? -1 : 0;
    falcon.strike = 0; // (a strike holds the wings up and still: they would not beat it off the water)
    falcon.bank = aloft && !p.hovering ? steer * 0.4 : 0; // rolled into the turn: left is above 0
    falcon.ownEyes = mode() === 'eye';
    falcon.gripping = !!p.carrying;
    falcon.phase = (falcon.phase + Math.PI * 2 * beatRate(bird, Math.sin(pitch), working ? 1 : 0) * (p.phase === 'lift' ? 1.7 : working ? 1.3 : 1) * dt) % (Math.PI * 2);
    if (flock) flock.fish = p.shapes(p.carrying ? talons() : undefined);
  };
  // Where its feet hang as it is drawn carrying: below and a little behind
  // its hips (feet_at in common.wgsl, its legs LEG_CARRIES behind straight down).
  const talons = (): Vec3 => {
    const { shape, size } = raptor(bird);
    const long = PREDATOR_SIZE_3D * settings.birdSize * size;
    const [x, z] = shape.leg.hip;
    const ahead = (x - shape.leg.holds * Math.sin(LEG_CARRIES)) * long;
    const up = (z - shape.leg.holds * Math.cos(LEG_CARRIES)) * long;
    const [fx, fy, fz] = norm(falcon.vel as Vec3);
    const level = Math.hypot(fx, fz) || 1;
    const above: Vec3 = [(-fx * fy) / level, level, (-fz * fy) / level];
    return add(add(falcon.pos as Vec3, [fx, fy, fz], ahead), above, up);
  };
  // Holding Zoom, it looks down at the water from its own eyes.
  const lookDown = (from: Pose, dt: number): Pose => {
    const wants = playing && plunge!.phase === 'fly' && (zoomOn || keys.has('x') || (mouseZoom && mousePressed) || padZoom);
    zoomed += ((wants ? 1 : 0) - zoomed) * (1 - Math.exp(-9 * dt));
    if (!wants && zoomed < 0.01) zoomed = 0;
    zoomButton.hidden = !playing;
    zoomButton.classList.remove('blocked');
    document.body.classList.toggle('falcon-zoomed', zoomed > 0);
    if (!zoomed) return from;
    const t = smooth(zoomed);
    const eye = add(falcon.pos as Vec3, [Math.cos(yaw), 0, Math.sin(yaw)], 0.03 * HARE_VIEW);
    const ahead = head.turned(norm([Math.cos(yaw), -1.6, Math.sin(yaw)])); // the water 5 to 35 m ahead, from 30 m up
    return { eye: mixV(from.eye, eye, t), ahead: norm(mixV(from.ahead, ahead, t)), up: norm(mixV(from.up, [0, 1, 0], t)), fov: mix(from.fov, 36 * DEG, t) };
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
    const k = dived * Math.min(speed / (DIVE * slowed()), 1.3);
    const t = flown;
    return [k * (Math.sin(t * 23) + Math.sin(t * 37 + 1)) / 2, k * (Math.sin(t * 29 + 2) + Math.sin(t * 41)) / 2, k * Math.sin(t * 31 + 4)];
  };
  // `real` is the time that passed on the wall, more than dt in slow motion.
  const poseFor = (dt: number, real: number): Pose => {
    if (!looker && performance.now() > lookUntil) head.ease(real);
    const dir = heading();
    const at = falcon.pos as Vec3;
    course += angleTo(course, yaw) * (1 - Math.exp(-3.5 * dt));
    stooped += ((hunting && aloft ? (plunge?.hovering ? 1.5 : 1) : 0) - stooped) * (1 - Math.exp(-2 * dt));
    if (cinema) {
      // From the side, a little below and in front, drifting forward and closer.
      cinema.dir = norm(mixV(cinema.dir, dir, 1 - Math.exp(-6 * dt)));
      const [x, , z] = cinema.dir;
      const ahead = norm([x, 0, z]);
      const side: Vec3 = [ahead[2] * cinema.side, 0, -ahead[0] * cinema.side];
      const t = smooth(cinema.t / CINEMA);
      // (At a hare, from farther off, for the whole of both to be seen.)
      const room = Math.max(1, raptor(bird).size) ** 0.6 * (hunting ? 1.35 * HARE_SMALL : 1);
      const small = hunting ? HARE_SMALL : 1;
      const low = hunting ? -0.025 * small : 0; // and looking a little under the eagle, at what it holds
      const eye = add(add(add(at, side, (0.33 - 0.12 * t) * room), ahead, (0.14 + 0.06 * t) * room), [0, 1, 0], hunting ? 0.04 * small : -0.07 + 0.015 * t); // (above the leaves, at a hare)
      eye[1] = Math.max(eye[1], floorAt(eye[0], eye[2]));
      return { eye, ahead: norm(add(add(at, [0, 1, 0], (0.03 - 0.045 * t) * small + low), eye, -1)), up: [0, 1, 0], fov: (48 - 8 * t) * DEG };
    }
    switch (mode()) {
      case 'behind': {
        behindDir = norm(mixV(behindDir, dir, 1 - Math.exp(-3.5 * dt)));
        // Farther from a big bird, though not by all its size: it should still look big.
        // (At a hare, nearer: the eagle is drawn small there.)
        const near = hunting ? HARE_VIEW : 1;
        const room = Math.max(1, raptor(bird).size) ** 0.6 * near;
        const back = (0.55 - 0.15 * dived) * room;
        const rise = (0.13 - 0.04 * dived) * room;
        // (Up high after a hare the camera swings up over it, to look down on the land.)
        const [cos, sin] = [Math.cos(HARE_LOOKS * stooped), Math.sin(HARE_LOOKS * stooped)];
        const eye = add(add(at, behindDir, rise * sin - back * cos), [0, 1, 0], back * sin + rise * cos);
        const level = norm(add(add(add(at, behindDir, 0.6 * near * cos), [0, 1, 0], -0.6 * near * sin), eye, -1));
        const down = norm(add([0, -1, 0], level, level[1])); // down, square to level
        const tilt = LIFT_TILT * liftView;
        const ahead = head.turned(add(level.map((v) => v * Math.cos(tilt)) as Vec3, down, Math.sin(tilt)));
        const lifting = add(add(eye, behindDir, -LIFT_BACK * near * liftView), [0, 1, 0], (LIFT_UP * liftView - LIFT_LAG * liftLag) * near);
        return { eye: add(lifting, buffet(), 0.004 * near), ahead, up: banked(ahead, bank * 0.5 * head.lean + 0.012 * buffet()[0]), fov: (56 + 24 * dived) * DEG };
      }
      case 'eye': {
        eyeDir = norm(mixV(eyeDir, dir, 1 - Math.exp(-10 * dt)));
        const level = norm([eyeDir[0], 0, eyeDir[2]]);
        const ahead = head.turned(norm(mixV(eyeDir, [level[0] * Math.cos(HARE_LOOKS), -Math.sin(HARE_LOOKS), level[2] * Math.cos(HARE_LOOKS)], stooped)));
        return { eye: add(add(at, dir, 0.03 * (hunting ? HARE_VIEW : 1)), buffet(), 0.002 * (hunting ? HARE_VIEW : 1)), ahead, up: banked(ahead, bank * 0.8 * head.lean + 0.015 * buffet()[0]), fov: (68 + 22 * dived) * DEG };
      }
      case 'flyby': {
        const near = hunting ? HARE_VIEW : 1; // (as behind)
        return flyby.view(dt, at, dir, speed, course, head, floorAt, 0.3 * near * Math.max(1, raptor(bird).size) ** 0.6, near);
      }
      case 'side':
      case 'front':
      case 'above':
      case 'below': {
        // As on the landing page, but farther from a big bird, and nearer and wider in a dive.
        const from = OUTSIDE[mode() as keyof typeof OUTSIDE];
        const near = hunting ? HARE_VIEW : 1; // (as behind)
        const off = from.off * near * Math.max(1, raptor(bird).size) ** 0.6 * (1 - 0.2 * dived);
        const view = outsideView(at, course, { ...from, off }, head, floorAt);
        return { ...view, eye: add(view.eye, buffet(), 0.004 * near), fov: view.fov + 24 * DEG * dived };
      }
      default: {
        orbit.update(real, 3);
        const eye = orbit.eye;
        return { eye, ahead: norm(eye.map((v) => -v) as Vec3), up: [0, 1, 0], fov: 50 * DEG };
      }
    }
  };
  let armLong = 1; // how much of the way back to the camera is clear of the cliffs
  const moveCamera = (dt: number, real: number) => {
    const goal = poseFor(dt, real);
    if (from && moved < 1) {
      moved = Math.min(moved + real / (cinema ? (hunting ? HARE_CUT : CINEMA_SWING) : SWITCH_TIME), 1);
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
    // Beside a cliff, it comes nearer the falcon rather than go into the rock, and falls back slowly.
    if (walled && !overview) {
      const at = falcon.pos as Vec3;
      const clear = Math.max(cliffs.clear(at, pose.eye, floor) - 0.03, 0.05);
      armLong = clear < Math.min(armLong, 0.96) ? clear : Math.min(armLong + (1 - armLong) * Math.min(2.5 * real, 1), clear > 0.96 ? 1 : clear);
      if (armLong < 0.999) pose = { ...pose, eye: mixV(at, pose.eye, armLong) };
    }
    const least = floorAt(pose.eye[0], pose.eye[2]);
    if (overview && walled && pose.eye[1] < least) {
      const eye: Vec3 = [pose.eye[0], least, pose.eye[2]];
      pose = { ...pose, eye, ahead: norm(eye.map((v) => -v) as Vec3) };
    }
    if (!overview && pose.eye[1] < least) pose = { ...pose, eye: [pose.eye[0], least, pose.eye[2]] };
    pose = zoomPose(pose, real);
    rig.eye = pose.eye;
    rig.ahead = pose.ahead;
    rig.up = pose.up;
    rig.fov = pose.fov;
    rig.near = overview ? Math.max(0.05, orbit.distance - 4) : hunting ? 0.001 : 0.01;
    // (Far enough to see a bird across both circles.)
    rig.far = overview ? orbit.distance + FLOCK_REACH + 1 : FLOCK_REACH + ROAM + 1 + (hunting ? HARE_CEILING + 10 : 0);
    rig.distance = overview ? orbit.distance : 3.4;
    rig.boxAlpha = overview ? orbit.boxAlpha : 0;
    // The arrow gives way to the aim's dot only while the pointer steers: not
    // under a card, nor with the pointer set to do nothing.
    canvas.style.cursor = overview ? 'grab' : playing && falconOptions.gestures.move === 'steer' ? 'none' : 'default';
    if (flock) {
      // Through its eyes, the falcon itself is not drawn.
      const near = Math.hypot(...([0, 1, 2].map((k) => pose.eye[k] - falcon.pos[k]) as Vec3));
      flock.hideFalcon = near < 0.06 * (hunting ? HARE_VIEW : 1);
      // (From far round the flock, the eye may be lower than that. Over the marsh the camera follows a hunter
      // right down to the water, and the land must be seen from there too, or the birds on it are out of place.)
      flock.sea = [pose.eye[0] / eyeHeight, pose.eye[2] / eyeHeight, Math.max(pose.eye[1] - SEA, marsh && hunting ? 0.0005 : OVER_SEA) / eyeHeight];
      flock.seenFrom = marsh ? [(rig.near / eyeHeight) * 95, (rig.far / eyeHeight) * 95] : null;
      flock.rocks = true;
      // (Birds that were on the ground to begin with stay till they are put up.)
      flock.rests = flush || plunge ? null : rests.of(flock);
      flock.trodden = flush ? trodden : null;
      flock.restShare = free ? 1 : REST_SHARE;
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
      flock.soaring = overLand && soarers ? thermals.soarers(floorAt) : [];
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
    // Paused, and in the settings come to from there or from the flight, the
    // world stands still: only the cameras move.
    const still = !playing && (cardShown === pause || inSettings === pause || inSettings === play);
    const held = playing && !wait.hidden; // the flight waits for its land
    const dt = still || held ? 0 : real * pace;
    if (playing && !held) {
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
    // The flock flies on behind the other cards, and the falcon glides about.
    const sky = underClouds(skyAt(skyNow(), autumnIn(settings.season), springIn(settings.season), winterIn(settings.season)), cloudsNow(), windNow());
    thermals.weather(!freely() && L.land ? underClouds(skyAt(hour), L.clouds ?? 1, L.wind) : sky, autumnIn(settings.season), winterIn(settings.season));
    if (!still) {
      thermals.step(dt);
      if (plunge) flyPlunge(dt);
      else fly(dt);
      if (flush) stalk(dt);
    }
    moveCamera(dt, real);
    if (flock) {
    // A real bird of the Kind menu keeps the sky's colour: its plumage gives way to it in the dark (fs_species).
    if (settings.birdColour >= 0 && speciesOf(settings.birdColour) < 0) sky.bird = rgbFromNumber(settings.birdColour);
      sound.setWeather(sky.wind, sky.rain * (1 - winterIn(settings.season)));
      flock.still = still;
      flock.film = plunge ? wet.film : null;
      if (landReady(flock)) flock.frame(dt, sky, rig);
    }
  };

  // The air rising in the thermals, as pale streaks winding up them: each soft,
  // a wide faint stroke under a narrow one, thinning toward its ends.
  const WISP_WIDE = 0.028; // world units
  const drawWisps = (pen: CanvasRenderingContext2D, w: number, h: number, view: ReturnType<typeof pageView>) => {
    const eye = pose.eye;
    pen.lineCap = 'butt';
    for (const [points, shows] of thermals.wisps(eye)) {
      const seen = points.map((at) => onPage(at, view));
      for (let i = 1; i < seen.length; i++) {
        const a = seen[i - 1];
        const b = seen[i];
        if (!a || !b) continue;
        if (Math.max(a[0], b[0]) < 0 || Math.min(a[0], b[0]) > w || Math.max(a[1], b[1]) < 0 || Math.min(a[1], b[1]) > h) continue;
        const at = points[i];
        const off = Math.hypot(at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]);
        const taper = Math.sin(((i - 0.5) / (seen.length - 1)) * Math.PI);
        const alpha = shows * taper * smooth((off - 0.45) / 0.9);
        if (alpha < 0.02) continue;
        const wide = Math.min(Math.max((WISP_WIDE * h) / off, 2), 11) * (0.4 + 0.6 * taper);
        pen.beginPath();
        pen.moveTo(a[0], a[1]);
        pen.lineTo(b[0], b[1]);
        pen.strokeStyle = `rgba(255, 252, 244, ${(0.16 * alpha).toFixed(3)})`;
        pen.lineWidth = wide;
        pen.stroke();
        pen.strokeStyle = `rgba(255, 252, 244, ${(0.34 * alpha).toFixed(3)})`;
        pen.lineWidth = wide * 0.35;
        pen.stroke();
      }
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
      const view = pageView();
      if (wisps) drawWisps(rushPen, w, h, view);
      for (const [at, shows] of thermals.specks(eye)) {
        const p = onPage(at, view);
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
    const strength = mode() === 'overview' || !playing || cinema ? 0 : dived * Math.min(speed / (DIVE * slowed()), 1.3);
    rush.style.setProperty('--rush', strength.toFixed(3));
    sound.rush(strength);
    // Only on air that lifts it: beating its way up is heard as ever.
    sound.climb(swishes && playing && !cinema && soaring && climbRate > CLIMBS ? climbRate / CLIMB_FULL : 0);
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
    airText.textContent = onSlope ? (walled ? 'Cliff wind' : 'Slope wind') : middle ? 'Middle of the rising air' : near!.fill > 0.02 ? 'Rising air' : 'Rising air nearby';
    airFill.style.width = `${(onSlope ? Math.min(upSlope / SLOPE_FULL, 1) : near!.fill) * 100}%`;
    if (airArrow.hidden) return;
    // As seen from the camera: up is ahead.
    const [ax, , az] = pose.ahead;
    const [tx, tz] = near!.to;
    airArrow.style.transform = `rotate(${Math.atan2(tz * ax - tx * az, tx * ax + tz * az)}rad)`;
  };

  // Faint while there is room, and bright near the ceiling or the ground.
  const CLIMBS = 0.04; // world units a second, from which it counts as climbing, and sinking
  const CLIMB_FULL = 0.5; // and climbing its fastest on rising air
  let going: 'up' | 'down' | null = null;
  let gainedFrom = 0; // the height this climb began at
  const drawHeight = () => {
    heightBar.hidden = !playing || !!cinema || mode() === 'overview';
    if (heightBar.hidden) {
      going = null;
      return;
    }
    // Once climbing or sinking, it is till it has clearly stopped, so the colours don't flicker.
    const was = going;
    if (climbRate > CLIMBS) going = 'up';
    else if (climbRate < -CLIMBS) going = 'down';
    else if (Math.abs(climbRate) < CLIMBS / 2) going = null;
    if (going === 'up' && was !== 'up') gainedFrom = falcon.pos[1];
    heightBar.classList.toggle('up', going === 'up');
    heightBar.classList.toggle('down', going === 'down');
    const [x, y, z] = falcon.pos;
    const ground = floorAt(x, z);
    const up = (h: number) => `${(Math.max(0, Math.min(1, (h - floor) / (CEILING - floor))) * 100).toFixed(2)}%`;
    heightBird.style.bottom = up(y);
    if (going === 'up') {
      heightGain.style.bottom = up(gainedFrom);
      heightGain.style.top = `calc(100% - ${up(Math.max(y, gainedFrom))})`;
    }
    heightGround.style.height = up(ground);
    heightLine.style.bottom = up(ground);
    heightBar.classList.toggle('high', y > CEILING - NEAR_CEILING);
    heightBar.classList.toggle('low', y < ground + NEAR_GROUND);
    heightBar.classList.toggle('land', overLand || coast);
    heightFlock.hidden = !flockAt;
    if (!flockAt) return;
    heightFlock.style.bottom = up(flockAt[0]);
    heightFlock.style.top = `calc(100% - ${up(flockAt[1])})`;
  };

  mainMenu();

  let last = performance.now();
  const tick = (now: number) => {
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    padStep(dt);
    step(dt);
    const L = current();
    hudStars.textContent = free ? '' : starText(starsFor(L, played));
    hudCaughtText.data = learning ? `Step ${Math.min(lesson + 1, LESSONS.length)} of ${LESSONS.length}` : free ? (L.fish ? fishText(caught) : `${caught} caught`) : reachedText(L);
    barLabel.textContent = L.rule || L.fish ? 'Goal' : 'Caught';
    hudScore.textContent = learning || plunge || L.rule === 'points' ? '' : ` · ${pointsText(score)}`;
    comboLabel.textContent = combo > 0 ? `Combo ×${combo}` : 'Combo';
    comboLabel.classList.toggle('on', combo > 1);
    comboFill.style.width = `${(comboLeft / comboTime()) * 100}%`;
    comboLabel.hidden = comboMeter.hidden = !!plunge;
    hudTime.textContent = learning ? '' : clock(free ? played : left);
    hudTime.classList.toggle('short', playing && !free && left < 10);
    barFill.style.width = `${Math.min((L.rule === 'combo' ? combo : reached(L)) / L.goal, 1) * 100}%`;
    wingFill.style.width = `${(wings * 100).toFixed(1)}%`;
    wingMeter.classList.toggle('spent', tired);
    wingMeter.classList.toggle('low', !tired && wings < 0.25);
    wingMeter.classList.toggle('soaring', playing && soaring);
    wingLabel.classList.toggle('tired', tired);
    const spent = playing && spentFor > 0;
    wingLabel.textContent = spent ? SPENT_WORDS[spentWord] : 'Stamina';
    wingLabel.classList.toggle('flash', spent);
    wingMeter.classList.toggle('flash', spent);
    if (flush) {
      seenFill.style.width = `${(seen * 100).toFixed(1)}%`;
      seenLabel.classList.toggle('tired', seen > 0.7);
      const label = hidden && burstAt === Infinity ? 'Hidden' : 'Seen';
      if (seenLabel.textContent !== label) seenLabel.textContent = label;
    }
    drawAir();
    drawHeight();
    drawRush();
    if (plunge || raft) {
      // As white water is lit (vs_spray in sea.wgsl).
      const { top, horizon, light } = skyAt(skyNow(), autumnIn(settings.season), springIn(settings.season), winterIn(settings.season));
      const sun = light.strength * Math.max(light.dir[1], 0) * 0.75;
      wet.lit = [0, 1, 2].map((c) => 255 * Math.min(light.colour[c] * sun + (0.4 * top[c] + 0.6 * horizon[c]) * 0.75, 0.97)) as Vec3;
      wet.draw((at) => onPage(at), marsh ? behindReeds : undefined);
    } else {
      wet.clear();
      wetPhase = 'fly';
    }
    drawAim();
    drawFlight(dt);
    pickOutHare();
    drawFlockMarks();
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
      lock.classList.toggle('thin', falconOptions.aim === 'circle');
    }
    frame = document.hidden ? 0 : requestAnimationFrame(tick);
  };
  let frame = requestAnimationFrame(tick);
  whenDrawn(gpu, () => flock);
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
        get eye() { return pose.eye; },
        get yaw() { return yaw; },
        set yaw(a: number) { yaw = a; },
        get pitch() { return pitch; },
        set pitch(a: number) { pitch = a; },
        slopeLift,
        cliffs,
        thermals,
        onPage,
        scoreCatch,
        get cinema() { return cinema?.t ?? null; },
        get flown() { return flown; },
        get flockAt() { return flockAt; },
        floorAt,
        flush: (i = LEVELS.findIndex((L) => L.flush)) => { free = learning = false; level = i; setUp(); play(); },
        get plunge() { return plunge && { phase: plunge.phase, score: plunge.score, wings: plunge.wings, yaw: plunge.yaw, pos: plunge.pos, ...plunge.seen }; },
        get stalk() { return { at: landed && Array.from(landed.birds.slice(0, 3)), seen, hidden, burstAt, seenFrom, facing: landed?.facing, cover: flock?.updraught?.cover, eyeHeight }; },
        get playing() { return playing; },
        get lift() { const [x, y, z] = falcon.pos; return slopeLift(x, y, z); },
        get level() { return level; },
        get wings() { return wings; },
        get score() { return { score, combo, bestCombo, high, chased, below, missed }; },
        get reached() { return reached(current()); },
        get hour() { return hour; },
        get lesson() { return learning ? lesson : -1; },
        set level(n: number) { free = learning = false; level = n; brief(); },
        start() { (card.querySelector('.herd-buttons button') as HTMLButtonElement | null)?.click(); },
        // Plays on at 60 frames a second, for tuning with a bot: steer(t) is called
        // each frame, once the GPU is done with the last, so the word of the prey is as late as in play.
        async advance(seconds: number, steer?: (t: number) => void) {
          tuning = true;
          for (let k = 0; k < seconds * 60 && playing; k++) {
            steer?.(played);
            step(1 / 60);
            await gpu.device.queue.onSubmittedWorkDone();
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
  note(`shown to the player: ${text}`);
}

start().catch((err: unknown) => showMessage(err instanceof Error ? err.message : String(err)));
