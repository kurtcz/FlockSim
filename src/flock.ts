// The flock on the GPU: bird state in a storage buffer, compute passes that
// sort it into a grid and step it, and a render pass that draws it straight
// from the same buffer.

import { BIRD_SHAPE } from './bird-shape';
import { ROADS } from './roads';
import { COVER_SIDE, LIE_LANDS, LIE_SIDE, Updraught } from './updraught';
import { setRenderScale, type Gpu } from './gpu';
import { painted } from './painted';
import { Sea, SEA_SHADERS, seaHaze, seaNear } from './sea';
import { CANYON_SHADERS, Canyon } from './canyon';
import { MARSH_SHADERS, Marsh } from './marsh';
import { Stands } from './stands';
import { COAST_SHADERS, Coast } from './coast';
import commonCode from './shaders/common.wgsl?raw';
import flockCode from './shaders/flock.wgsl?raw';
import birdsCode from './shaders/birds.wgsl?raw';
import listenCode from './shaders/listen.wgsl?raw';
import { HARE_FLOATS, hareMesh } from './hare-mesh';
import speciesCode from './shaders/species.wgsl?raw';
import storedCode from './shaders/stored.wgsl?raw';
import steadyCode from './shaders/steady.wgsl?raw';
import texturedCode from './shaders/textured.wgsl?raw';
import { RAPTOR_FLOATS, raptorMesh } from './raptor-mesh';
import { RAPTORS, raptorNumber, raptorTable, type RaptorId } from './raptors';
import { BIRD_COLOURS, SPECIES, SPECIES_LODS, speciesMeshes, speciesOf } from './species-mesh';
import type { Light, SkyColours } from './sky';
import { autumnIn, springIn, winterIn } from './season';
import { flatView, type View } from './camera';
import { CANYON_KINDS, COAST_KINDS, TREE_ACROSS, TREE_COARSE, TREE_DOWN, TREE_FINE, TREE_VIEWS, treeLevels, type TreePictures } from './trees';
import { bakedFine, bakedKinds, bakedRock, bakedTrees } from './tree-baking';
import { PERCHES } from './perches';
import { Marks } from './marks';
import { FishLayer } from './fish';
import { Film, type Wetness } from './film';
import { COLONY, Colony } from './colony';
import { GROUND_SIZE, SKERRY_SIZE, type Rest } from './rests';
import { whole } from './halves';
import { Solids } from './solid';
import { Skerry } from './skerry';
import { ROCK_LAYERS, ROCK_LEVELS, ROCK_SIDE } from './rock';
import { Clouds, cloudsLayout } from './clouds';

const BIRD_BYTES = 32; // vec3f pos + f32 wing phase, vec3f vel + f32 alarm
// How long a party of birds flies before it comes down, and how long that and
// its rest take, seconds; and how many places there may be (Params in common.wgsl).
const REST_AFTER = 110;
const REST_AFTER_SEA = 25; // sooner there: the rocks are all there is to sit on, and the levels short
const REST_FOR = 55;
const LOAF_FOR = 110; // on a cliff, where nothing can come at them on foot
export const MAX_RESTS = 8;
const NOWHERE: Rest = { at: [0, 0, 0], wide: 0, perches: [], top: () => ({ y: 0, on: 0 }) };
const PARAMS_BYTES = 17456; // see Params in common.wgsl
export const MAX_OBSTACLES = 24; // as in common.wgsl
const MAX_PREDATORS = 5; // as in common.wgsl
const WARM_STEP = 1 / 30; // seconds to each step of warmUp, as a frame at 30 fps
const WARM_STEPS = 30; // steps of it to each frame
const WARM_TIME = 2; // seconds it may take at most, on a slow GPU
const PREDATOR_BYTES = 80; // see Predator in common.wgsl
const LOOK_RAYS = 20; // where its ray_x, ray_y and ahead begin, in floats
const LOOK_BYTES = 336; // 21 vec4f, see Look in birds.wgsl
const NOISE_SIDE = 512; // the ground's noise table's, as in birds.wgsl; the land's rough heights, as many again for each landscape, lie below it
const SPOTS_BYTES = 256 * 256 * 8; // a place for each plot of the lone firs (see bake_spots)
const TREE_ROWS = NOISE_SIDE * 4 + 256; // and below those the places of its trees (see bake_trees)
const ROAD_ROW = NOISE_SIDE * 3 + TREE_ROWS; // then, in one row, the roads (see road_off)
const FIELD_ROWS = 2 + NOISE_SIDE; // and last, which way the rows of each field run (see field_rows), and the trees of the hills' woods (see wood_made)
const SHADE_ROW = ROAD_ROW + 1 + FIELD_ROWS; // and then how high the hills' shadows reach (see bake_shade)
const BUSH_ROW = SHADE_ROW + NOISE_SIDE; // and how high the bushes of the hedges stand (see hedge_bushes)
const SHRUB_ROW = BUSH_ROW + NOISE_SIDE; // and where each of the shrubs round about the eye stands (see bake_shrubs)
const SHRUB_BAND = 64; // rows of those worked out at each frame
const SHRUB_MOVE = 0.9; // how far the eye goes before they are worked out again, less than the table has to spare
const SHADE_BAND = 32; // rows of those worked out at each frame
const SHADE_TURN = 0.004; // radians the sun moves before they are worked out again
// `x`, well within its range, as a 16-bit float.
function half(x: number): number {
  const size = Math.abs(x);
  if (size < 2 ** -14) return Math.round(size * 2 ** 24) | (x < 0 ? 0x8000 : 0);
  const power = Math.floor(Math.log2(size));
  // (Rounded up to the next power, it carries over into it as it should.)
  return (((power + 15) << 10) + Math.round((size / 2 ** power - 1) * 1024)) | (x < 0 ? 0x8000 : 0);
}
const CREST_BYTES = 5 * 32768 * 4; // five ranges, CREST_SAMPLES each (see range_height in birds.wgsl)
const HANDHELD = matchMedia('(pointer: coarse)').matches; // a phone or a tablet, with less memory
const FINE_WIDTH = TREE_FINE * TREE_VIEWS * TREE_ACROSS; // pixels: the fine atlas's
const TREE_HASTE = 4; // pieces of the trees' atlas sent up each frame while the loading screen hides the view, instead of one
const CLOUD_PERIOD = 3600; // seconds: the clouds' clock starts again this often (as in birds.wgsl)
// The wind in the 3D sky (SkyColours.wind, 0 to 1): at a gale, it blows
// WIND_SPEED world units a second between gusts and WIND_GUST more at their
// height; and the clouds race by CLOUD_RACE times as fast as on a still day.
const WIND_SPEED = 0.07;
const WIND_GUST = 0.09;
// How far the rain leans from upright in the wind, as the tangent of its
// angle, at RAIN_LEAN's strengths of wind, between its gusts: a breeze 9°,
// windy 19°, a gale 45°; a gust leans it further, as much more as it blows.
const RAIN_LEAN: [number, number][] = [[0, 0], [0.12, 0.1575], [0.45, 0.35], [1, 1]];
const CLOUD_RACE = 5;
// Falling snow (see vs_flake in birds.wgsl): the side of the cube of air that
// repeats, how many flakes it holds in the heaviest snow, and how many times
// as fast as WIND_SPEED says the wind carries them.
const SNOW_BOX = 1.6;
const SNOW_FLAKES = 7000;
const SNOW_BLOW = 3.5;
const WORKGROUP = 64;
const STATS_BYTES = 224; // 56 u32, see listen.wgsl
const HEIGHTS_SLOT = 24; // and HEIGHTS and HEIGHTS_REACH: as in listen.wgsl
const HEIGHTS = 24;
const HEIGHTS_REACH = 1.75;
const HEIGHTS_LEFT_OUT = 0.1; // the share of the birds above the flock's band of heights, and below it
const PREY_AT = 48; // as in listen.wgsl
const PREY_SLOT = 22; // and PREY_RANGE: as in flock.wgsl
const PREY_RANGE = 1.0;
const HEARD_BYTES = 64; // the first 16, cleared for each listen; the rest last the round (Falcon)
const LISTEN_SCALE = 256; // as in listen.wgsl
const READBACKS = 3; // buffers in flight back from the GPU; with none free a frame is not watched
const HEARD_OUT = 8; // and for hearing, at most this many: each frame is heard, so the falcon knows where its prey is
// Grid cells are at least the view radius; on very wide or tall screens, or
// in 3D with a small view radius, they grow so the grid stays within this many.
const MAX_CELLS = 1 << 16;
const MASS_WORDS = 8 * 6 * 8 * 4; // after the cells in their buffer: the masses of birds seen from afar (MASSES in flock.wgsl)
const DEPTH_FORMAT = 'depth24plus-stencil8'; // (the stencil for the birds' shadows)

// The 3D world is a box this big either side of the middle; the camera circles it.
const EXTENT_3D: [number, number, number] = [1.5, 1, 1.5];
// How far the flock's wings swing, times what is real (see species-mesh.ts).
// From below (2D) only the span shows, so they swing further there to read as a
// beat.
const WING_BEAT = 1;
const WING_BEAT_2D = 1.4;

const BIRD_VERTICES = BIRD_SHAPE.length / 4; // as in birds.wgsl
// The birds of prey as solids, as HawkVertex in birds.wgsl: one of each kind,
// one after another.
const RAPTOR_MESHES = RAPTORS.map(({ shape }, kind) => raptorMesh(shape, kind));
const RAPTOR_VERTICES = RAPTOR_MESHES.map((mesh) => mesh.length / RAPTOR_FLOATS);
const common = raptorTable(RAPTOR_VERTICES) + commonCode;
// No bird comes closer than this many of its lengths to another (the widest of
// the real birds, a swift or a gull, spans about 2.7), but in the 2D games
// (see Flock.packs).
const WING_CLEAR = 3.0;

// The Kind menu's real birds, each in its own shape (species-mesh.ts).
const SPECIES_MESHES = speciesMeshes();
const HARE = hareMesh();
// Seven vec3f a vertex, see HareIn in species.wgsl.
const HARE_LAYOUT: GPUVertexBufferLayout = {
  arrayStride: HARE_FLOATS * 4,
  attributes: Array.from({ length: HARE_FLOATS / 3 }, (_, i) => ({ shaderLocation: i, offset: i * 12, format: 'float32x3' as const })),
};
const INDIRECT_WORDS = 5; // a drawIndexedIndirect's arguments

// Birds of prey, relative to the flock: the scale of a hawk's hunt (the crowd
// it looks for, how close it strikes from; in each mode's world units; birds
// flee it as far as the fearRadius setting), how hard birds flee, how fast it chases (times the birds' top
// speed) and how big it is (times a bird, and its kind's own size). Birds flee at least FLEE_OVER_SEPARATION
// times as hard as they keep apart, so fear wins over crowding.
const FEAR_RADIUS = 0.22;
const FEAR_RADIUS_3D = 0.7;
const FLEE = 6;
const FLEE_OVER_SEPARATION = 1.5;
const HUNT_SPEED = 1.8;
const PREDATOR_SIZE = 2.0;
export const PREDATOR_SIZE_3D = 3.0; // in perspective a near bird looks as big as a far hawk

export const MODE_2D = 0;
export const MODE_3D = 1;

// World units: in 2D the screen is 2 tall and 2 * aspect wide; in 3D the
// world is the box EXTENT_3D.
export interface FlockSettings {
  mode: number; // MODE_2D or MODE_3D; changing it needs a new Flock
  count: number; // birds; changing it needs a new Flock
  viewRadius: number; // how far a bird sees its neighbours
  nearest: number; // 1: a starling follows its nearest seven, whatever the distance; 0: all it sees (see NEAREST_REACH)
  roost: number; // 1: starlings are drawn back over their roost (roost_pull in flock.wgsl)
  sight: number; // 1: stray starlings head for the greatest mass of birds they see (sight_pull)
  waver: number; // 1: a starling's flight wavers a little, now and then sharply (waver)
  arcs: number; // 1: it turns no sharper than a real one could (in_an_arc)
  copyTurns: number; // 1: it turns as those it follows turn, besides lining up with them (TURN_COPIED); 2: its turns have momentum, instead of lining up (swing)
  loose: number; // 1: in 3D, a starling keeps more room on one side than the other, and that side drifts (own_side)
  level: number; // 1: in 3D, a starling keeps to the height of those it follows, so the flock is a sheet (LEVEL_DRAW)
  separationRadius: number; // closer than this, it moves away
  separation: number;
  alignment: number;
  cohesion: number;
  minSpeed: number;
  maxSpeed: number;
  edgeMargin: number; // birds start turning back this far inside each edge
  edgeTurn: number; // and are pushed this hard at the edge itself
  birdSize: number;
  predators: number; // birds of prey hunting the flock, 0 to MAX_PREDATORS
  fearRadius: number; // birds flee a hawk, or the hunting pointer, this close
  cameraSpin: number; // degrees per second the 3D camera circles the flock; 0 holds it still
  landscape: number; // what lies round the 3D horizon: an index into LANDSCAPES
  season: number; // the season over the 3D land: an index into SEASONS (season.ts)
  clouds: number; // the 3D sky's clouds: an index into CLOUDS (sky.ts)
  wind: number; // how hard the 3D wind blows: an index into WINDS (sky.ts), 0 with the weather
  detail: number; // how much of the ground near a low eye stands in 3D: an index into DETAILS
  birdColour: number; // 0xRRGGBB, or -1 to take the colour that goes with the sky
  // Sky (read by main.ts, not by the flock)
  followClock: number; // 1: the sky follows the local time; 0: it shows `hour`
  hour: number; // 0-24
  // Sound (read by main.ts, not by the flock): volumes, 0 to 100
  birdVolume: number;
  windVolume: number;
}

// The 2D settings; a first visit opens in 3D, with defaults3d on top.
export const defaultSettings: FlockSettings = {
  mode: MODE_3D,
  count: 2_000,
  viewRadius: 0.045,
  nearest: 0,
  roost: 0,
  sight: 0,
  waver: 0,
  arcs: 0,
  copyTurns: 0,
  loose: 0,
  level: 0,
  separationRadius: 0.025,
  separation: 2.5,
  alignment: 2.5,
  cohesion: 3.44,
  minSpeed: 0.14,
  maxSpeed: 0.3,
  edgeMargin: 0.2,
  edgeTurn: 2,
  birdSize: 0.02,
  predators: 3,
  fearRadius: FEAR_RADIUS,
  cameraSpin: 3,
  landscape: 1, // Sea (LANDSCAPES)
  season: 0, // Summer
  clouds: 1, // a few
  wind: 0, // with the weather
  detail: 0, // Auto
  birdColour: -1,
  followClock: 1,
  hour: 19,
  birdVolume: 50,
  windVolume: 50,
};

// Birds spread through a volume are much sparser than on a plane, so in 3D
// they see further to keep about as many neighbours, and are drawn bigger.
const defaults3d: Partial<FlockSettings> = {
  count: 1_600,
  viewRadius: 0.09,
  separationRadius: 0.045,
  separation: 7.5,
  birdSize: 0.03,
  fearRadius: FEAR_RADIUS_3D,
};

// How far a starling looks for its nearest seven (`nearest`), in view radii:
// far enough to find them at the thin edges of a flock.
// It looks as far to tell whether it is on its own (`sight`).
const NEAREST_REACH = 2;

// The settings that each mode keeps for itself; the sky, clouds, bird colour, landscape and whom a starling follows are shared.
const SHARED_KEYS: (keyof FlockSettings)[] = ['mode', 'nearest', 'roost', 'sight', 'waver', 'arcs', 'copyTurns', 'loose', 'level', 'followClock', 'hour', 'birdColour', 'landscape', 'season', 'clouds', 'wind', 'detail'];

// How much the 3D picture draws, each step costing clearly more than the one
// before. Low: fewer pixels (LOW_SCALE), stretched over the screen; the sky
// at half size behind a low eye; fewer waves on the sea; the ground near a
// low eye flat. Medium: every pixel; the sky at 40% behind a low eye
// (SKY_SCALES); the ground near a low eye (over Hills or Mountains) in 3D.
// High: the sky larger; more waves; the ground in 3D further out, with finer
// shapes and shadows.
// Auto picks from the frame rate (see Flock.judgeDetail).
export const DETAILS = ['Auto', 'Low', 'Medium', 'High'];
const DETAIL_EASE = 2; // seconds from one detail to the next
const LOW_SCALE = 0.7; // Low draws the 3D picture at this share of the screen's pixels, across and down
// Behind a low eye, the sky (and the ground or sea under it) is drawn at this
// share of the picture's size, across and down, for Low, Medium and High:
// at full size, the ground near the eye costs High four times as much. (Low's
// half is of its smaller picture, LOW_SCALE: smaller again than Medium's.)
// Over Hills and Mountains, Medium and High go by STEADY_SCALES instead.
const SKY_SCALES = [0.4, 0.5, 0.4, 0.7];
const SKY_PIXELS = 650_000; // and of no more pixels than this, so a large window isn't slower than one of 1500 by 900
// The sea with waves (see sea.ts), from any camera: less is saved by drawing it
// smaller, and its crests want to be sharp.
const WAVE_SCALES = [0.8, 1, 0.8, 1];
const WAVE_PIXELS = [900_000, 500_000, 900_000, 1_600_000];
const COAST_PIXELS = [900_000, 500_000, 900_000, 1_200_000]; // the same at the coast, whose cliffs cost more for each pixel
const CANYON_LOW_PIXELS = 320_000; // and at the canyons at Low, whose walls cost more still (at Medium and High see STEADY_SCALES)
// The landing page's own camera, over Hills or Mountains: the land there is
// mostly far ranges, dearer to paint than the sky, so on a large or sharp
// screen it too is drawn smaller than the picture, though less so. Each: the
// share of the picture's size, across and down, and the most pixels.
const HOME_SCALES = [0.7, 0.7, 0.7, 1];
const HOME_PIXELS = [1_000_000, 650_000, 1_000_000, 1_300_000];
// At Medium and High the hills, mountains and canyons are drawn smaller still, and
// enlarged with what the frames before showed of them (see Steady): the share
// of the picture's size and the most pixels, for a low eye and the landing page's.
const STEADY_SCALES = [0.36, 0.5, 0.36, 0.55];
const STEADY_PIXELS = [420_000, 420_000, 420_000, 420_000];
const STEADY_HOME_SCALES = [0.6, 0.7, 0.6, 0.7];
const STEADY_HOME_PIXELS = [650_000, 650_000, 650_000, 850_000];
const SETTLES = 16; // frames of the whole land drawn before the loading screen lifts (see settle)
const STEADY_WAYS = 32; // frames until the small picture looks the same way again
const STEADY_FORMAT: GPUTextureFormat = 'rgb10a2unorm'; // finer than the canvas, so slow changes aren't lost
const STEADY_BYTES = 144; // see Steady in steady.wgsl
export const MODE_KEYS = (Object.keys(defaultSettings) as (keyof FlockSettings)[]).filter(
  (k) => !SHARED_KEYS.includes(k),
);

// What lies round the 3D horizon, in the order sky_toward() numbers them.
// (The coast is drawn apart, by coast.wgsl; to sky_toward() it is the sea. So are the canyon and the marsh, by canyon.wgsl and marsh.wgsl; to it they are nothing.)
export const LANDSCAPES = ['Hills', 'Sea', 'Mountains', 'City', 'None', 'Coast', 'Canyon', 'Marsh'];
const SEA = LANDSCAPES.indexOf('Sea');
const NOTHING = LANDSCAPES.indexOf('None');
const UNFINISHED = ['City'];
// The kinds of tree a land has of its own: [the place in the atlas, the kind that stands in it].
type OwnKinds = readonly (readonly [number, number])[];
const NO_KINDS: OwnKinds = [];
// The landscapes on offer: the city is still being worked on, so only dev builds show it.
// The order the menu and the L key offer them in: None, then from sea level up.
// (The indices stay as they are: they are saved in settings and the shader's.)
const LANDSCAPE_ORDER = ['None', 'Sea', 'Coast', 'Hills', 'Marsh', 'Mountains', 'Canyon', 'City'];
export const OFFERED_LANDSCAPES = LANDSCAPE_ORDER.map((name) => LANDSCAPES.indexOf(name)).filter((i) => import.meta.env.DEV || !UNFINISHED.includes(LANDSCAPES[i]));
// A landscape on offer: the one asked for, else the first.
export function offeredLandscape(i: number): number {
  return OFFERED_LANDSCAPES.includes(i) ? i : OFFERED_LANDSCAPES[0];
}

export function defaultsFor(mode: number): FlockSettings {
  return mode === MODE_3D ? { ...defaultSettings, ...defaults3d, mode } : { ...defaultSettings, mode };
}

// The settings that each kind of bird in the Kind menu sets for itself, and
// that are kept for each kind apart (on the landing page; see main.ts): how
// it flocks and how fast it flies.
export const KIND_KEYS = ['viewRadius', 'separationRadius', 'separation', 'alignment', 'cohesion', 'minSpeed', 'maxSpeed'] as const;
type KindRules = Record<(typeof KIND_KEYS)[number], number>;

// How each real bird flocks, as factors on the plain bird's defaults. The
// distances are already measured in its own lengths (personal space and
// sight grow with its size, see writeParams), so these say how many of its
// lengths apart it keeps beside a starling, not how big it is; and so are
// its speeds, in its lengths a second (a gull flies about as fast as a
// starling, but covers a fifth as many of its lengths in a second: these go
// a little way toward that, or the big birds would hardly move). A bird
// keeps at least WING_CLEAR of its lengths from the next whatever its
// personal space, so only a personal space beyond that, about twice the
// plain bird's, spreads a flock out. From field guides (RSPB, BTO, Cornell's
// All About Birds) and flocking studies (Ballerini et al. 2008 on starlings,
// Nagy et al. 2010 on pigeons, Ling et al. 2019 on jackdaws): see
// docs/birds.md.
const KIND_RULES: Record<string, Partial<KindRules>> = {
  // A murmuration: dense, every bird turning with its neighbours at once.
  Starling: { separationRadius: 0.8, alignment: 1.6, cohesion: 1.2 },
  // A wheeling flock, tight and in step.
  Pigeon: { separationRadius: 0.9, alignment: 2.2, cohesion: 1.4, minSpeed: 0.9, maxSpeed: 0.9 },
  // As the pigeon: its levels were set with those rules.
  Woodpigeon: { separationRadius: 0.9, alignment: 2.2, cohesion: 1.4, minSpeed: 0.9, maxSpeed: 0.9 },
  // Looser and less in step: a tumbling, jinking flock.
  Jackdaw: { separationRadius: 2.5, separation: 1.2, viewRadius: 1.8, alignment: 0.6, cohesion: 0.8, minSpeed: 0.6, maxSpeed: 0.75 },
  // Wide apart and straggling, on slow, steady wings.
  Rook: { separationRadius: 4.5, separation: 1.3, viewRadius: 3, alignment: 0.5, cohesion: 0.5, minSpeed: 0.5, maxSpeed: 0.6 },
  // A screaming party: fast, apart, chasing more than flocking.
  Swift: { separationRadius: 3.5, separation: 1.2, viewRadius: 2.5, alignment: 0.7, cohesion: 0.5, minSpeed: 1.2, maxSpeed: 1.4 },
  Coot: { separationRadius: 2, separation: 1, viewRadius: 2, alignment: 1, cohesion: 1, minSpeed: 1, maxSpeed: 1.2 }, // (on the water only, see raft.ts)
  'Young coot': { separationRadius: 2, separation: 1, viewRadius: 2, alignment: 1, cohesion: 1, minSpeed: 1, maxSpeed: 1.2 },
  Eider: { separationRadius: 2, separation: 1, viewRadius: 2, alignment: 1, cohesion: 1, minSpeed: 1, maxSpeed: 1.2 },
  'White-throated swift': { separationRadius: 3.5, separation: 1.2, viewRadius: 2.5, alignment: 0.7, cohesion: 0.5, minSpeed: 1.2, maxSpeed: 1.4 },
  // A small, bunched, untidy flock that flits rather than sweeps.
  Sparrow: { viewRadius: 1.3, alignment: 0.4, cohesion: 1.8, minSpeed: 0.75, maxSpeed: 0.85 },
  // The widest apart of all, wheeling slowly and loosely.
  Gull: { separationRadius: 6, separation: 1.3, viewRadius: 4, alignment: 0.5, cohesion: 0.4, minSpeed: 0.4, maxSpeed: 0.5 },
};

// A kind's own defaults for KIND_KEYS in `mode`; the plain bird (`name`
// undefined, or not a real bird) keeps the mode's.
export function kindDefaults(mode: number, name: string | undefined): KindRules {
  const base = defaultsFor(mode);
  const factors = (name && KIND_RULES[name]) || {};
  return Object.fromEntries(
    KIND_KEYS.map((k) => [k, Math.round(base[k] * (factors[k] ?? 1) * 1000) / 1000]),
  ) as KindRules;
}

// How big a kind is beside a starling: its speeds and spacing grow with it.
export function kindSize(name: string): number {
  return SPECIES_MESHES.kinds[BIRD_COLOURS.findIndex((b) => b.name === name)]?.size ?? 1;
}

// What the flock sounds like from where you are, from listen.wgsl, a frame or
// two late. The sums weigh each bird by how close it is; the others are
// averages over those weights, 0 to 1.
export interface Hearing {
  near: number; // the sum of the weights: how much flock there is to hear
  speed: number; // 0.5 at the birds' top speed
  alarm: number;
  turn: number; // how sharply they turn
  pan: number; // where the sound is across the screen, -1 left to 1 right
  flapping: number; // the share beating their wings rather than gliding
  nearest: number; // the weight of the nearest bird alone
  hawk: number; // the rush of the nearest attacking hawk, 0 when none
  hawkPan: number;
  inZone: number; // the share of the flock inside `zone`, 0 to 1 (0 with no zone)
  outside: [number, number] | null; // the middle of the birds outside it, while there are any
  // Falcon: the birds caught so far, where the last was caught (world units)
  // and when (seconds of flight, as `Flock.flown`), and when the falcon last came at a crowd too thick to pick one from.
  caught: number;
  caughtAt: [number, number];
  caughtWhen: number;
  // Falcon 3D: the best bird to catch ahead of the falcon, how far it was,
  // where, and its velocity (world units and seconds), and when that was
  // (seconds of flight, as `Flock.flown`), or null.
  prey: { distance: number; at: [number, number, number]; vel: [number, number, number]; when: number } | null;
  crowdedWhen: number;
  // Falcon 3D: between which heights most of the flock flies (world units), or null.
  heights: [number, number] | null;
  // Migration: birds lost so far, and strays taken along.
  lost: number;
  joined: number;
}

// How high (0 to 1 of the way up the counts) the bird is that has `share` of
// all of them below it, taking those in one count as spread evenly over it.
function heightOf(counts: Uint32Array, share: number): number {
  let below = counts.reduce((a, b) => a + b, 0) * share;
  for (let k = 0; k < counts.length; k++) {
    if (counts[k] > 0 && below <= counts[k]) return (k + below / counts[k]) / counts.length;
    below -= counts[k];
  }
  return 1;
}

// Migration, the side-scroller: how the player steers the flock (see run in
// common.wgsl). Off while `control` is 0.
export interface Run {
  control: number; // 0 off, RUN_SWARM, RUN_LEADER or RUN_SHAPE
  joinReach: number; // how close a bird must pass a stray to take it along
  avoid: number; // how much birds steer round obstacles themselves, of Herding's
  ground: number; // y below which a bird dies
  goal: [number, number]; // the point the flock is drawn to
  pull: [number, number]; // and how hard, along x and y
  climb: number; // RUN_SWARM: the climb (or sink, below 0) it is steered to
  climbPull: number; // and how hard
  scroll: [number, number]; // how far the far and near scenery have scrolled, of the screen's width
}
export const RUN_SWARM = 1;
export const RUN_LEADER = 2;
export const RUN_SHAPE = 3;
// The bird states carried on the wing phase (see common.wgsl).
export const WAITING_PHASE = 300;

// Birds of prey that only circle in rising air (Falcon 3D): drawn, but no part
// of the flight. Neither the flock nor the player's bird takes notice of them.
export interface Soarer {
  pos: [number, number, number];
  vel: [number, number, number];
  bank: number; // radians, positive dropping its left wing
}
export interface SoaringGroup {
  kind: RaptorId;
  size: number; // of a hunting one, 0 to 1
  birds: Soarer[]; // at most SOARERS
}
// Each group is drawn as birds of prey 1 and up, with buffers of its own:
// number 0 is the player's bird, which the shader treats apart.
const SOARING_GROUPS = 6;
export const SOARERS = MAX_PREDATORS - 1;

// The player's falcon (Falcon, and Falcon 3D): predator 0, flown from the
// page rather than by the GPU. pos and vel are x, y in 2D and x, y, z in 3D.
// It is drawn flapping in a steep climb and gliding otherwise.
export interface Falcon {
  pos: number[];
  vel: number[];
  phase: number;
  diving: boolean;
  sprinting?: boolean; // Falcon 3D: after a bird on the level
  stoop?: boolean;
  still?: number; // Falcon 3D: how far its wings are held still, 0 to 1, however steeply it climbs: going up on a dive's speed; below 0, how far it beats them sprinting or carrying a bird off
  reach: number; // how close it catches a bird, world units
  crowd: number; // the most neighbours a bird it catches may have
  cooldown: number; // seconds between catches
  fold?: number; // Falcon 3D: how far its wings are folded back for a dive, 0 to 1; below 0, spread to soar (see Predator in common.wgsl)
  bank?: number; // Falcon 3D: its roll into a turn, radians, positive dropping its left wing (see bank_into in flock.wgsl)
  caught?: number; // Falcon 3D: when it last caught a bird, on Flock.flown's clock; 0 if never
  strike?: number; // Falcon 3D: how far it has thrown its feet forward to take a bird, 0 to 1
  gripping?: boolean; // Falcon 3D: carrying a fish, its legs down, its wings beating on
  ownEyes?: boolean; // Falcon 3D: seen through its own eyes, so a bird it takes is held where they see it
  jink?: number; // Falcon 3D: how hard a lone bird it dives on breaks away (world units a second, a second)
  lock?: number[] | null; // Falcon 3D: where the bird it is diving on was last seen: it keeps its eye on that one
  aim?: number; // Falcon 3D: radians off its heading it looks for prey (Hearing.prey), at most PREY_CONE of flock.wgsl
  range?: number; // and how far away, at most PREY_RANGE
  // Falcon 3D: which birds it could get to as it flies now, besides those well below it (see on_reach in flock.wgsl)
  swoop?: number; // no higher above it than this; far below 0, none
  chase?: number; // or no further away than this, to chase on the level; 0, none
  chaseUp?: number; // and no higher than this share of their distance
}

// A bird of prey as last brought back from the GPU (see Flock.predatorAt).
export interface RaptorSighting {
  pos: [number, number, number];
  vel: [number, number, number];
  bank: number; // its roll into a turn, radians, positive dropping its left wing
  fold: number; // how far its wings are folded back for a dive, 0 to 1
  kind: RaptorId;
  caught: number; // when it last caught a bird (Falcon 3D's rivals), on Flock.flown's clock; 0 if never
}

// Where a new flock starts: all together in a disc, flying one way (2D),
// instead of spread over the sky.
export interface FlockStart {
  x: number;
  y: number;
  radius: number;
  heading: number; // radians, 0 to the right
}

// One of the groups a 3D flock starts in (Falcon 3D): all about (x, y, z), out to
// `radius` and `tall` above and below, flying one way. The birds are shared out evenly.
export interface FlockGroup {
  x: number;
  y: number;
  z: number;
  radius: number;
  tall: number;
  heading: number; // radians from x toward z
}

// The flock's pipelines: the same for every Flock on a device, so compiled
// once for the page. Their shaders are large, and a first visit, before the
// browser has them cached, can take seconds to compile them: preparePipelines
// does that in the background, so the page can show a loading screen instead
// of a black one. A Flock made without it
// compiles them itself, holding up the page while it does.
const COMPUTE_PASSES = [
  ['clear', 'cells'],
  ['count', 'birds'],
  ['scan', 'one'],
  ['scatter', 'birds'],
  ['fly', 'birds'],
  ['hunt', 'one'],
] as const;
const RENDER_PIPELINES = ['draw', 'species', 'shadow', 'hare', 'hareShadow', 'predator', 'skyBlit', 'steady', 'steadyShow', 'glare', 'rain', 'snow', 'box', 'land'] as const;
interface Pipelines {
  computeLayout: GPUBindGroupLayout;
  compute: Record<(typeof COMPUTE_PASSES)[number][0] | 'listen' | 'cull' | 'bakeNoise' | 'bakeCrests' | 'bakeLie' | 'bakeCover' | 'bakeNear' | 'bakeTrees' | 'bakeSpots' | 'bakeShade' | 'bakeShrubs', GPUComputePipeline>;
  render: Record<(typeof RENDER_PIPELINES)[number], GPURenderPipeline>;
  skies: Skies;
}
interface PipelineDescriptors {
  computeLayout: GPUBindGroupLayout;
  compute: Record<keyof Pipelines['compute'], GPUComputePipelineDescriptor>;
  render: Record<keyof Pipelines['render'], GPURenderPipelineDescriptor>;
}
const prepared = new WeakMap<GPUDevice, Pipelines>();
const preparing = new WeakMap<GPUDevice, Promise<Pipelines>>();

// The sky, with all the land and sea that it draws, is by far the longest to
// compile: on a slow PC a minute or more, in which Firefox and the whole desktop
// may stand still. So there is one for each horizon (HILLS and so on in
// birds.wgsl), compiled when a landscape that has it is first shown.
const HORIZONS = ['hills', 'sea', 'mountains', 'city', 'none', 'flat'];
const FLAT = HORIZONS.indexOf('flat'); // the 2D sky: no horizon at all
interface Skies {
  made: Map<number, GPURenderPipeline>; // by horizon; never empty
  coming: Set<number>;
  light: number; // how light the shaders have had to be (an index into LIGHTER)
  slow: boolean; // whether this computer is slow to compile (see SLOW)
}

// The horizon of a landscape, or for -1 that of the 2D sky. The coast is in the
// sea's sky; the canyon and the marsh draw all their own land.
function horizonOf(landscape: number): number {
  const land = LANDSCAPES[landscape];
  if (land === undefined) return FLAT;
  return land === 'Coast' ? SEA : land === 'Canyon' || land === 'Marsh' ? NOTHING : landscape;
}
const skyName = (horizon: number) => `sky ${HORIZONS[horizon]}`;

// Seconds the predator, one of the larger shaders, takes to compile on its own, above
// which a computer is slow. There the hills' sky, the longest of all, goes without
// the ground in relief, which more than halves it: they look as they do at Low.
const SLOW = 2.5;
const CACHED = 0.1; // seconds: sooner than this it came from the browser's cache, which tells nothing
const lightness = ({ light, slow }: Pick<Skies, 'light' | 'slow'>, horizon: number) =>
  slow && HORIZONS[horizon] === 'hills' ? Math.max(light, 1) : light;

// For the glare, which asks only whether the sun stands behind the land: compiled
// without the ground in relief, the longest part by far (see RELIEF in birds.wgsl).
const FAR_ONLY = { RELIEF: 0 };

// The far birds fade into the sky and the land drawn before them (see fogged in birds.wgsl).
const FADING: GPUBlendState = {
  color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
  alpha: { srcFactor: 'zero', dstFactor: 'one' },
};

// The drawing shaders are very large, and the drivers of some phones fail to
// compile them. Such a pipeline is then made from a lighter shader, leaving
// out the parts marked //<name> to //</name> in birds.wgsl: the ground in
// relief, then the winter mountains' standing trees, then the land but for its
// colour, then the clouds and the rain. What is marked //<painted> colours those
// trees where the relief, which otherwise does, is left out.
const LIGHTER = [[], ['relief'], ['relief', 'trees'], ['relief', 'trees', 'land'], ['relief', 'trees', 'land', 'clouds']];
// With `horizon`, for that one alone: its number takes the place of each call of
// horizon(), so that the compiler drops what the others need before it starts on
// it. (As an override constant it took up to 20 times as long on Windows.)
function drawCode(compat: boolean, without: string[], horizon = -1): string {
  let code = common + birdsCode + speciesCode + (compat ? texturedCode : storedCode);
  if (horizon >= 0) code = code.replace(/(fn )?horizon\(\)/g, (call, made) => (made ? call : String(horizon)));
  const painted = without.includes('relief') && !without.includes('trees');
  for (const part of painted ? without : ['painted', ...without]) {
    code = code.replace(new RegExp(`//<${part}>[^]*?//</${part}>`, 'g'), part === 'land' ? 'return plain_land(c, d);' : '');
  }
  // The compatibility level doesn't say which corner of a triangle a flat value is from.
  return compat ? code.replaceAll('@interpolate(flat)', '@interpolate(flat, either)') : code;
}

// A short mark of the shaders' whole text, another whenever any of it changes (FNV-1a).
export function shadersMark(): string {
  let mark = 0x811c9dc5;
  for (const code of [common, flockCode, listenCode, birdsCode, speciesCode, storedCode, texturedCode, steadyCode, ...SEA_SHADERS, ...COAST_SHADERS, ...CANYON_SHADERS, ...MARSH_SHADERS]) {
    for (let i = 0; i < code.length; i++) mark = Math.imul(mark ^ code.charCodeAt(i), 0x01000193);
  }
  return (mark >>> 0).toString(16);
}

// What each drawing pipeline is bound to: spelled out, since a lighter shader
// uses less of it than the whole one.
function drawLayouts(device: GPUDevice, compat: boolean) {
  const V = GPUShaderStage.VERTEX;
  const F = GPUShaderStage.FRAGMENT;
  const uniform = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: V | F, buffer: { type: 'uniform' } });
  const texture = (binding: number, visibility: number = F): GPUBindGroupLayoutEntry => ({ binding, visibility, texture: {} });
  const sampler = (binding: number, visibility: number = F): GPUBindGroupLayoutEntry => ({ binding, visibility, sampler: {} });
  const data = (binding: number, visibility: number = V): GPUBindGroupLayoutEntry =>
    compat
      ? { binding: binding + MIRRORED, visibility, texture: { sampleType: 'uint' } }
      : { binding, visibility, buffer: { type: 'read-only-storage' } };
  const ground = (visibility: number = F) => [
    texture(9, visibility), texture(10, visibility), sampler(11, visibility), data(16, visibility), texture(20, visibility),
    { binding: 22, visibility, texture: { viewDimension: '2d-array' as const } },
  ];
  const layout = (...entries: GPUBindGroupLayoutEntry[]) =>
    device.createPipelineLayout({ bindGroupLayouts: [device.createBindGroupLayout({ entries })] });
  // What shows the land or its sky sees the clouds in the round, too.
  const clouds = cloudsLayout(device);
  const outdoors = (...entries: GPUBindGroupLayoutEntry[]) =>
    device.createPipelineLayout({ bindGroupLayouts: [device.createBindGroupLayout({ entries }), clouds] });
  return {
    draw: outdoors(uniform(0), data(1), uniform(2), uniform(40), ...ground()),
    species: outdoors(uniform(0), data(1), uniform(2), data(13), data(14, V | F), ...ground()),
    predator: outdoors(uniform(0), data(1), uniform(2), data(3), data(6), ...ground()),
    sky: outdoors(uniform(2), ...ground(V | F)),
    skyBlit: layout(texture(7), sampler(8)),
    glare: outdoors(uniform(2), ...ground(V | F)),
    rain: layout(uniform(2)),
    snow: layout(uniform(0), uniform(2)),
    box: layout(uniform(0), uniform(2)),
    land: layout(uniform(0), uniform(2), texture(4), sampler(5)),
  };
}

// At the compatibility level, a storage buffer that the drawing shaders read,
// copied into a texture for them (see textured.wgsl).
const MIRROR_WIDE = 4096; // as in textured.wgsl
const MIRRORED = 20; // added to a buffer's binding for its texture's
class Mirror {
  readonly texture: GPUTexture;
  private readonly texels: number;

  constructor(device: GPUDevice, private readonly buffer: GPUBuffer, private readonly texelBytes: 4 | 16) {
    this.texels = buffer.size / texelBytes;
    this.texture = device.createTexture({
      size: [MIRROR_WIDE, Math.ceil(this.texels / MIRROR_WIDE)],
      format: texelBytes === 4 ? 'r32uint' : 'rgba32uint',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
  }

  copy(encoder: GPUCommandEncoder): void {
    const bytesPerRow = MIRROR_WIDE * this.texelBytes;
    const rows = Math.floor(this.texels / MIRROR_WIDE);
    const rest = this.texels % MIRROR_WIDE;
    const { buffer, texture } = this;
    if (rows) encoder.copyBufferToTexture({ buffer, bytesPerRow }, { texture }, [MIRROR_WIDE, rows]);
    if (rest) encoder.copyBufferToTexture({ buffer, offset: rows * bytesPerRow, bytesPerRow }, { texture, origin: [0, rows] }, [rest, 1]);
  }
}

// Drawn before all else, behind everything.
const BEHIND: GPUDepthStencilState = { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'always' };

// Also for the smaller picture (see skyLowTarget), which has a depth
// buffer only for this. A second pipeline without one was compiled at the
// same time, and Chrome on a Mac then compiled the shader, the longest of
// all, anew on one of the next few visits: some 15 seconds.
function skyDescriptor({ device, format, compat }: Gpu, horizon: number, without: string[]): GPURenderPipelineDescriptor {
  const module = device.createShaderModule({ code: drawCode(compat, without, horizon) });
  return {
    layout: drawLayouts(device, compat).sky,
    vertex: { module, entryPoint: 'vs_seen' },
    fragment: { module, entryPoint: 'fs_sky', targets: [{ format }] },
    primitive: { topology: 'triangle-list' },
    depthStencil: BEHIND,
  };
}

// `without`: the parts left out of the drawing shaders (see LIGHTER).
function pipelineDescriptors({ device, format, compat }: Gpu, without: string[] = []): PipelineDescriptors {
  const visibility = GPUShaderStage.COMPUTE;
  const computeLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility, buffer: { type: 'uniform' } },
      ...[1, 2, 3, 4, 5, 6, 7].map((binding) => ({ binding, visibility, buffer: { type: 'storage' as const } })),
    ],
  });
  // The compatibility level is only sure to have workgroups of up to 128 threads.
  const simulating = compat ? flockCode.replace('SCAN_THREADS: u32 = 256u', 'SCAN_THREADS: u32 = 128u') : flockCode;
  const module = device.createShaderModule({ code: common + simulating + listenCode });
  const layout = device.createPipelineLayout({ bindGroupLayouts: [computeLayout] });
  const computing = (entryPoint: string): GPUComputePipelineDescriptor => ({ layout, compute: { module, entryPoint } });
  const draw = device.createShaderModule({ code: drawCode(compat, without) });
  const layouts = drawLayouts(device, compat);
  const steady = device.createShaderModule({ code: steadyCode });
  const sky = (name: keyof typeof layouts, entryPoint: string, depthStencil?: GPUDepthStencilState): GPURenderPipelineDescriptor => ({
    layout: layouts[name],
    vertex: { module: draw, entryPoint: 'vs_sky' },
    fragment: { module: draw, entryPoint, targets: [{ format }] },
    primitive: { topology: 'triangle-list' },
    depthStencil,
  });
  const solid: GPUDepthStencilState = { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'less-equal' };
  return {
    computeLayout,
    compute: {
      clear: computing('clear'),
      count: computing('count'),
      scan: computing('scan'),
      scatter: computing('scatter'),
      fly: computing('fly'),
      hunt: computing('hunt'),
      listen: computing('listen'),
      // The real birds' levels of detail (see cull in species.wgsl).
      cull: { layout: 'auto', compute: { module: draw, entryPoint: 'cull' } },
      // The ground's noise, worked out once (see noise).
      bakeNoise: { layout: 'auto', compute: { module: draw, entryPoint: 'bake_noise' } },
      // The mountain ranges' crests, worked out once (see range_height).
      bakeCrests: { layout: 'auto', compute: { module: draw, entryPoint: 'bake_crests' } },
      // The lie of the land, for the wind up its slopes (see updraught.ts).
      bakeLie: { layout: 'auto', compute: { module: draw, entryPoint: 'bake_lie' } },
      // And what stands on the hills to hide behind.
      bakeCover: { layout: 'auto', compute: { module: draw, entryPoint: 'bake_cover' } },
      // Its height over all of its hills, roughly (see land_near).
      bakeNear: { layout: 'auto', compute: { module: draw, entryPoint: 'bake_near' } },
      // And where its trees stand (see bake_trees).
      bakeTrees: { layout: 'auto', compute: { module: draw, entryPoint: 'bake_trees' } },
      bakeSpots: { layout: 'auto', compute: { module: draw, entryPoint: 'bake_spots' } },
      // And how high the shadows of its hills reach, as the sun goes (see hill_sun).
      bakeShade: { layout: 'auto', compute: { module: draw, entryPoint: 'bake_shade' } },
      bakeShrubs: { layout: 'auto', compute: { module: draw, entryPoint: 'bake_shrubs' } },
    },
    render: {
      draw: {
        layout: layouts.draw,
        vertex: { module: draw, entryPoint: 'vs' },
        fragment: { module: draw, entryPoint: 'fs', targets: [{ format, blend: FADING }] },
        primitive: { topology: 'triangle-list' },
        depthStencil: solid,
      },
      species: {
        layout: layouts.species,
        vertex: { module: draw, entryPoint: 'vs_species' },
        fragment: { module: draw, entryPoint: 'fs_species', targets: [{ format, blend: FADING }] },
        primitive: { topology: 'triangle-list' },
        depthStencil: solid,
      },
      // The hare the eagle hunts (hare-mesh.ts), and its shadow.
      hare: {
        layout: layouts.species,
        vertex: { module: draw, entryPoint: 'vs_hare', buffers: [HARE_LAYOUT] },
        fragment: { module: draw, entryPoint: 'fs_hare', targets: [{ format, blend: FADING }] },
        primitive: { topology: 'triangle-list' },
        depthStencil: solid,
      },
      hareShadow: {
        layout: layouts.species,
        vertex: { module: draw, entryPoint: 'vs_hare_shadow', buffers: [HARE_LAYOUT] },
        fragment: { module: draw, entryPoint: 'fs_shadow', targets: [{ format, blend: FADING }] },
        primitive: { topology: 'triangle-list' },
        depthStencil: {
          format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'less-equal',
          stencilFront: { compare: 'equal', passOp: 'increment-clamp' }, stencilBack: { compare: 'equal', passOp: 'increment-clamp' },
        },
      },
      // The shadows of those on the ground, each pixel darkened once however many parts of a bird fall on it.
      shadow: {
        layout: layouts.species,
        vertex: { module: draw, entryPoint: 'vs_shadow' },
        fragment: { module: draw, entryPoint: 'fs_shadow', targets: [{ format, blend: FADING }] },
        primitive: { topology: 'triangle-list' },
        depthStencil: {
          format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'less-equal',
          stencilFront: { compare: 'equal', passOp: 'increment-clamp' }, stencilBack: { compare: 'equal', passOp: 'increment-clamp' },
        },
      },
      predator: {
        layout: layouts.predator,
        vertex: { module: draw, entryPoint: 'vs_predator' },
        fragment: { module: draw, entryPoint: 'fs_predator', targets: [{ format, blend: FADING }] },
        primitive: { topology: 'triangle-list' },
        depthStencil: solid,
      },
      skyBlit: sky('skyBlit', 'fs_sky_low', BEHIND),
      steady: {
        layout: 'auto',
        vertex: { module: steady, entryPoint: 'steady_vs' },
        fragment: { module: steady, entryPoint: 'steady_fs', targets: [{ format: STEADY_FORMAT }] },
        primitive: { topology: 'triangle-list' },
      },
      steadyShow: {
        layout: 'auto',
        vertex: { module: steady, entryPoint: 'steady_vs' },
        fragment: { module: steady, entryPoint: 'steady_show', targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
        depthStencil: BEHIND,
      },
      glare: {
        ...sky('glare', 'fs_glare', BEHIND),
        vertex: { module: draw, entryPoint: 'vs_glare', constants: FAR_ONLY },
        fragment: {
          module: draw,
          entryPoint: 'fs_glare',
          targets: [{ format, blend: { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } } }],
        },
      },
      // Rain falling past the eye (3D), over everything.
      rain: {
        ...sky('rain', 'fs_rain', BEHIND),
        fragment: {
          module: draw,
          entryPoint: 'fs_rain',
          targets: [{ format, blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } } }],
        },
      },
      // Or snow, flake by flake.
      snow: {
        layout: layouts.snow,
        vertex: { module: draw, entryPoint: 'vs_flake' },
        fragment: {
          module: draw,
          entryPoint: 'fs_flake',
          targets: [{ format, blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } } }],
        },
        depthStencil: BEHIND,
      },
      box: {
        layout: layouts.box,
        vertex: { module: draw, entryPoint: 'vs_box' },
        fragment: {
          module: draw,
          entryPoint: 'fs_box',
          targets: [
            {
              format,
              blend: {
                color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
                alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
              },
            },
          ],
        },
        primitive: { topology: 'line-list' },
        // Birds in front of an edge hide it.
        depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'less-equal' },
      },
      // The 2D sky's scenery (see setLand).
      land: sky('land', 'fs_land', BEHIND),
    },
  };
}

// The first of `tries` at pipeline `name` that the driver compiles, after it
// failed for `reason`, and how many failed before it.
async function compiled<T>(name: string, reason: unknown, tries: (() => Promise<T>)[]): Promise<{ pipeline: T; tried: number }> {
  const say = (e: unknown) => (e instanceof Error ? e.message : String(e));
  for (const [k, attempt] of tries.entries()) {
    // A mistake in the shader or its use is a mistake however often it is tried.
    if (reason instanceof GPUPipelineError && reason.reason === 'validation') break;
    console.warn(`Pipeline "${name}" failed to compile, trying again (${k + 1} of ${tries.length}): ${say(reason)}`);
    try {
      return { pipeline: await attempt(), tried: k };
    } catch (e) {
      reason = e;
    }
  }
  throw new Error(`The graphics driver of this device could not compile the shader "${name}": ${say(reason)}`);
}

// Told of the pipelines about to be compiled, and then of each that is done.
// The compiling waits until `asked` is done.
export interface Watcher {
  asked(names: string[]): Promise<void>;
  ready(name: string): void;
  starting?(name: string): Promise<void>; // told only when compiling one at a time
  slow(): boolean | undefined; // whether this computer is slow to compile, if that was found before
  judged(took: number, slow: boolean): void; // that is found: the predator took so many seconds
}

// Compiles the flock's pipelines for `gpu` in the background, with the sky of
// `landscape` only (-1 in 2D).
export function preparePipelines(gpu: Gpu, landscape: number, watcher?: Watcher): Promise<void> {
  const { device } = gpu;
  let promise = preparing.get(device);
  if (!promise) {
    const d = pipelineDescriptors(gpu);
    const computeNames = Object.keys(d.compute) as (keyof Pipelines['compute'])[];
    const renderNames = Object.keys(d.render) as (keyof Pipelines['render'])[];
    const watched = <T>(name: string, made: Promise<T>) => {
      made.then(() => watcher?.ready(name), () => {}); // a failure is dealt with below
      return made;
    };
    const started = new Map<string, Promise<GPURenderPipeline>>();
    const draws = (name: keyof Pipelines['render']) => {
      if (!started.has(name)) started.set(name, watched(name, device.createRenderPipelineAsync(d.render[name])));
      return started.get(name)!;
    };
    // Whether this computer is slow: from before, or by how long the predator takes
    // with nothing else compiling, after a small one for which the shaders are read.
    const judge = async () => {
      const known = watcher?.slow();
      if (!watcher || known !== undefined) return known ?? false;
      await Promise.allSettled([draws('box')]);
      const began = performance.now();
      const [{ status }] = await Promise.allSettled([draws('predator')]);
      const took = (performance.now() - began) / 1000;
      if (status === 'fulfilled' && took > CACHED) watcher.judged(took, took > SLOW);
      return took > SLOW;
    };
    const horizon = horizonOf(landscape);
    const skies: Skies = { made: new Map(), coming: new Set(), light: 0, slow: false };
    const skyWith = (light: number) => device.createRenderPipelineAsync(skyDescriptor(gpu, horizon, LIGHTER[light]));
    const compiling = async () => {
      skies.slow = await judge();
      return Promise.all([
        Promise.allSettled(computeNames.map((name) => watched(name, device.createComputePipelineAsync(d.compute[name])))),
        Promise.allSettled(renderNames.map(draws)),
        Promise.allSettled([watched(skyName(horizon), skyWith(lightness(skies, horizon)))]),
      ]);
    };
    const asked = watcher?.asked([...computeNames, ...renderNames, skyName(horizon)]) ?? Promise.resolve();
    promise = asked.then(compiling).then(async ([computed, rendered, [sky]]) => {
      // Those that failed are tried again, one at a time: all at once may have
      // been too much for the driver. Then, those that draw, from ever lighter shaders.
      const compute: GPUComputePipeline[] = [];
      for (const [k, name] of computeNames.entries()) {
        const got = computed[k];
        compute.push(
          got.status === 'fulfilled'
            ? got.value
            : (await compiled(name, got.reason, [() => device.createComputePipelineAsync(d.compute[name])])).pipeline,
        );
      }
      const lighter: PipelineDescriptors[] = [d];
      const render: GPURenderPipeline[] = [];
      let light = 0; // how light the shaders have had to be: what failed for one isn't tried for the next
      for (const [k, name] of renderNames.entries()) {
        const got = rendered[k];
        if (got.status === 'fulfilled') {
          render.push(got.value);
          continue;
        }
        const tries = LIGHTER.map((without, n) => () =>
          device.createRenderPipelineAsync((lighter[n] ??= pipelineDescriptors(gpu, without)).render[name]),
        );
        const { pipeline, tried } = await compiled(name, got.reason, tries.slice(light));
        render.push(pipeline);
        light += tried;
      }
      skies.light = light;
      skies.made.set(horizon, sky.status === 'fulfilled' ? sky.value : await lighterSky(gpu, skies, horizon, sky.reason));
      const made: Pipelines = {
        computeLayout: d.computeLayout,
        compute: Object.fromEntries(computeNames.map((name, k) => [name, compute[k]])) as Pipelines['compute'],
        render: Object.fromEntries(renderNames.map((name, k) => [name, render[k]])) as Pipelines['render'],
        skies,
      };
      prepared.set(device, made);
      return made;
    });
    preparing.set(device, promise);
  }
  return promise.then(() => undefined);
}

// The sky of `horizon` again, after it failed for `reason`: as it was, and then ever lighter.
async function lighterSky(gpu: Gpu, skies: Skies, horizon: number, reason: unknown): Promise<GPURenderPipeline> {
  const from = lightness(skies, horizon);
  const tries = LIGHTER.slice(from).map((without) => () => gpu.device.createRenderPipelineAsync(skyDescriptor(gpu, horizon, without)));
  const { pipeline, tried } = await compiled(skyName(horizon), reason, tries);
  if (tried) skies.light = from + tried;
  return pipeline;
}

// Compiles the sky of `horizon` too, unless it is there or on its way: once the
// page has drawn its loading screen over the view.
function bringSky(gpu: Gpu, skies: Skies, horizon: number): void {
  const { made, coming } = skies;
  if (made.has(horizon) || coming.has(horizon)) return;
  coming.add(horizon);
  void painted()
    .then(() => gpu.device.createRenderPipelineAsync(skyDescriptor(gpu, horizon, LIGHTER[lightness(skies, horizon)])))
    .catch((e) => lighterSky(gpu, skies, horizon, e))
    .catch((e) => {
      console.warn(e);
      return [...made.values()][0]; // another's, rather than wait for ever
    })
    .then((sky) => {
      made.set(horizon, sky);
      coming.delete(horizon);
    });
}

// As preparePipelines, for a driver that failed at that: only the lightest
// shaders, one at a time. Should some fail still, the error says which. For
// diagnostics (diag.ts), the full shaders one at a time too.
export async function preparePlainly(gpu: Gpu, landscape: number, watcher?: Watcher, light = true): Promise<void> {
  const { device } = gpu;
  const d = pipelineDescriptors(gpu, light ? LIGHTER[LIGHTER.length - 1] : []);
  const horizon = horizonOf(landscape);
  await watcher?.asked([...Object.keys(d.compute), ...Object.keys(d.render), skyName(horizon)]);
  const times: Record<string, number> = {}; // seconds
  const failed: string[] = [];
  let why = '';
  void device.lost.then((info) => (why += ` The device was lost: ${info.message || info.reason}.`));
  const each = async <D, T>(descriptors: Record<string, D>, make: (descriptor: D) => Promise<T>) => {
    const made: Record<string, T> = {};
    for (const [name, descriptor] of Object.entries(descriptors)) {
      try {
        await watcher?.starting?.(name);
        const began = performance.now();
        made[name] = await make(descriptor);
        times[name] = (performance.now() - began) / 1000;
        watcher?.ready(name);
      } catch (e) {
        failed.push(name);
        if (failed.length === 1) why = (e instanceof Error ? e.message : String(e)) + why;
      }
    }
    return made;
  };
  const compute = await each(d.compute, (c) => device.createComputePipelineAsync(c));
  const render = await each(d.render, (r) => device.createRenderPipelineAsync(r));
  const skies: Skies = { made: new Map(), coming: new Set(), light: light ? LIGHTER.length - 1 : 0, slow: false };
  if (!light) {
    const took = times.predator ?? 0;
    skies.slow = watcher?.slow() ?? took > SLOW;
    if (watcher?.slow() === undefined && took > CACHED) watcher?.judged(took, skies.slow);
  }
  // Last, as what is found of the others decides which.
  const last = { [skyName(horizon)]: skyDescriptor(gpu, horizon, LIGHTER[lightness(skies, horizon)]) };
  const sky = await each(last, (r) => device.createRenderPipelineAsync(r));
  for (const pipeline of Object.values(sky)) skies.made.set(horizon, pipeline);
  if (failed.length) {
    const worked = [...Object.keys(compute), ...Object.keys(render), ...Object.keys(sky)];
    const draws: Record<string, GPURenderPipelineDescriptor> = { ...d.render, ...last };
    // Which half of the first that failed to draw is at fault: its vertices alone, with no pixels.
    const name = failed.find((n) => n in draws);
    const vertices =
      name &&
      (await device.createRenderPipelineAsync({ ...draws[name], fragment: undefined }).then(
        () => ` The vertex half of ${name} compiles alone.`,
        () => ` The vertex half of ${name} fails alone too.`,
      ));
    throw new Error(
      `The graphics driver of this device could not compile these shaders: ${failed.join(', ')}. ` +
        `It could compile: ${worked.join(', ') || 'none'}. Graphics chip: ${gpu.chip}${gpu.compat ? ' (compatibility level)' : ''}.${vertices ?? ''} ${why}`,
    );
  }
  prepared.set(device, { computeLayout: d.computeLayout, compute, render, skies } as Pipelines);
}

// The pipelines for `gpu`: as prepared, or compiled now if they were not.
function pipelinesFor(gpu: Gpu, landscape: number): Pipelines {
  const { device } = gpu;
  let made = prepared.get(device);
  if (!made) {
    const d = pipelineDescriptors(gpu);
    const compute = Object.fromEntries(Object.entries(d.compute).map(([name, desc]) => [name, device.createComputePipeline(desc)]));
    const render = Object.fromEntries(Object.entries(d.render).map(([name, desc]) => [name, device.createRenderPipeline(desc)]));
    const horizon = horizonOf(landscape);
    const sky = device.createRenderPipeline(skyDescriptor(gpu, horizon, []));
    made = { computeLayout: d.computeLayout, compute, render, skies: { made: new Map([[horizon, sky]]), coming: new Set(), light: 0, slow: false } } as Pipelines;
    prepared.set(device, made);
  }
  return made;
}

// Auto trying a lowered detail again (see Flock.judgeDetail), in judgements of
// two seconds each: the first wait, the longest, and how long one is on trial.
const RETRY_FIRST = 10;
const RETRY_LAST = 160;
const RETRY_TRIAL = 15;

// The nth of a row of numbers from 0 to 1 that never crowd (Halton's, in `base`).
function halton(n: number, base: number): number {
  let sum = 0;
  for (let share = 1 / base; n > 0; share /= base, n = Math.floor(n / base)) sum += (n % base) * share;
  return sum;
}

// The sky drawn smaller than the canvas (see skyLowTarget).
interface SmallSky {
  texture: GPUTexture;
  depth: GPUTexture;
  group: GPUBindGroup;
}

// The land drawn small, enlarged with what the frames before showed of it (see
// steady.wgsl): two pictures the size of the canvas, the last one and the next.
interface Steady {
  pictures: GPUTexture[];
  joins: GPUBindGroup[]; // into each picture, from the other one and the small one
  shows: GPUBindGroup[];
  small: GPUTexture; // what `joins` read
  aside: number[]; // how far to one side it looked in this frame
  at: number; // the picture last drawn into
  land: string; // what it shows: another land or season starts anew
  view: number[] | null; // from where, as in Steady of steady.wgsl
}

// The fine trees of a flock that is gone, for the next: a new flight makes a new flock.
let keptTrees: { device: GPUDevice; atlas: GPUTexture[]; bare: boolean; own: OwnKinds } | null = null;

export class Flock {
  readonly count: number;
  readonly is3d: boolean;
  private readonly buffers: GPUBuffer[];
  private readonly params: GPUBuffer;
  private readonly paramData = new ArrayBuffer(PARAMS_BYTES);
  private readonly computeGroup: GPUBindGroup;
  private readonly passes: { pipeline: GPUComputePipeline; size: 'birds' | 'cells' | 'one' }[];
  private readonly drawPipeline: GPURenderPipeline;
  private drawGroup!: GPUBindGroup;
  private readonly skies: Skies;
  private skyGroup!: GPUBindGroup;
  // While the eye flies low, the 3D sky drawn smaller (SKY_SCALES) and spread over the canvas (see fs_sky_low).
  private readonly skyBlitPipeline: GPURenderPipeline;
  private readonly skySampler: GPUSampler;
  private skyLow?: SmallSky;
  private readonly steadyPipeline: GPURenderPipeline;
  private readonly steadyShowPipeline: GPURenderPipeline;
  private readonly steadyData: GPUBuffer;
  private steady?: Steady;
  private steadyTurn = 0;
  private readonly glarePipeline: GPURenderPipeline; // looking into the sun (3D)
  private glareGroup!: GPUBindGroup;
  private readonly clouds: Clouds; // in the round (see cloudsRound)
  private cloudy = 0; // how far they are shown
  private landSeen: GPUTexture | null = null; // the last frame's small picture, if it notes where it is sky
  private raining = 0; // how hard it rains (3D), as last written to the look
  private readonly rainPipeline: GPURenderPipeline; // rain falling (3D)
  private readonly rainGroup: GPUBindGroup;
  private readonly snowPipeline: GPURenderPipeline; // snow falling (3D)
  private readonly snowGroup: GPUBindGroup;
  private eyeMoves: [number, number, number] = [0, 0, 0]; // how fast the eye moves (3D)
  private readonly boxPipeline: GPURenderPipeline;
  private readonly boxGroup: GPUBindGroup;
  private showBox = false;
  private readonly look: GPUBuffer;
  private readonly lookData = new Float32Array(LOOK_BYTES / 4);
  // The detail the ground is drawn with, 1 to 3 (DETAILS). Under Auto, what
  // the GPU can draw in time, judged every couple of seconds while the eye is
  // low over Hills or Mountains. A level view, half of it sky, can be the
  // slowest of all, low among the hills: it can lower the detail. It can also
  // be cheap, so only a view that the ground fills most of can raise it. One
  // of hardly anything but sky says nothing.
  private level = 2;
  // The same easing from one to the next, for the shader: the ground in 3D
  // spreads out from the eye or draws in, and its trees do not come or go at once.
  private eased = 2;
  private autoLevel = 2;
  private judgedAt = 0; // 0 while not judging
  private judgedFrames = 0;
  private judgedGround = 1; // the least of the view that the ground filled since the last judgement
  private groundShare = 0; // how much of the view the ground fills, 0 to 1 (see writeLook)
  private slow = 0; // judgements in a row that found it too slow
  private readonly spent = [NaN, NaN, NaN, NaN]; // GPU ms a frame took at each level, last judged
  private spentSize = ''; // the canvas size those were judged at
  // What a hard view made too slow may do well in an easier one. So a detail
  // that was lowered is tried again after RETRY_FIRST easy judgements, and
  // after twice as many each time it soon proves too slow again.
  private highest = 2; // the finest detail Auto has drawn: none finer is tried this way
  private easy = 0; // easy judgements since the detail last changed
  private retryAfter = RETRY_FIRST;
  private trial = 0; // judgements left in which a detail tried again is still on trial
  private readonly gpuTimes: number[] = []; // GPU ms of frames since the last judgement
  private readonly timer?: { set: GPUQuerySet; resolve: GPUBuffer; free: GPUBuffer[] };

  // The detail being drawn (1 Low, 2 Medium, 3 High), for the panel.
  get detailLevel(): number {
    return this.level;
  }

  private judgeDetail(lowEye: boolean): void {
    if (this.settings.detail > 0) {
      this.level = this.settings.detail;
      this.judgedAt = 0;
      return;
    }
    this.level = this.autoLevel;
    // (Nor behind the loading screen: the frames held up there would have the land open at Low, and fill in later.)
    if (this.unseen || !lowEye || !this.hilly || this.groundShare < 0.2) {
      this.judgedAt = 0;
      return;
    }
    const judged = this.measured();
    if (!judged) return;
    const { ms, tooSlow } = judged;
    const mostlyGround = judged.ground >= 0.5;
    const size = `${this.gpu.canvas.clientWidth}x${this.gpu.canvas.clientHeight}`; // (not the pixels drawn, which Low lessens)
    if (size !== this.spentSize) {
      this.spent.fill(NaN); // a new size costs anew
      this.spentSize = size;
      this.easy = this.trial = 0;
      this.retryAfter = RETRY_FIRST;
    }
    const level = this.autoLevel;
    if (!Number.isNaN(ms) && (mostlyGround || tooSlow)) this.spent[level] = ms;
    this.slow = tooSlow ? this.slow + 1 : 0;
    if (this.slow >= 2 && level > 1) {
      if (this.trial > 0) this.retryAfter = Math.min(this.retryAfter * 2, RETRY_LAST);
      this.slow = this.easy = this.trial = 0;
      this.autoLevel--;
    } else if (!tooSlow && mostlyGround && level < 3) {
      // Up only where the next detail is sure to keep up: as timed before,
      // or as this one, times what the next costs more (about).
      const known = this.spent[level + 1];
      const guess = Number.isNaN(known) ? ms * (level === 1 ? 2.5 : 6) : known;
      if (ms < 12) this.easy++; // untimed (no GPU timestamps), it stays put
      const retry = level < this.highest && this.easy >= this.retryAfter;
      if (guess < 12 || retry) {
        this.autoLevel++;
        this.easy = 0;
        this.trial = retry ? RETRY_TRIAL + 1 : 0;
      }
    }
    // Held out: the next time it is lowered, it need not wait so long.
    if (this.trial > 0 && --this.trial === 0) this.retryAfter = RETRY_FIRST;
    this.highest = Math.max(this.highest, this.autoLevel);
    this.level = this.autoLevel;
  }

  // How the last couple of seconds went, once they are over: the GPU's ms for a
  // frame, NaN if it can't be timed, the ms from frame to frame, whether that is
  // too slow, and the least of the view that the ground filled.
  private measured(): { ms: number; between: number; tooSlow: boolean; ground: number } | null {
    const now = performance.now();
    if (!this.judgedAt) {
      this.judgedAt = now;
      this.judgedFrames = 0;
      this.judgedGround = this.groundShare;
      this.gpuTimes.length = 0;
      return null;
    }
    this.judgedFrames++;
    this.judgedGround = Math.min(this.judgedGround, this.groundShare);
    const span = now - this.judgedAt;
    if (span < 2000) return null;
    const between = span / this.judgedFrames;
    const times = this.gpuTimes.splice(0).sort((a, b) => a - b);
    this.judgedAt = now;
    this.judgedFrames = 0;
    const ground = this.judgedGround;
    this.judgedGround = this.groundShare;
    if (span > 4000) return null; // the page was hidden, or stalled: not a fair test
    // (The median: the odd flock streaming past close by costs a moment, whatever the detail.)
    const ms = times.length >= 5 ? times[times.length >> 1] : NaN;
    return { ms, between, tooSlow: Number.isNaN(ms) ? between > 1000 / 45 : ms > 18, ground };
  }

  // The sea has waves at every detail. Where they are too slow, Auto first goes
  // down to Low; and if they still are at Low, chosen or come to, the flat sea of
  // birds.wgsl takes their place, but only if that is any faster: else it is
  // something other than the waves that takes the time, and they come back.
  private flatSea = false;
  private wavesKept = false; // the flat sea was tried, and no faster
  private wavesTook = 0; // ms a frame took with waves, while the flat sea is on trial
  private seaFor = ''; // the canvas size and the detail chosen that all this was found at

  private judgeSea(): void {
    const chosen = this.settings.detail;
    const at = `${this.gpu.canvas.clientWidth}x${this.gpu.canvas.clientHeight} ${chosen}`;
    if (at !== this.seaFor) {
      this.seaFor = at;
      this.flatSea = this.wavesKept = false;
      this.wavesTook = this.slow = this.judgedAt = 0;
    }
    this.level = chosen || this.autoLevel;
    if (this.unseen || (this.flatSea ? !this.wavesTook : !this.waves?.whole || chosen > 1)) {
      this.judgedAt = 0;
      return;
    }
    const judged = this.measured();
    if (!judged) return;
    const { ms, between, tooSlow } = judged;
    const took = Number.isNaN(ms) ? between : ms;
    if (this.flatSea) {
      if (took > this.wavesTook * 0.9) {
        this.flatSea = false;
        this.wavesKept = true;
      }
      this.wavesTook = this.judgedAt = 0;
      return;
    }
    this.slow = tooSlow ? this.slow + 1 : 0;
    if (this.slow >= 2) {
      this.slow = this.judgedAt = 0;
      if (this.level > 1) {
        this.autoLevel--;
      } else if (!this.wavesKept) {
        this.flatSea = true;
        this.wavesTook = took;
      }
    } else if (!chosen && this.level === 1 && ms * 2.5 < 12) {
      this.autoLevel = 2; // (lowered over land, or in a harder view)
      this.judgedAt = 0;
    }
    this.level = chosen || this.autoLevel;
  }

  // Whether the land drawn is the sea, on a device that can have waves on it.
  private get atSea(): boolean {
    return this.is3d && !this.gpu.compat && LANDSCAPES[this.settings.landscape] === 'Sea';
  }

  private cells = 0;
  private time = 0;
  still = false; // paused: the birds are drawn where they are
  private depth?: GPUTexture;
  private readonly predatorPipeline: GPURenderPipeline;
  // The Kind menu's real birds: which is drawn (of SPECIES, or -1 for the
  // plain bird), their shapes, and the birds sorted by how near (see cull).
  private kind = -1;
  private readonly speciesPipeline: GPURenderPipeline;
  private readonly shadowPipeline: GPURenderPipeline;
  private speciesGroup!: GPUBindGroup;
  private nestingGroup!: GPUBindGroup;
  private readonly nestingCull: GPUBindGroup;
  private readonly nestingBirds: GPUBuffer;
  private readonly colony = new Colony();
  private readonly nestingParams: GPUBuffer;
  private readonly nestingDraws: GPUBuffer;
  private readonly nestingData = new Uint32Array((SPECIES_LODS + 1) * INDIRECT_WORDS);
  private readonly cullPipeline: GPUComputePipeline;
  private readonly shadePipeline: GPUComputePipeline;
  private readonly shrubTable: GPUBuffer;
  private readonly shrubPipeline: GPUComputePipeline;
  private readonly shrubGroup: GPUBindGroup;
  private shrubsOf: [number, number, number] = [0, 0, -1]; // where the eye was, and over which land, when they were last worked out
  private shrubRow = NOISE_SIDE; // the next of their rows to work out
  private shrubRows = 0; // and how many at this frame
  private readonly shadeGroup: GPUBindGroup;
  private readonly shadeBand: GPUBuffer;
  private shadeRow = NOISE_SIDE; // the next of the hills' shadows to work out; NOISE_SIDE, none
  private shadeOf = [0, 0, 0, -1]; // the sun and the landscape they are for
  private shadeIn = -1; // the landscape they are all there for
  private readonly cullGroup: GPUBindGroup;
  private readonly speciesIndices: GPUBuffer;
  private readonly harePipeline: GPURenderPipeline;
  private readonly hareShadowPipeline: GPURenderPipeline;
  private readonly hareVertices: GPUBuffer;
  private readonly hareIndices: GPUBuffer;
  private readonly lodDraws: GPUBuffer;
  private readonly lodData = new Uint32Array((SPECIES_LODS + 1) * INDIRECT_WORDS); // and the shadows'
  private predatorGroup!: GPUBindGroup;
  private readonly stats: GPUBuffer;
  private readonly listenPipeline: GPUComputePipeline;
  private readonly readbacks: GPUBuffer[] = [];
  private destroyed = false;
  // While set, each frame also works out what the flock sounds like and hands
  // it here once it is back from the GPU (see Hearing).
  onHear: ((hearing: Hearing) => void) | null = null;
  // In 2D, the pointer while the mouse button is held (world units), which the
  // birds flee like a predator; null otherwise.
  cursor: [number, number] | null = null;
  // How strongly the pointer (in 2D) frightens the birds, 0 to 1.
  cursorStrength = 1;
  // In 2D, a circle (x, y, radius in world units) whose share of the flock
  // is counted, for Herding; null otherwise.
  zone: [number, number, number] | null = null;
  // How firmly the ring turns birds in it back from its rim, 0 to 1.
  roost = 1;
  // Things in the 2D sky that birds fly round (Herding), up to MAX_OBSTACLES.
  obstacles: Obstacle[] = [];
  // The wind in the 2D sky (Herding), world units a second, and how far the air has moved in all.
  wind: [number, number] = [0, 0];
  private aired: [number, number] = [0, 0];
  // The 3D wind: the way it blows (radians, about up), veering slowly, and
  // where its gusts are up to.
  windWay = Math.random() * Math.PI * 2;
  veer = 0; // how far the wind has swung from that (radians); the sea's waves keep to windWay
  private waves?: Sea; // (see wavy)
  private coastal?: Coast; // (see coast)
  private canyons?: Canyon; // (see drawnApart)
  private marshes?: Marsh;
  private gustClock = Math.random() * 100;
  // The clouds' clock (seconds), run faster in a wind, and when it last moved on.
  private cloudClock = (performance.now() / 1000) % CLOUD_PERIOD;
  private cloudAt = performance.now();
  // The player's falcon (Falcon), written into predator 0 each frame; null leaves predator 0 to the GPU.
  falcon: Falcon | null = null;
  // Falcon 3D: the hawks that circle in each column of rising air.
  soaring: SoaringGroup[] = [];
  private readonly soarParams: GPUBuffer[] = [];
  private readonly soarBirds: GPUBuffer[] = [];
  private soarGroups: GPUBindGroup[] = [];
  // Falcon 3D: seen through its own eyes, so predator 0 is not drawn.
  hideFalcon = false;
  // The landing page: the bird of prey seen through its own eyes, which is not drawn; -1 for none.
  hideRaptor = -1;
  // The kind of the player's bird (predator 0, when `falcon` is set).
  playerKind: RaptorId = 'hawk';

  // Makes every bird of prey but the player's one kind (Falcon 3D's rivals);
  // otherwise they are of each kind by turns.
  rivalsAre(id: RaptorId): void {
    const kind = new Uint32Array([raptorNumber(id)]);
    for (let k = 1; k < MAX_PREDATORS; k++) this.gpu.device.queue.writeBuffer(this.predatorBuffer, k * PREDATOR_BYTES + 18 * 4, kind);
  }
  // Falcon 3D: birds seen against the sea are drawn pale, to stand out from it.
  paleOverSea = false;
  // The bird size at which personal space is as set: a bird twice as big
  // keeps twice as far from the next. Each game sets its own sizes and
  // spacing, so by default it is the size the flock begins with; the landing
  // page sets it to its mode's default, so the Bird size slider carries
  // personal space with it.
  sizeReference: number;
  // On the landing page, in 3D, a flock of bigger birds has a bigger world
  // to fly in (see worldScale); the games keep theirs as it is.
  growsWorld = false;
  // Falcon 3D, a hunt for a hare: above 0, the one bird is a quarry,
  // drawn as a hare (hare-mesh.ts) this long, in units of the eagle's shape.
  quarry = 0;
  // A raft of eiders: the share of them that are drakes, 0 to 1.
  drakes = 0;
  // In 3D, above 0, the flock flies in a circle of this radius about the
  // middle instead of the box, no taller: Falcon 3D gives its flocks more
  // room, and they and the falcon share its shape.
  round = 0;
  // In 3D, where tired birds come down to rest a while (see rests.ts): none, if
  // empty, and any on the ground go up; null leaves those on the ground be.
  rests: Rest[] | null = [];
  restShare = 1; // of the parties, whose turn it is, how many do
  // Whether the rocks in the open sea are drawn (skerry.ts): only where the sea
  // is seen from the eye's true place over it (see `sea`).
  rocks = false;
  private skerry: Skerry | null = null;
  // Where a game has put them on the ground itself, instead of `rests`. In
  // winter, birds leave tracks in the snow at either (marks.ts).
  trodden: Rest[] | null = null;
  private marks: Marks | null = null;
  private fishLayer: FishLayer | null = null;
  film: Wetness | null = null; // water on the camera's glass (see film.ts)
  private filmLayer: Film | null = null;
  private stands?: Stands;
  seenFrom: [near: number, far: number] | null = null; // how near and far the camera sees birds, metres, for those behind the marsh's reeds
  fish: Float32Array | null = null; // what shows on the lake to a fish hunter (plunge.ts)
  private eyeAt: number[] = [0, 0, 0]; // the camera's, as last drawn
  // The 2D games: the flock flies just as the game sets it, whatever the kind
  // of bird. Its birds pack as close as their personal space lets them, wings
  // overlapping, and every kind is a starling's size, as fast and as close
  // together. The games' gaps, rings and catches are tuned to such a flock.
  packs = false;
  private world = 0; // worldScale, eased toward the bird's size; 0 until the first frame
  // In 3D, where the eye is over the sea: x and z, and its height over the
  // water, all in heights of the eye as the landing page first looks (see
  // sea in birds.wgsl). The landing page keeps it still; Falcon 3D flies over it.
  sea: [number, number, number] = [0, 0, 1];
  // Falcon 3D over land: a cumulus atop each thermal, as Look's cumulus_base
  // and cumulus (in eye heights, like sea): their bases' height and how
  // many, then each one's x, z, width and how far it has grown. Empty, none.
  cumulus = new Float32Array(24);
  // Migration, while set.
  run: Run | null = null;
  private readonly birdBuffer: GPUBuffer;
  private readonly predatorBuffer: GPUBuffer;
  private readonly falconData = new ArrayBuffer(PREDATOR_BYTES);
  // While set, each frame also brings the birds of prey back from the GPU,
  // for the landing page's cameras that follow them, and the feathers of what
  // Falcon 3D's rivals catch (see predatorAt).
  watchPredators = false;
  private readonly predatorReadbacks: GPUBuffer[] = [];
  private watched: { time: number; f: Float32Array; u: Uint32Array } | null = null;
  // How many birds of prey are flying.
  get predatorCount(): number {
    return this.predators();
  }
  // Where bird of prey k is `ahead` seconds after the last frame: as last
  // brought back from the GPU, carried on at its velocity to then. Null
  // until one has been brought back, or if there is no such bird.
  predatorAt(k: number, ahead = 0): RaptorSighting | null {
    if (!this.watched || k < 0 || k >= this.predators()) return null;
    const { f, u } = this.watched;
    const o = (k * PREDATOR_BYTES) / 4;
    const t = this.time + ahead - this.watched.time;
    const vel: [number, number, number] = [f[o + 4], f[o + 5], f[o + 6]];
    return {
      pos: [f[o] + vel[0] * t, f[o + 1] + vel[1] * t, f[o + 2] + vel[2] * t],
      vel,
      bank: f[o + 16],
      fold: Math.max(f[o + 17], 0), // (below 0 it soars)
      kind: (RAPTORS[u[o + 18]] ?? RAPTORS[0]).id,
      caught: f[o + 19],
    };
  }
  // Seconds of flight so far: the clock the GPU's catches are timed by.
  get flown(): number {
    return this.time;
  }
  // Scenery along the bottom of the 2D sky (Herding): masks, see setLand.
  private land: { texture: GPUTexture; group: GPUBindGroup } | null = null;
  private readonly landPipeline: GPURenderPipeline;
  // The lone trees as they stand near the eye: pictures of them from all round (trees.ts).
  private readonly noise: GPUTexture;
  private rock: GPUTexture; // smooth until it is baked (see loadRock)
  private treeLook: GPUTexture;
  private treeMore: GPUTexture;
  private readonly showTrees: () => void; // has all that draws look at them
  // The atlas still to go up, a piece each frame, and the textures it goes into first.
  private treeUploads: (() => void)[] = [];
  private treeStaging: GPUTexture[] = [];
  private treesBare: boolean | null = null; // which atlas is in place, or on its way (see loadTrees)
  private treesHere: boolean | null = null; // whether those in place are bare
  private seasonShown = -1; // the season the land is in (see turnSeason)
  private treesIn = false; // an atlas is in place, or none will come
  private treesOwn: OwnKinds = NO_KINDS; // the kinds of the coast's or the canyon's own that stand in others' places in it, or are on their way
  private fineBake: AbortController | null = null; // stops the baking of the fine atlas
  private treesComing = false; // an atlas is being baked, or going up
  private rockIn = false; // the rock is baked, or won't be
  private treesSwap = false; // they, or those they stood in for, are being baked
  private treesFine = false; // the fine one is in place, or on its way, or failed
  private awaitsClouds = false; // the clouds in the round are wanted, and still to come
  private settledAs = -1; // the landscape that has been drawn whole (see settle)
  private settlingAs = -1; // the one that is getting there
  private settling = 0; // and the frames of all of it drawn so far
  unseen = false; // the loading screen still hides the view (see whenDrawn): frames may be held up

  // `settings` is read every frame, so changes to it apply live (except count).
  constructor(
    private readonly gpu: Gpu,
    readonly settings: FlockSettings,
    start?: FlockStart | FlockGroup[],
  ) {
    const { device } = gpu;
    const requested = Math.round(settings.count);
    const count = (this.count = Number.isFinite(requested) && requested >= 1 ? requested : defaultSettings.count);
    this.is3d = settings.mode === MODE_3D;
    this.sizeReference = settings.birdSize;

    const storage = (size: number) =>
      device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
    this.params = device.createBuffer({
      size: PARAMS_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const birds = storage(count * BIRD_BYTES);
    const sorted = storage(count * BIRD_BYTES);
    const cellCount = storage((MAX_CELLS + MASS_WORDS) * 4);
    const cellStart = storage(MAX_CELLS * 4);
    const slots = storage(count * 16); // and how each bird turns
    const predators = device.createBuffer({
      size: MAX_PREDATORS * PREDATOR_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    this.clouds = new Clouds(device);
    this.look = device.createBuffer({ size: LOOK_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    if (device.features.has('timestamp-query')) {
      this.timer = {
        set: device.createQuerySet({ type: 'timestamp', count: 2 }),
        resolve: device.createBuffer({ size: 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC }),
        free: Array.from({ length: 3 }, () => device.createBuffer({ size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })),
      };
    }
    this.stats = device.createBuffer({
      size: STATS_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    for (let k = 0; k < READBACKS; k++) {
      this.readbacks.push(device.createBuffer({ size: STATS_BYTES, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }));
    }
    this.predatorBuffer = predators;
    this.birdBuffer = birds;
    for (let k = 0; k < SOARING_GROUPS; k++) {
      this.soarParams.push(device.createBuffer({ size: PARAMS_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }));
      this.soarBirds.push(device.createBuffer({ size: MAX_PREDATORS * PREDATOR_BYTES, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST }));
    }
    this.buffers = [this.params, this.look, birds, sorted, cellCount, cellStart, slots, predators, this.stats, ...this.soarParams, ...this.soarBirds];
    device.queue.writeBuffer(birds, 0, randomBirds(count, this.extent(), this.settings, start, this.round > 0));
    device.queue.writeBuffer(predators, 0, randomPredators(this.extent()));

    // A buffer as the drawing shaders read it: itself or, at the compatibility
    // level, its copy in a texture, kept up to date in frame() if it changes.
    const mirrors = new Map<GPUBuffer, Mirror>();
    const seen = (binding: number, buffer: GPUBuffer, texelBytes: 4 | 16 = 16): GPUBindGroupEntry => {
      if (!gpu.compat) return { binding, resource: { buffer } };
      let mirror = mirrors.get(buffer);
      if (!mirror) {
        mirror = new Mirror(device, buffer, texelBytes);
        mirrors.set(buffer, mirror);
        this.mirrors.push(mirror);
      }
      return { binding: binding + MIRRORED, resource: mirror.texture.createView() };
    };

    const pipelines = pipelinesFor(gpu, this.is3d ? settings.landscape : -1);
    this.landPipeline = pipelines.render.land;
    this.computeGroup = device.createBindGroup({
      layout: pipelines.computeLayout,
      entries: [this.params, birds, sorted, cellCount, cellStart, slots, predators, this.stats].map((buffer, binding) => ({
        binding,
        resource: { buffer },
      })),
    });
    this.passes = COMPUTE_PASSES.map(([name, size]) => ({ pipeline: pipelines.compute[name], size }));
    this.listenPipeline = pipelines.compute.listen;

    // Empty, so without trees, until the atlas is baked.
    // (Or there at once, from the flock before.)
    const kept = keptTrees;
    keptTrees = null;
    if (kept && kept.device === device && this.is3d && kept.bare === winterIn(settings.season) > 0.5) {
      [this.treeLook, this.treeMore] = kept.atlas;
      this.treesBare = this.treesHere = kept.bare;
      this.treesOwn = kept.own;
      this.treesFine = this.treesIn = true;
    } else {
      for (const texture of kept?.atlas ?? []) texture.destroy();
      this.treeLook = this.atlas(TREE_COARSE);
      this.treeMore = this.atlas(TREE_COARSE);
    }
    this.rock = this.rockTexture(1, 1);
    for (let layer = 0; layer < ROCK_LAYERS; layer++) device.queue.writeTexture({ texture: this.rock, origin: [0, 0, layer] }, new Uint8Array(4).fill(128), { bytesPerRow: 4 }, [1, 1]);
    // The ground's noise (see noise) and the mountain ranges' crests (see
    // range_height), baked now.
    const noise = device.createTexture({
      size: [NOISE_SIDE, SHRUB_ROW + NOISE_SIDE],
      format: 'rgba16float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC,
    });
    this.noise = noise;
    // The roads go in first: where the trees stand depends on them.
    const roads = new Uint16Array(NOISE_SIDE * 4);
    ROADS.forEach((points, n) => points.forEach((_, i) => {
      for (let k = 0; k < 4; k++) roads[(n * points.length + i) * 4 + k] = half(points[(i + k - 1 + points.length) % points.length]);
    }));
    device.queue.writeTexture({ texture: noise, origin: [0, ROAD_ROW] }, roads, { bytesPerRow: NOISE_SIDE * 8 }, [NOISE_SIDE, 1]);
    const crests = storage(CREST_BYTES);
    this.buffers.push(crests);
    const bakeNoise = pipelines.compute.bakeNoise;
    const bake = pipelines.compute.bakeCrests;
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(bakeNoise);
    pass.setBindGroup(0, device.createBindGroup({ layout: bakeNoise.getBindGroupLayout(0), entries: [{ binding: 19, resource: noise.createView() }] }));
    pass.dispatchWorkgroups(NOISE_SIDE / 8, NOISE_SIDE / 8);
    pass.setPipeline(bake);
    pass.setBindGroup(0, device.createBindGroup({ layout: bake.getBindGroupLayout(0), entries: [{ binding: 17, resource: { buffer: crests } }] }));
    pass.dispatchWorkgroups(Math.ceil(CREST_BYTES / 4 / 64));
    // And the lie of the land, read back for the wind up its slopes.
    const lieBytes = LIE_SIDE * LIE_SIDE * LIE_LANDS * 4;
    const lie = device.createBuffer({ size: lieBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const lieRead = device.createBuffer({ size: lieBytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const bakeLie = pipelines.compute.bakeLie;
    pass.setPipeline(bakeLie);
    pass.setBindGroup(0, device.createBindGroup({ layout: bakeLie.getBindGroupLayout(0), entries: [{ binding: 18, resource: { buffer: lie } }, { binding: 20, resource: noise.createView() }] }));
    pass.dispatchWorkgroups(Math.ceil(lieBytes / 4 / 64));
    // And what stands on the hills high enough to hide behind, read back too.
    const coverBytes = COVER_SIDE * COVER_SIDE * 4;
    const cover = device.createBuffer({ size: coverBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const coverRead = device.createBuffer({ size: coverBytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const bakeCover = pipelines.compute.bakeCover;
    pass.setPipeline(bakeCover);
    pass.setBindGroup(0, device.createBindGroup({ layout: bakeCover.getBindGroupLayout(0), entries: [{ binding: 18, resource: { buffer: cover } }, { binding: 20, resource: noise.createView() }] }));
    pass.dispatchWorkgroups(Math.ceil(coverBytes / 4 / 64));
    // And its rough height, for the drawing to look up, which goes in below the noise,
    // and the heights of its hedges' bushes.
    const texels = NOISE_SIDE * NOISE_SIDE * 3;
    const near = device.createBuffer({ size: texels * 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const bakeNear = pipelines.compute.bakeNear;
    pass.setPipeline(bakeNear);
    pass.setBindGroup(0, device.createBindGroup({ layout: bakeNear.getBindGroupLayout(0), entries: [{ binding: 24, resource: { buffer: near } }, { binding: 20, resource: noise.createView() }] }));
    pass.dispatchWorkgroups(texels / 64);
    // And where its trees stand, below that, and which way the rows of its fields run.
    const placed = device.createBuffer({ size: NOISE_SIDE * (TREE_ROWS + FIELD_ROWS) * 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const bakeTrees = pipelines.compute.bakeTrees;
    pass.setPipeline(bakeTrees);
    pass.setBindGroup(0, device.createBindGroup({ layout: bakeTrees.getBindGroupLayout(0), entries: [{ binding: 24, resource: { buffer: placed } }, { binding: 20, resource: noise.createView() }] }));
    pass.dispatchWorkgroups((NOISE_SIDE * (TREE_ROWS + FIELD_ROWS)) / 64);
    // And where the lone firs stand: with the table above, the solid trees.
    const spots = device.createBuffer({ size: SPOTS_BYTES, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const bakeSpots = pipelines.compute.bakeSpots;
    pass.setPipeline(bakeSpots);
    pass.setBindGroup(0, device.createBindGroup({ layout: bakeSpots.getBindGroupLayout(0), entries: [{ binding: 24, resource: { buffer: spots } }] }));
    pass.dispatchWorkgroups(SPOTS_BYTES / 8 / 64);
    pass.end();
    const treeBytes = NOISE_SIDE * TREE_ROWS * 8;
    const treesRead = device.createBuffer({ size: treeBytes + SPOTS_BYTES, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    encoder.copyBufferToBuffer(placed, 0, treesRead, 0, treeBytes);
    encoder.copyBufferToBuffer(spots, 0, treesRead, treeBytes, SPOTS_BYTES);
    encoder.copyBufferToBuffer(lie, 0, lieRead, 0, lieBytes);
    encoder.copyBufferToBuffer(cover, 0, coverRead, 0, coverBytes);
    const noiseRead = device.createBuffer({ size: NOISE_SIDE * NOISE_SIDE * 8, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    encoder.copyTextureToBuffer({ texture: noise }, { buffer: noiseRead, bytesPerRow: NOISE_SIDE * 8 }, [NOISE_SIDE, NOISE_SIDE]);
    encoder.copyBufferToTexture({ buffer: near, bytesPerRow: NOISE_SIDE * 8 }, { texture: noise, origin: [0, NOISE_SIDE] }, [NOISE_SIDE, NOISE_SIDE * 2]);
    encoder.copyBufferToTexture({ buffer: near, offset: NOISE_SIDE * NOISE_SIDE * 2 * 8, bytesPerRow: NOISE_SIDE * 8 }, { texture: noise, origin: [0, BUSH_ROW] }, [NOISE_SIDE, NOISE_SIDE]);
    encoder.copyBufferToTexture({ buffer: placed, bytesPerRow: NOISE_SIDE * 8 }, { texture: noise, origin: [0, NOISE_SIDE * 3] }, [NOISE_SIDE, TREE_ROWS]);
    encoder.copyBufferToTexture({ buffer: placed, offset: NOISE_SIDE * TREE_ROWS * 8, bytesPerRow: NOISE_SIDE * 8 }, { texture: noise, origin: [0, ROAD_ROW + 1] }, [NOISE_SIDE, FIELD_ROWS]);
    device.queue.submit([encoder.finish()]);
    near.destroy();
    placed.destroy();
    spots.destroy();
    treesRead.mapAsync(GPUMapMode.READ).then(
      () => {
        const all = treesRead.getMappedRange();
        const halves = new Uint16Array(all, 0, treeBytes / 2);
        const places = new Float32Array(halves.length);
        for (let k = 0; k < halves.length; k++) places[k] = whole(halves[k]);
        this.solids = new Solids(places, new Float32Array(all.slice(treeBytes)));
        treesRead.destroy();
      },
      () => {}, // the device was lost
    );
    noiseRead.mapAsync(GPUMapMode.READ).then(
      () => {
        const texels = new Uint16Array(noiseRead.getMappedRange());
        this.noiseTable = Float32Array.from({ length: NOISE_SIDE * NOISE_SIDE }, (_, k) => whole(texels[k * 4]));
        noiseRead.destroy();
      },
      () => {}, // the device was lost
    );
    lieRead.mapAsync(GPUMapMode.READ).then(
      () => {
        const updraught = (this.updraught = new Updraught(new Float32Array(lieRead.getMappedRange().slice(0))));
        lie.destroy();
        lieRead.destroy();
        coverRead.mapAsync(GPUMapMode.READ).then(
          () => {
            updraught.cover = new Float32Array(coverRead.getMappedRange().slice(0));
            cover.destroy();
            coverRead.destroy();
          },
          () => {},
        );
      },
      () => {}, // the device was lost
    );
    // The hills' shadows are worked out later, as the sun goes (see bakeShade).
    this.shadeBand = device.createBuffer({ size: NOISE_SIDE * SHADE_BAND * 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    this.buffers.push(this.shadeBand);
    this.shadePipeline = pipelines.compute.bakeShade;
    this.shadeGroup = device.createBindGroup({
      layout: this.shadePipeline.getBindGroupLayout(0),
      entries: [{ binding: 2, resource: { buffer: this.look } }, seen(16, crests, 4), { binding: 20, resource: noise.createView() }, { binding: 24, resource: { buffer: this.shadeBand } }],
    });
    // So are the shrubs, as the eye goes over the land (see bakeShrubs).
    this.shrubTable = device.createBuffer({ size: NOISE_SIDE * NOISE_SIDE * 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    this.buffers.push(this.shrubTable);
    this.shrubPipeline = pipelines.compute.bakeShrubs;
    this.shrubGroup = device.createBindGroup({
      layout: this.shrubPipeline.getBindGroupLayout(0),
      entries: [{ binding: 2, resource: { buffer: this.look } }, { binding: 20, resource: noise.createView() }, { binding: 24, resource: { buffer: this.shrubTable } }],
    });
    // Everything that draws the 3D sky can see the ground, its trees and the mountains.
    // (Repeating, for the rock; the trees' pictures are clear at the atlas's edges.)
    const smooth = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' });
    const trees = (): GPUBindGroupEntry[] => [
      { binding: 9, resource: this.treeLook.createView() },
      { binding: 10, resource: this.treeMore.createView() },
      { binding: 11, resource: smooth },
      seen(16, crests, 4),
      { binding: 20, resource: noise.createView() },
      { binding: 22, resource: this.rock.createView({ dimension: '2d-array' }) },
    ];
    this.drawPipeline = pipelines.render.draw;
    const shape = device.createBuffer({ size: BIRD_SHAPE.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(shape, 0, BIRD_SHAPE);
    const hawk = device.createBuffer({
      size: RAPTOR_MESHES.reduce((sum, mesh) => sum + mesh.byteLength, 0),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    let meshAt = 0;
    for (const mesh of RAPTOR_MESHES) {
      device.queue.writeBuffer(hawk, meshAt, mesh);
      meshAt += mesh.byteLength;
    }
    this.buffers.push(shape, hawk);
    this.predatorPipeline = pipelines.render.predator;
    const speciesMesh = storage(SPECIES_MESHES.vertices.byteLength);
    device.queue.writeBuffer(speciesMesh, 0, SPECIES_MESHES.vertices);
    this.speciesIndices = device.createBuffer({ size: SPECIES_MESHES.indices.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(this.speciesIndices, 0, SPECIES_MESHES.indices);
    this.hareVertices = device.createBuffer({ size: HARE.vertices.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(this.hareVertices, 0, HARE.vertices);
    const hare = new Uint16Array(HARE.indices.length + (HARE.indices.length % 2)); // (written four bytes at a time)
    hare.set(HARE.indices);
    this.hareIndices = device.createBuffer({ size: hare.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(this.hareIndices, 0, hare);
    // The birds living on the rocks at sea (colony.ts): drawn as the flock's are, from buffers of their own.
    const nesting = storage(COLONY.birds.byteLength);
    this.nestingBirds = nesting;
    device.queue.writeBuffer(nesting, 0, COLONY.birds);
    const nestingLod = storage((SPECIES_LODS + 1) * COLONY.count * 4);
    this.nestingParams = device.createBuffer({ size: PARAMS_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.nestingDraws = device.createBuffer({
      size: (SPECIES_LODS + 1) * INDIRECT_WORDS * 4,
      usage: GPUBufferUsage.INDIRECT | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.buffers.push(nesting, nestingLod, this.nestingParams, this.nestingDraws);
    const lodBirds = storage((SPECIES_LODS + 1) * count * 4);
    this.lodDraws = device.createBuffer({
      size: (SPECIES_LODS + 1) * INDIRECT_WORDS * 4,
      usage: GPUBufferUsage.INDIRECT | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.buffers.push(speciesMesh, this.speciesIndices, this.hareVertices, this.hareIndices, lodBirds, this.lodDraws);
    this.cullPipeline = pipelines.compute.cull;
    this.cullGroup = device.createBindGroup({
      layout: this.cullPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.params } },
        { binding: 1, resource: { buffer: birds } },
        { binding: 2, resource: { buffer: this.look } },
        { binding: 12, resource: { buffer: lodBirds } },
        seen(14, speciesMesh),
        { binding: 15, resource: { buffer: this.lodDraws } },
      ],
    });
    this.nestingCull = device.createBindGroup({
      layout: this.cullPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.nestingParams } },
        { binding: 1, resource: { buffer: nesting } },
        { binding: 2, resource: { buffer: this.look } },
        { binding: 12, resource: { buffer: nestingLod } },
        seen(14, speciesMesh),
        { binding: 15, resource: { buffer: this.nestingDraws } },
      ],
    });
    this.speciesPipeline = pipelines.render.species;
    this.shadowPipeline = pipelines.render.shadow;
    this.harePipeline = pipelines.render.hare;
    this.hareShadowPipeline = pipelines.render.hareShadow;
    this.skies = pipelines.skies;
    this.skyBlitPipeline = pipelines.render.skyBlit;
    this.steadyPipeline = pipelines.render.steady;
    this.steadyShowPipeline = pipelines.render.steadyShow;
    this.steadyData = device.createBuffer({ size: STEADY_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.skySampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    this.glarePipeline = pipelines.render.glare;
    this.showTrees = () => {
      this.drawGroup = device.createBindGroup({
        layout: this.drawPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.params } },
          seen(1, birds),
          { binding: 2, resource: { buffer: this.look } },
          { binding: 40, resource: { buffer: shape } },
          ...trees(),
        ],
      });
      this.predatorGroup = device.createBindGroup({
        layout: this.predatorPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.params } },
          seen(1, birds), // its prey, to reach for it (see vs_predator)
          { binding: 2, resource: { buffer: this.look } },
          seen(3, predators),
          seen(6, hawk),
          ...trees(),
        ],
      });
      this.soarGroups = this.soarParams.map((params, k) => device.createBindGroup({
        layout: this.predatorPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: params } },
          seen(1, birds),
          { binding: 2, resource: { buffer: this.look } },
          seen(3, this.soarBirds[k]),
          seen(6, hawk),
          ...trees(),
        ],
      }));
      this.speciesGroup = device.createBindGroup({
        layout: this.speciesPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.params } },
          seen(1, birds),
          { binding: 2, resource: { buffer: this.look } },
          seen(13, lodBirds, 4),
          seen(14, speciesMesh),
          ...trees(),
        ],
      });
      this.nestingGroup = device.createBindGroup({
        layout: this.speciesPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.nestingParams } },
          seen(1, nesting),
          { binding: 2, resource: { buffer: this.look } },
          seen(13, nestingLod, 4),
          seen(14, speciesMesh),
          ...trees(),
        ],
      });
      this.skyGroup = device.createBindGroup({
        layout: this.skyPipeline.getBindGroupLayout(0),
        entries: [{ binding: 2, resource: { buffer: this.look } }, ...trees()],
      });
      this.glareGroup = device.createBindGroup({
        layout: this.glarePipeline.getBindGroupLayout(0),
        entries: [{ binding: 2, resource: { buffer: this.look } }, ...trees()],
      });
    };
    this.showTrees();
    void this.loadRock();
    this.rainPipeline = pipelines.render.rain;
    this.rainGroup = device.createBindGroup({
      layout: this.rainPipeline.getBindGroupLayout(0),
      entries: [{ binding: 2, resource: { buffer: this.look } }],
    });
    this.snowPipeline = pipelines.render.snow;
    this.snowGroup = device.createBindGroup({
      layout: this.snowPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.params } },
        { binding: 2, resource: { buffer: this.look } },
      ],
    });
    this.boxPipeline = pipelines.render.box;
    this.boxGroup = device.createBindGroup({
      layout: this.boxPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.params } },
        { binding: 2, resource: { buffer: this.look } },
      ],
    });
    if (gpu.compat) {
      this.changing = [birds, predators, lodBirds, nesting, nestingLod, ...this.soarBirds].map((buffer) => mirrors.get(buffer)!);
      const copying = device.createCommandEncoder();
      for (const mirror of this.mirrors) mirror.copy(copying);
      device.queue.submit([copying.finish()]);
    }
  }

  // At the compatibility level, the buffers the drawing shaders read, as
  // textures (see Mirror), and those of them that change each frame.
  private readonly mirrors: Mirror[] = [];
  private readonly changing: Mirror[] = [];

  // Seconds the flock has still to fly unseen (see warmUp), and when it began.
  private warming = 0;
  private warmedSince = 0;
  private holdPredators = false;

  // Let the flock first fly `seconds` on unseen, so it shows already gathered
  // into flocks rather than scattered as randomBirds leaves it: a few steps
  // each frame, the sky alone drawn meanwhile, and no longer than WARM_TIME,
  // however slow the GPU. Its birds of prey are held back, still to come in.
  warmUp(seconds: number): void {
    this.warming = seconds;
    this.warmedSince = 0;
  }

  private warmSome(camera: View, light: Light): void {
    const { device } = this.gpu;
    const now = performance.now();
    if (!this.warmedSince) this.warmedSince = now;
    const time = this.time; // the clock runs from when it is first seen
    this.holdPredators = true;
    for (let k = 0; k < WARM_STEPS && this.warming > 0; k++) {
      this.time += WARM_STEP;
      this.warming -= WARM_STEP;
      this.writeParams(WARM_STEP, camera, light);
      const encoder = device.createCommandEncoder();
      this.step(encoder);
      device.queue.submit([encoder.finish()]);
    }
    this.holdPredators = false;
    this.time = time;
    if (now - this.warmedSince > WARM_TIME * 1000) this.warming = 0;
  }

  // One step of the flock and its birds of prey.
  private step(encoder: GPUCommandEncoder): void {
    const compute = encoder.beginComputePass();
    compute.setBindGroup(0, this.computeGroup);
    for (const { pipeline, size } of this.passes) {
      compute.setPipeline(pipeline);
      const threads = size === 'birds' ? this.count : size === 'cells' ? Math.max(this.cells, MASS_WORDS) : WORKGROUP;
      compute.dispatchWorkgroups(size === 'one' ? 1 : Math.ceil(threads / WORKGROUP));
    }
    compute.end();
  }

  // `camera` is used in 3D only.
  frame(dt: number, sky: SkyColours, camera: View): void {
    const { device, context } = this.gpu;
    if (this.awaitsSky) bringSky(this.gpu, this.skies, horizonOf(this.settings.landscape));
    const bare = winterIn(this.settings.season) > 0.5;
    // The coarse trees first, soon there; then the fine ones. (Another season's too: the land waits for
    // them, see turnSeason, and the fine ones are drawn anew each time, 12 s and more on a busy computer.)
    if (this.is3d && bare !== this.treesBare) void this.loadTrees(bare, false);
    else if (this.treesIn && !this.treesFine && !this.treesComing && !this.treeUploads.length && this.wooded && this.wantsFine) void this.loadTrees(bare, true);
    else if (this.treesIn && !this.treeUploads.length && !this.treesSwap && this.wooded && this.treesOwn !== this.ownKinds) void this.swapTrees();
    for (const upload of this.treeUploads.splice(0, this.unseen ? TREE_HASTE : 1)) upload();
    const warming = this.warming > 0;
    if (warming) {
      this.warmSome(camera, sky.light);
      dt = 0;
    }
    this.time += dt;
    if (this.is3d) this.wind = this.windNow(sky.wind, dt);
    this.aired[0] += this.wind[0] * dt;
    this.aired[1] += this.wind[1] * dt;
    // A real bird's colour from the Kind menu draws the flock as that bird.
    this.kind = speciesOf(this.settings.birdColour);
    const world = this.growsWorld && this.is3d && this.kind >= 0 ? SPECIES_MESHES.kinds[this.kind].size : 1;
    this.world = this.world > 0 ? world + (this.world - world) * Math.exp(-1.5 * dt) : world;
    this.writeParams(dt, camera, sky.light);
    if (this.atSea) this.judgeSea(); // (before the look, which says whether there are waves)
    this.writeLook(sky, camera);
    if (this.falcon) this.writeFalcon(this.falcon);
    this.writeSoaring();

    // The birds living on the rocks are drawn, and need to know where the hunters are.
    const nesting = this.kind >= 0 && !warming && this.is3d && this.rocks && LANDSCAPES[this.settings.landscape] === 'Sea';

    const encoder = device.createCommandEncoder();
    if (this.falcon && this.is3d) encoder.clearBuffer(this.stats, PREY_SLOT * 4, 4);
    if (this.is3d) this.bakeShade(encoder);
    if (this.shrubRows) this.bakeShrubs(encoder);
    if (!this.still) this.step(encoder);
    const species = this.kind >= 0 && !warming ? SPECIES_MESHES.kinds[this.kind] : undefined;
    if (species) {
      // Each level of detail drawn as one draw, of as many birds as cull sorts to it.
      species.lods.forEach(({ first, count }, level) => {
        this.lodData.set([count, 0, first, 0, 0], level * INDIRECT_WORDS);
      });
      const { first, count } = species.lods[1]; // (the coarsest has no legs)
      this.lodData.set([count, 0, first, 0, 0], SPECIES_LODS * INDIRECT_WORDS);
      device.queue.writeBuffer(this.lodDraws, 0, this.lodData);
      const cull = encoder.beginComputePass();
      cull.setPipeline(this.cullPipeline);
      cull.setBindGroup(0, this.cullGroup);
      cull.dispatchWorkgroups(Math.ceil(this.count / WORKGROUP));
      cull.end();
    }
    if (nesting) this.stirColony(dt);
    if (nesting) this.sortNesting(encoder, species!);
    for (const mirror of this.changing) mirror.copy(encoder);
    // Listening: only while someone wants to hear, and a buffer is free to bring it back.
    let readback = this.onHear && dt > 0 ? this.readbacks.pop() : undefined;
    if (this.onHear && dt > 0 && !readback && this.heardOut < HEARD_OUT) {
      readback = device.createBuffer({ size: STATS_BYTES, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    }
    if (readback) {
      encoder.clearBuffer(this.stats, 0, HEARD_BYTES);
      encoder.clearBuffer(this.stats, HEIGHTS_SLOT * 4, HEIGHTS * 4);
      const listen = encoder.beginComputePass();
      listen.setBindGroup(0, this.computeGroup);
      listen.setPipeline(this.listenPipeline);
      listen.dispatchWorkgroups(Math.ceil(this.count / WORKGROUP));
      listen.end();
      encoder.copyBufferToBuffer(this.stats, 0, readback, 0, STATS_BYTES);
    }
    const watching = (this.watchPredators || nesting) && this.is3d;
    let watch = watching ? this.predatorReadbacks.pop() : undefined;
    if (watching && !watch && this.predatorReadbacks.length + this.watchedOut < READBACKS) {
      watch = device.createBuffer({ size: MAX_PREDATORS * PREDATOR_BYTES, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    }
    if (watch) encoder.copyBufferToBuffer(this.predatorBuffer, 0, watch, 0, MAX_PREDATORS * PREDATOR_BYTES);

    // The eye low over the ground, or hills round it (see fs_sky_low): the sky
    // first, smaller (SKY_SCALES, HOME_SCALES). On Low, the whole picture drawn at LOW_SCALE.
    const lowEye = this.is3d && (this.sea[0] !== 0 || this.sea[1] !== 0 || this.sea[2] !== 1);
    if (!this.atSea) this.judgeDetail(lowEye);
    this.eased = this.unseen ? this.level : this.eased + Math.max(-dt / DETAIL_EASE, Math.min(dt / DETAIL_EASE, this.level - this.eased));
    setRenderScale(this.gpu.canvas, this.is3d && this.level === 1 ? LOW_SCALE : 1);
    const low = this.skySmaller(lowEye);
    const steady = low && this.steadies ? this.steadied(low) : null;
    if (!steady) this.dropSteady();
    // Timed while Auto judges (see judgeDetail): from the start of the first pass to the end of the last.
    const timer = this.judgedAt && this.timer && this.timer.free.length ? this.timer : undefined;
    let started: GPURenderPassTimestampWrites | undefined = timer && { querySet: timer.set, beginningOfPassWriteIndex: 0 };
    const clouded = this.cloudy > 0;
    if (clouded) {
      const { width, height } = this.gpu.canvas;
      const [x, z, y] = this.sea;
      this.clouds.draw(encoder, {
        width, height, level: this.level, rays: this.lookData.subarray(LOOK_RAYS, LOOK_RAYS + 12), eye: [x, y, z], sky,
        clock: this.cloudClock, land: steady && this.landSeen === low?.texture ? this.landSeen : null,
      }, started);
      started = undefined;
    } else {
      this.clouds.forget();
    }
    this.landSeen = steady && low ? low.texture : null;
    const waves = this.wavy;
    const coast = this.coast;
    if (coast?.ready && waves) waves.shore = coast.map;
    if (waves) {
      waves.update(encoder, {
        wind: sky.wind, way: this.windWay, storm: sky.storm, rain: this.raining, atOnce: this.unseen,
        eye: this.sea, rays: camera.viewRays(this.gpu.canvas.width / this.gpu.canvas.height || 1),
        coast: !!coast?.ready,
      }, this.clouds.group, started);
      started = undefined;
    }
    if (low) {
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: low.texture.createView(), loadOp: 'clear', storeOp: 'store' }],
        depthStencilAttachment: { view: low.depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store', stencilLoadOp: 'clear', stencilStoreOp: 'discard' },
        timestampWrites: started,
      });
      pass.setBindGroup(1, this.clouds.group);
      const apart = this.drawnApart;
      if (apart?.ready) {
        apart.draw(pass, sky.storm, this.raining, this.level);
      } else if (coast?.ready) {
        coast.draw(pass, seaNear(this.sea[2]), seaHaze(sky.storm, this.raining), !!waves?.whole, this.level);
      } else {
        pass.setPipeline(this.skyPipeline);
        pass.setBindGroup(0, this.skyGroup);
        pass.draw(3);
      }
      waves?.draw(pass);
      pass.end();
    }
    if (steady) {
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: steady.pictures[steady.at].createView(), loadOp: 'clear', storeOp: 'store' }],
      });
      pass.setPipeline(this.steadyPipeline);
      pass.setBindGroup(0, steady.joins[steady.at]);
      pass.draw(3);
      pass.end();
    }

    const wetted = this.film;
    const render = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: wetted ? (this.filmLayer ??= new Film(this.gpu)).aside() : context.getCurrentTexture().createView(),
          loadOp: 'clear', // the sky covers every pixel
          storeOp: 'store',
        },
      ],
      depthStencilAttachment: {
        view: this.depthView(),
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'discard',
        stencilLoadOp: 'clear',
        stencilStoreOp: 'discard',
      },
      timestampWrites: timer && { querySet: timer.set, beginningOfPassWriteIndex: low || clouded ? undefined : 0, endOfPassWriteIndex: 1 },
    });
    render.setBindGroup(1, this.clouds.group);
    if (this.land && !this.is3d) {
      render.setPipeline(this.landPipeline);
      render.setBindGroup(0, this.land.group);
    } else if (steady) {
      render.setPipeline(this.steadyShowPipeline);
      render.setBindGroup(0, steady.shows[steady.at]);
    } else if (low) {
      render.setPipeline(this.skyBlitPipeline);
      render.setBindGroup(0, low.group);
    } else {
      render.setPipeline(this.skyPipeline);
      render.setBindGroup(0, this.skyGroup);
    }
    render.draw(3);
    if (this.is3d && this.rocks && LANDSCAPES[this.settings.landscape] === 'Sea') {
      this.skerry ??= new Skerry(this.gpu, common, this.params, this.look, this.gpu.format, DEPTH_FORMAT);
      this.skerry.draw(render);
    }
    if (this.is3d) this.drawMarks(render);
    // The reeds and trees of the marsh before the birds. (After the marks, which show through them.)
    if (low && this.seenFrom && this.drawnApart instanceof Marsh && this.drawnApart.ready) {
      this.stands ??= new Stands(this.gpu.device, this.gpu.format, DEPTH_FORMAT);
      this.stands.draw(render, low.depth, steady ? steady.aside : [0, 0], ...this.seenFrom);
    }
    if (this.fish?.length) {
      this.fishLayer ??= new FishLayer(this.gpu, common, this.params, this.look, DEPTH_FORMAT);
      this.fishLayer.draw(render, this.fish);
    }
    if (nesting) this.drawNesting(render);
    if (species) {
      render.setBindGroup(0, this.speciesGroup);
      render.setIndexBuffer(this.speciesIndices, 'uint32');
      if (this.is3d && (this.trodden ?? this.rests)?.length) {
        render.setPipeline(this.shadowPipeline);
        render.drawIndexedIndirect(this.lodDraws, SPECIES_LODS * INDIRECT_WORDS * 4);
      }
      render.setPipeline(this.speciesPipeline);
      // The nearest first, so the depth test spares the plumage of what they hide.
      for (let level = SPECIES_LODS - 1; level >= 0; level--) render.drawIndexedIndirect(this.lodDraws, level * INDIRECT_WORDS * 4);
      if (this.is3d && this.quarry > 0 && !this.afloat && SPECIES[this.kind]?.name !== 'Ptarmigan') {
        render.setVertexBuffer(0, this.hareVertices);
        render.setIndexBuffer(this.hareIndices, 'uint16');
        render.setPipeline(this.hareShadowPipeline);
        render.drawIndexed(HARE.indices.length);
        render.setPipeline(this.harePipeline);
        render.drawIndexed(HARE.indices.length);
      }
    } else if (!warming) {
      render.setPipeline(this.drawPipeline);
      render.setBindGroup(0, this.drawGroup);
      render.draw(BIRD_VERTICES, this.count);
    }
    if (this.predators() > 0 && !warming) {
      render.setPipeline(this.predatorPipeline);
      render.setBindGroup(0, this.predatorGroup);
      // Each drawn as the kind it is, hawk or falcon: enough vertices for either shape.
      render.draw(Math.max(...RAPTOR_VERTICES), MAX_PREDATORS);
    }
    if (!warming) {
      this.soaring.slice(0, SOARING_GROUPS).forEach(({ kind, size, birds }, k) => {
        if (!(size > 0.01) || !birds.length) return;
        render.setPipeline(this.predatorPipeline);
        render.setBindGroup(0, this.soarGroups[k]);
        render.draw(RAPTOR_VERTICES[raptorNumber(kind)], Math.min(birds.length, SOARERS), 0, 1);
      });
    }
    if (this.showBox) {
      render.setPipeline(this.boxPipeline);
      render.setBindGroup(0, this.boxGroup);
      render.draw(24);
    }
    const before = coast ?? this.drawnApart; // (what may stand before the sun)
    if (this.is3d && !(before?.ready && before.hides(sky.light.dir, this.sea))) {
      render.setPipeline(this.glarePipeline);
      render.setBindGroup(0, this.glareGroup);
      render.draw(3);
    }
    if (this.is3d && this.raining) {
      const snowing = winterIn(this.seasonShown) > 0.5;
      render.setPipeline(snowing ? this.snowPipeline : this.rainPipeline);
      render.setBindGroup(0, snowing ? this.snowGroup : this.rainGroup);
      if (snowing) render.draw(6, Math.round(SNOW_FLAKES * this.raining * this.raining));
      else render.draw(3);
    }
    render.end();
    if (wetted) this.filmLayer!.draw(encoder, context.getCurrentTexture().createView(), wetted);
    const timing = timer?.free.pop();
    if (timer && timing) {
      encoder.resolveQuerySet(timer.set, 0, 2, timer.resolve, 0);
      encoder.copyBufferToBuffer(timer.resolve, 0, timing, 0, 16);
    }

    device.queue.submit([encoder.finish()]);
    this.settle();
    if (timer && timing) this.readTime(timer, timing);
    if (readback) this.hear(readback);
    if (watch) this.watch(watch, this.time);
  }

  private readTime(timer: NonNullable<Flock['timer']>, buffer: GPUBuffer): void {
    buffer.mapAsync(GPUMapMode.READ).then(
      () => {
        if (this.destroyed) return buffer.destroy();
        const [begin, end] = new BigUint64Array(buffer.getMappedRange());
        buffer.unmap();
        timer.free.push(buffer);
        if (end > begin && this.judgedAt) this.gpuTimes.push(Number(end - begin) / 1e6);
      },
      () => {}, // the device was lost
    );
  }

  // The noise the land is drawn with, a number to a point, NOISE_SIDE a side, once it is read back. Its hash comes
  // out otherwise in the page's own, finer numbers (noise() in coast-map.ts), so the rock's face can't be found with that.
  noiseTable: Float32Array | null = null;
  solids: Solids | null = null; // the mountains' trees, once read back
  updraught: Updraught | null = null; // the wind up the land's slopes, once the land is worked out

  private watchedOut = 0; // predator readbacks waiting on the GPU
  private watch(buffer: GPUBuffer, time: number): void {
    this.watchedOut++;
    buffer.mapAsync(GPUMapMode.READ).then(
      () => {
        this.watchedOut--;
        const data = buffer.getMappedRange().slice(0);
        buffer.unmap();
        if (this.destroyed) return buffer.destroy();
        this.predatorReadbacks.push(buffer);
        if (!this.watched || time >= this.watched.time) this.watched = { time, f: new Float32Array(data), u: new Uint32Array(data) };
      },
      () => {
        this.watchedOut--;
      },
    );
  }

  private heardOut = 0; // hearings waiting on the GPU
  private hear(readback: GPUBuffer): void {
    // The falcon flies on while the reading is on its way: what it saw is from where it was.
    const eye = this.falcon ? [...this.falcon.pos] : null;
    const when = this.time;
    this.heardOut++;
    readback.mapAsync(GPUMapMode.READ).then(
      () => {
        this.heardOut--;
        const data = readback.getMappedRange().slice(0);
        const u = new Uint32Array(data);
        readback.unmap();
        if (this.destroyed) return readback.destroy();
        this.readbacks.push(readback);
        const near = u[0] / LISTEN_SCALE;
        const mean = (k: number) => (near > 0 ? Math.min(u[k] / LISTEN_SCALE / near, 1) : 0);
        const outside = (): [number, number] | null => {
          const n = this.count - u[6] / LISTEN_SCALE;
          if (!this.zone || n < 0.5) return null;
          const [ex, ey] = this.extent();
          return [u[11] / LISTEN_SCALE / n - ex, u[12] / LISTEN_SCALE / n - ey];
        };
        const heights = (): [number, number] | null => {
          const counts = u.subarray(HEIGHTS_SLOT, HEIGHTS_SLOT + HEIGHTS);
          if (!counts.some((n) => n > 0)) return null;
          const tall = this.extent()[1] * HEIGHTS_REACH;
          return [(heightOf(counts, HEIGHTS_LEFT_OUT) * 2 - 1) * tall, (heightOf(counts, 1 - HEIGHTS_LEFT_OUT) * 2 - 1) * tall];
        };
        const prey = (): Hearing['prey'] => {
          if (!u[PREY_SLOT] || !eye) return null;
          const [x, y, z, vx, vy, vz] = new Float32Array(data, PREY_AT * 4, 6);
          return { distance: Math.hypot(x - eye[0], y - eye[1], z - eye[2]), at: [x, y, z], vel: [vx, vy, vz], when };
        };
        this.onHear?.({
          near,
          speed: mean(1),
          alarm: mean(2),
          turn: mean(3),
          pan: near > 0 ? mean(4) * 2 - 1 : 0,
          flapping: mean(5),
          nearest: u[8] / LISTEN_SCALE,
          hawk: u[9] / LISTEN_SCALE,
          hawkPan: Math.min((u[10] & 0xffff) / LISTEN_SCALE, 1) * 2 - 1,
          inZone: Math.min(u[6] / LISTEN_SCALE / this.count, 1),
          outside: outside(),
          caught: u[16],
          caughtAt: [((u[18] & 0xffff) / 65535 * 2 - 1) * this.extent()[0], ((u[18] >>> 16) / 65535 * 2 - 1) * this.extent()[1]],
          caughtWhen: u[17] / 1000,
          crowdedWhen: u[19] / 1000,
          heights: heights(),
          lost: u[20],
          joined: u[21],
          prey: prey(),
        });
      },
      () => { this.heardOut--; }, // destroyed while on its way back
    );
  }

  // Overwrites birds from `first` on: 8 floats each, as Bird in common.wgsl
  // (pos, wing phase, vel, alarm). Migration's strays, and its leader each frame.
  writeBirds(first: number, data: Float32Array): void {
    this.gpu.device.queue.writeBuffer(this.birdBuffer, first * BIRD_BYTES, data);
  }

  // The hawks circling in rising air: each group as birds of prey cruising
  // with their wings and tails spread (see Predator in common.wgsl), and the
  // frame's Params with their size.
  private writeSoaring(): void {
    this.soaring.slice(0, SOARING_GROUPS).forEach(({ kind, size, birds }, g) => {
      if (!(size > 0.01) || !birds.length) return;
      const data = new ArrayBuffer(MAX_PREDATORS * PREDATOR_BYTES);
      const f = new Float32Array(data);
      const u = new Uint32Array(data);
      birds.slice(0, SOARERS).forEach(({ pos, vel, bank }, k) => {
        const o = ((k + 1) * PREDATOR_BYTES) / 4;
        f.set([...pos, 0, ...vel], o);
        f[o + 11] = 1; // CRUISING
        f[o + 16] = bank;
        f[o + 17] = -1; // spread to soar
        u[o + 18] = raptorNumber(kind);
      });
      const params = this.paramData.slice(0);
      const v = new DataView(params);
      v.setUint32(47 * 4, MAX_PREDATORS, true); // as in writeParams
      v.setFloat32(55 * 4, v.getFloat32(55 * 4, true) * size, true);
      this.gpu.device.queue.writeBuffer(this.soarBirds[g], 0, data);
      this.gpu.device.queue.writeBuffer(this.soarParams[g], 0, params);
    });
  }

  // Predator 0 as the player flies it; field order as Predator in common.wgsl.
  private writeFalcon(fa: Falcon): void {
    const f = new Float32Array(this.falconData);
    const u = new Uint32Array(this.falconData);
    const z = this.is3d ? fa.pos[2] ?? 0 : 0;
    f.set([fa.pos[0], fa.pos[1], z, fa.phase, fa.vel[0], fa.vel[1], this.is3d ? fa.vel[2] ?? 0 : 0, fa.aim ?? 0, ...(this.is3d ? fa.lock ?? [1e3, 1e3, 1e3] : [fa.pos[0], fa.pos[1], z])]);
    f[11] = fa.diving || fa.sprinting ? 0 : 1; // ATTACKING or CRUISING
    f[12] = this.is3d ? (fa.strike ?? 0) + (fa.ownEyes ? 10 : 0) + (fa.gripping ? 20 : 0) : 0; // (prey: as it never hunts by itself)
    f[13] = fa.range ?? PREY_RANGE; // how far it looks for prey (seed: as it never hunts by itself)
    f[14] = this.is3d ? fa.still ?? 0 : 0; // (style: as it never hunts by itself)
    f[15] = this.is3d ? fa.jink ?? 0 : 0; // Falcon 3D: how hard the bird it dives on jinks (crowd: the GPU's hunt skips predator 0)
    f[16] = this.is3d ? fa.bank ?? 0 : 0;
    f[17] = this.is3d ? fa.fold ?? 0 : 0;
    u[18] = raptorNumber(this.playerKind);
    f[19] = this.is3d ? fa.caught ?? 0 : 0;
    this.gpu.device.queue.writeBuffer(this.predatorBuffer, 0, this.falconData);
  }

  // Field order must match Look in birds.wgsl. The sun (or moon) and the
  // camera's rays are for 3D only.
  // The clouds' clock, moved on by the time since it last was, the faster the windier.
  private cloudsNow(wind: number): number {
    const now = performance.now();
    const since = Math.min(Math.max(now - this.cloudAt, 0), 1000) / 1000;
    this.cloudAt = now;
    this.cloudClock = (this.cloudClock + since * (1 + (CLOUD_RACE - 1) * wind)) % CLOUD_PERIOD;
    return this.cloudClock;
  }

  private atlas(tile: number): GPUTexture {
    return this.gpu.device.createTexture({
      size: [tile * TREE_VIEWS * TREE_ACROSS, tile * TREE_VIEWS * TREE_DOWN],
      format: 'rgba8unorm',
      mipLevelCount: treeLevels(tile),
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
  }

  private rockTexture(side: number, levels: number): GPUTexture {
    return this.gpu.device.createTexture({
      size: [side, side, ROCK_LAYERS],
      format: 'rgba8unorm',
      mipLevelCount: levels,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
  }

  // Puts the mountains' rock in place once it is baked (see rock.ts).
  private async loadRock(): Promise<void> {
    let layers;
    try {
      layers = await bakedRock();
    } catch (e) {
      console.warn('The rock stays smooth: it could not be baked.', e);
      this.rockIn = true;
      return;
    }
    if (this.destroyed) return;
    const rock = this.rockTexture(ROCK_SIDE, ROCK_LEVELS);
    layers.forEach((levels, layer) =>
      levels.forEach((data, mipLevel) => {
        const side = ROCK_SIDE >> mipLevel;
        this.gpu.device.queue.writeTexture({ texture: rock, mipLevel, origin: [0, 0, layer] }, data, { bytesPerRow: side * 4 }, [side, side]);
      }),
    );
    const smooth = this.rock;
    this.rock = rock;
    this.rockIn = true;
    this.showTrees();
    smooth.destroy();
  }

  // Whether the land drawn has trees that are still to come: any, the season's, the fine ones or its own kinds.
  get awaitsTrees(): boolean {
    if (!this.is3d || !this.wooded) return false;
    return !this.treesIn || this.treesComing || this.treesSwap || !!this.treeUploads.length
      || this.treesBare !== winterIn(this.settings.season) > 0.5 || (this.wantsFine && !this.treesFine) || this.treesOwn !== this.ownKinds;
  }

  // Whether the hills drawn have rock or shadows that are still to come.
  private get awaitsHills(): boolean {
    return this.is3d && this.hilly && (!this.rockIn || (this.shadeRow < NOISE_SIDE && this.shadeIn !== this.settings.landscape));
  }

  // Whether the sea drawn, the coast's too, has waves that are still to come.
  get awaitsWaves(): boolean {
    const sea = this.coast ? !this.gpu.compat : this.atSea && !this.flatSea;
    return sea && !this.waves?.broken && !this.waves?.whole;
  }

  // Whether the sky of this landscape is still being compiled, however long that takes.
  get awaitsSky(): boolean {
    return this.is3d && !this.skies.made.has(horizonOf(this.settings.landscape));
  }

  // That sky, or while it is awaited another's, under the loading screen. Any
  // of them draws the 2D sky.
  private get skyPipeline(): GPURenderPipeline {
    const { made } = this.skies;
    return made.get(horizonOf(this.is3d ? this.settings.landscape : -1)) ?? [...made.values()][0];
  }

  // Whether anything of the land drawn is still to come: the coast's or the
  // canyons' map and the pipeline that draws them, the trees, the rock, the waves, the clouds.
  private get landMissing(): boolean {
    if (this.awaitsSky) return true;
    const coast = this.coast;
    const apart = this.drawnApart;
    return (!!coast && !coast.ready) || (!!apart && !apart.ready) || this.awaitsTrees || this.awaitsHills || this.awaitsWaves || this.awaitsClouds;
  }

  // The same, or whether it has yet to be drawn: a few frames of all of it, for the
  // land and the clouds are joined from several, and the GPU done with them.
  get awaitsLand(): boolean {
    return this.is3d && (this.landMissing || this.settledAs !== this.settings.landscape);
  }

  // Counts those frames, once each is sent to the GPU.
  private settle(): void {
    const land = this.settings.landscape;
    if (!this.is3d || this.settledAs === land) return;
    if (this.landMissing || this.settlingAs !== land) {
      this.settlingAs = land;
      this.settling = 0;
      return;
    }
    if (++this.settling !== SETTLES) return;
    void this.gpu.device.queue.onSubmittedWorkDone().then(() => {
      if (this.settlingAs === land && this.settling >= SETTLES) this.settledAs = land;
    });
  }

  // Whether the trees should be drawn with their leaves and twigs fine: not on a phone, nor at Low.
  private get wantsFine(): boolean {
    const { device, compat } = this.gpu;
    return !compat && !HANDHELD && this.level > 1 && device.limits.maxTextureDimension2D >= FINE_WIDTH;
  }

  private get ownKinds(): OwnKinds {
    const land = LANDSCAPES[this.settings.landscape];
    return land === 'Coast' ? COAST_KINDS : land === 'Canyon' ? CANYON_KINDS : NO_KINDS;
  }

  // Puts the land's own kinds in the atlas, and back those whose places the last land's took.
  private async swapTrees(): Promise<void> {
    // (As the atlas in place is: another may be on its way.)
    const [look, bare, before, own] = [this.treeLook, this.treesHere!, this.treesOwn, this.ownKinds];
    const fine = look.width === FINE_WIDTH;
    this.treesSwap = true;
    const places = new Map(before.map(([place]) => [place, place]));
    for (const [place, kind] of own) places.set(place, kind);
    const baked = await bakedKinds([...places.values()], bare, fine).catch((e) => console.warn('Trees missing: they could not be baked.', e));
    this.treesSwap = false;
    // (With another atlas there by now, or going up, it is tried again once that is in place.)
    if (this.destroyed || this.treeLook !== look || this.treeUploads.length || this.treeStaging.length) return;
    this.treesOwn = own;
    [...places.keys()].forEach((place, n) => baked && this.uploadTree([this.treeLook, this.treeMore], place, baked[n], fine ? TREE_FINE : TREE_COARSE));
    // The others at hand, for the way back.
    if (own.length) void bakedKinds(own.map(([place]) => place), bare, fine).catch(() => {});
  }

  // Has a kind's pictures go up to its place in the atlas `into`, in two of the coming frames.
  private uploadTree(into: GPUTexture[], place: number, pictures: TreePictures, tile: number): void {
    const kindSide = tile * TREE_VIEWS;
    const left = (place % TREE_ACROSS) * kindSide;
    const top = Math.floor(place / TREE_ACROSS) * kindSide;
    [pictures.look, pictures.more].forEach((levels, i) => {
      this.treeUploads.push(() =>
        levels.forEach((data, level) => {
          const side = kindSide >> level;
          this.gpu.device.queue.writeTexture({ texture: into[i], mipLevel: level, origin: [left >> level, top >> level] }, data, { bytesPerRow: side * 4 }, [side, side]);
        }),
      );
    });
  }

  // Puts the lone trees' atlas in place, in leaf or bare, and `fine` or not. The
  // baked atlas goes up to the GPU a piece at a time, one each frame (see frame):
  // all at once, its tens of megabytes held up the frames for a second or two.
  // The pieces fill textures of their own, which take the old ones' place at the
  // end, so the trees come in all together rather than a kind at a time.
  private async loadTrees(bare: boolean, fine: boolean): Promise<void> {
    this.treesBare = bare;
    this.treesFine = fine;
    this.treesComing = true;
    this.fineBake?.abort(); // (or it would take the processor from this one)
    const { signal } = (this.fineBake = new AbortController());
    // Whatever was still on its way up is no longer wanted.
    this.treeUploads = [];
    for (const texture of this.treeStaging) texture.destroy();
    this.treeStaging = [];
    const kinds = this.ownKinds;
    let baked: TreePictures[];
    try {
      const [all, own] = await Promise.all([fine ? bakedFine(bare, signal) : bakedTrees(bare), kinds.length ? bakedKinds(kinds.map(([, kind]) => kind), bare, fine) : []]);
      baked = [...all];
      own.forEach((pictures, n) => (baked[kinds[n][0]] = pictures));
    } catch (e) {
      console.warn(fine ? 'The trees stay coarse: the fine ones could not be baked.' : 'No trees: they could not be baked.', e);
      if (this.treesBare === bare) this.treesHere = bare; // (the season need not wait for them)
      if (this.treesBare === bare && this.treesFine === fine) this.treesComing = false;
      this.treesIn = true;
      return;
    }
    if (this.destroyed || this.treesBare !== bare || this.treesFine !== fine || this.treeStaging.length) return;
    const tile = fine ? TREE_FINE : TREE_COARSE;
    const staging = [this.atlas(tile), this.atlas(tile)];
    this.treeStaging = staging;
    baked.forEach((pictures, kind) => this.uploadTree(staging, kind, pictures, tile));
    this.treeUploads.push(() => {
      const old = [this.treeLook, this.treeMore];
      [this.treeLook, this.treeMore] = staging;
      this.showTrees();
      this.coastal?.showTrees([this.treeLook, this.treeMore]);
      this.canyons?.showTrees([this.treeLook, this.treeMore]);
      this.marshes?.showTrees([this.treeLook, this.treeMore]);
      for (const texture of old) texture.destroy(); // (once the frames that draw with them are done)
      this.treeStaging = [];
      this.treesHere = bare;
      this.treesOwn = kinds;
      this.treesIn = true;
      this.treesComing = false;
    });
  }

  // Bakes the coarse trees that a change of season here will want, so that it comes at once: call it when
  // all of the land is in place. They are kept: some 75 MB, and a few more for the land's own kinds.
  async treesAhead(): Promise<void> {
    const kinds = this.ownKinds.map(([, kind]) => kind);
    const bare = winterIn(this.settings.season) > 0.5;
    await bakedTrees(!bare);
    if (!kinds.length) return;
    await bakedKinds(kinds, !bare, false);
    await bakedKinds(kinds, bare, false); // (for the way back: those in place may be the fine ones)
  }

  // The land turns to another season only once its trees are there, bare or in leaf,
  // a second or two later: with the old ones, thickets were dotted until then.
  private turnSeason(): void {
    const { season } = this.settings;
    const waits = this.wooded && this.seasonShown >= 0 && this.treesHere !== null && this.treesHere !== winterIn(season) > 0.5;
    if (!waits) this.seasonShown = season;
  }

  // Works out how high the hills' shadows reach, a band at a time, once the sun
  // has moved a little or the land is another.
  private bakeShade(encoder: GPUCommandEncoder): void {
    if (this.shadeRow >= NOISE_SIDE) return;
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.shadePipeline);
    pass.setBindGroup(0, this.shadeGroup);
    pass.dispatchWorkgroups((NOISE_SIDE * SHADE_BAND) / 64);
    pass.end();
    encoder.copyBufferToTexture({ buffer: this.shadeBand, bytesPerRow: NOISE_SIDE * 8 }, { texture: this.noise, origin: [0, SHADE_ROW + this.shadeRow] }, [NOISE_SIDE, SHADE_BAND]);
    this.shadeRow += SHADE_BAND;
    if (this.shadeRow >= NOISE_SIDE) this.shadeIn = this.shadeOf[3];
  }

  // Works out the shrubs that stand round about the eye (see shrubsMoved).
  private bakeShrubs(encoder: GPUCommandEncoder): void {
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.shrubPipeline);
    pass.setBindGroup(0, this.shrubGroup);
    pass.dispatchWorkgroups((NOISE_SIDE * this.shrubRows) / 64);
    pass.end();
    encoder.copyBufferToTexture({ buffer: this.shrubTable, bytesPerRow: NOISE_SIDE * 8 }, { texture: this.noise, origin: [0, SHRUB_ROW + this.shrubRow] }, [NOISE_SIDE, this.shrubRows]);
    this.shrubRow += this.shrubRows;
    this.shrubRows = 0;
  }

  // Whether the eye has gone far enough for the shrubs to be worked out again: a
  // band at a time, or all at once on another land or a long way off.
  private shrubsMoved(land: number): void {
    const [x, y, of] = this.shrubsOf;
    const moved = of === land ? Math.hypot(this.sea[0] - x, this.sea[1] - y) : Infinity;
    if (moved > SHRUB_MOVE) {
      this.shrubsOf = [this.sea[0], this.sea[1], land];
      this.shrubRow = 0;
    }
    if (this.shrubRow < NOISE_SIDE) this.shrubRows = moved > 1.5 * SHRUB_MOVE ? NOISE_SIDE : SHRUB_BAND;
  }

  private writeLook(sky: SkyColours, camera: View): void {
    const { light } = sky;
    this.turnSeason();
    const land = this.settings.landscape;
    const hilly = this.is3d && (['Hills', 'Mountains'].includes(LANDSCAPES[land]));
    if (hilly && this.shadeRow >= NOISE_SIDE && light.dir[1] > 0) {
      const [x, y, z, of] = this.shadeOf;
      if (of !== land || Math.hypot(light.dir[0] - x, light.dir[1] - y, light.dir[2] - z) > SHADE_TURN) {
        if (of !== land) this.shadeIn = -1;
        this.shadeOf = [light.dir[0], light.dir[1], light.dir[2], land];
        this.shadeRow = 0;
      }
    }
    if (hilly) this.shrubsMoved(land);
    this.raining = this.is3d ? sky.rain : 0;
    const aspect = this.gpu.canvas.width / this.gpu.canvas.height || 1;
    const [x, y, ahead] = this.is3d ? camera.viewRays(aspect) : [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    // How much of the view looks down at the ground, from a grid of rays over it.
    let down = 0;
    for (let j = 0; j < 5; j++) {
      for (let i = 0; i < 7; i++) {
        const sx = (i / 6) * 2 - 1;
        const sy = (j / 4) * 2 - 1;
        const d = [0, 1, 2].map((k) => ahead[k] + x[k] * sx + y[k] * sy);
        if (d[1] / Math.hypot(d[0], d[1], d[2]) < -0.05) down++;
      }
    }
    this.groundShare = down / 35;
    this.cloudy = this.cloudsRound(sky);
    this.lookData.set([
      ...sky.top, sky.cover + sky.storm, // 1 to 2: overcast, and how stormy
      ...sky.horizon, this.cloudsNow(sky.wind), // the clouds' clock
      ...sky.bird, this.raining, // how hard it rains
      ...light.dir, this.is3d ? 1 : 0,
      ...light.colour, light.strength,
      ...x, light.moon ? 1 : 0,
      ...y, (performance.now() / 1000) % 1000,
      ...ahead, horizonOf(land),
      ...this.sea, (this.hideFalcon ? 1 : 0) + (this.paleOverSea ? 2 : 0) + 4 * (this.hideRaptor + 1),
      // The real bird drawn, if one is: which (1 for the first), the canvas's
      // height for its levels of detail, and where its shape begins.
      this.eased, this.kind + 1, this.gpu.canvas.height, this.kind >= 0 ? SPECIES_MESHES.kinds[this.kind].base : 0,
      ...this.cumulus.subarray(0, 3), this.wavy?.whole ? 1 : 0, ...this.cumulus.subarray(4),
      ...this.rainLean(sky.wind), autumnIn(this.seasonShown), springIn(this.seasonShown),
      winterIn(this.seasonShown), this.shadeIn === land ? 1 : 0, this.shadeRow, this.shrubRow,
      (this.aired[0] * SNOW_BLOW) % SNOW_BOX, (this.aired[1] * SNOW_BLOW) % SNOW_BOX, sky.wind, this.drakes,
      this.wind[0] * SNOW_BLOW - this.eyeMoves[0], -this.eyeMoves[1], this.wind[1] * SNOW_BLOW - this.eyeMoves[2], 0,
      0, 0, 0, this.cloudy, // (see steadied)
    ]);
    this.gpu.device.queue.writeBuffer(this.look, 0, this.lookData);
  }

  // How far the clouds in the round stand in for the painted ones, from
  // Medium up. Not on phones and tablets, nor on devices of the
  // compatibility level, where they haven't been tried.
  private cloudsRound({ cover }: SkyColours): number {
    if (!this.is3d || this.gpu.compat || HANDHELD || this.level < 2 || cover <= 0.001) {
      this.awaitsClouds = false;
      return 0;
    }
    this.clouds.atOnce = this.unseen;
    const { shown } = this.clouds;
    this.awaitsClouds = !this.clouds.broken && shown < 1;
    return shown;
  }

  // Which way, and how far, the rain leans from upright in the wind (see
  // RAIN_LEAN): x and z, how far it drifts as it falls one unit.
  private rainLean(strength: number): [number, number] {
    if (strength <= 0) return [0, 0];
    let lean = RAIN_LEAN[RAIN_LEAN.length - 1][1];
    for (let k = 1; k < RAIN_LEAN.length; k++) {
      const [s0, l0] = RAIN_LEAN[k - 1];
      const [s1, l1] = RAIN_LEAN[k];
      if (strength <= s1) {
        lean = l0 + ((l1 - l0) * (strength - s0)) / (s1 - s0);
        break;
      }
    }
    const k = lean / (strength * WIND_SPEED); // the wind between gusts leans it so far
    return [this.wind[0] * k, this.wind[1] * k];
  }

  private drawMarks(render: GPURenderPassEncoder): void {
    const land = LANDSCAPES[this.settings.landscape];
    const places = this.trodden ?? this.rests;
    const winter = winterIn(this.seasonShown);
    const kind = this.kind >= 0 ? SPECIES_MESHES.kinds[this.kind] : null;
    if (!places?.length || winter <= 0 || !kind?.leg || land === 'Sea' || land === 'City' || land === 'None') return;
    this.marks ??= new Marks(this.gpu, common, this.params, this.look, DEPTH_FORMAT);
    const name = BIRD_COLOURS[this.kind].name;
    // (A ptarmigan is drawn as big as it is, see drawn_size in species.wgsl:
    // its cm from that, and its tracks a little bolder, to be seen.)
    const feet = name === 'Ptarmigan' && this.quarry > 0
      ? { cm: (SPECIES[this.kind].legs * 1.4 * PREDATOR_SIZE_3D * this.settings.birdSize) / 33, hops: false, webbed: false, lone: true }
      : { cm: kind.leg * kind.size * this.settings.birdSize * GROUND_SIZE, hops: name === 'Sparrow', webbed: name === 'Gull' };
    this.marks.draw(render, places, feet, winter, (place) => this.behindLand(place));
  }

  // Whether a hill, a hedge or a tree stands between the eye and a place on the ground.
  private behindLand({ at, over }: Rest): boolean {
    if (!over) return false;
    for (let k = 1; k < 24; k++) {
      const t = (k / 24) ** 1.5; // more closely near the place
      const [x, y, z] = at.map((v, i) => v + (this.eyeAt[i] - v) * t);
      if (y + 0.01 < over(x, z)) return true;
    }
    return false;
  }

  // A depth buffer the size of the canvas, remade when the canvas changes size.
  private depthView(): GPUTextureView {
    const { width, height } = this.gpu.canvas;
    if (!this.depth || this.depth.width !== width || this.depth.height !== height) {
      this.depth?.destroy();
      this.depth = this.gpu.device.createTexture({
        size: [width, height],
        format: DEPTH_FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
      });
    }
    return this.depth.createView();
  }

  // What the 3D sky and land are drawn into first where they are drawn
  // smaller than the picture (see SKY_SCALES and HOME_SCALES); null, straight
  // into the picture.
  private skySmaller(lowEye: boolean): SmallSky | null {
    if (this.drawnApart?.ready && !this.steadies) return this.skyLowTarget(WAVE_SCALES[this.level], CANYON_LOW_PIXELS);
    if (this.coast?.ready) return this.skyLowTarget(WAVE_SCALES[this.level], COAST_PIXELS[this.level]);
    if (this.wavy) return this.skyLowTarget(WAVE_SCALES[this.level], WAVE_PIXELS[this.level]);
    if (this.steadies) {
      return lowEye
        ? this.skyLowTarget(STEADY_SCALES[this.level], STEADY_PIXELS[this.level])
        : this.skyLowTarget(STEADY_HOME_SCALES[this.level], STEADY_HOME_PIXELS[this.level]);
    }
    if (lowEye) return this.skyLowTarget(SKY_SCALES[this.level], SKY_PIXELS);
    if (!this.is3d || !this.hilly) return null;
    const { width, height } = this.gpu.canvas;
    const [scale, most] = [HOME_SCALES[this.level], HOME_PIXELS[this.level]];
    return scale < 1 || width * height > most ? this.skyLowTarget(scale, most) : null;
  }

  // Whether the land is enlarged with what earlier frames showed of it. Not
  // the sea, whose waves and glitter never look the same twice; nor at Low, nor
  // on devices of the compatibility level, where it hasn't been tried.
  private get steadies(): boolean {
    return this.is3d && (this.hilly || !!this.drawnApart?.ready) && this.level > 1 && !this.gpu.compat;
  }

  // Sets the small picture to look to another side in this frame, and where
  // the last one looked from; which pictures to join it to.
  private steadied(low: SmallSky): Steady {
    const { device, canvas } = this.gpu;
    const { width, height } = canvas;
    let s = this.steady;
    if (!s || s.small !== low.texture || s.pictures[0].width !== width || s.pictures[0].height !== height) {
      this.dropSteady();
      const pictures = [0, 1].map(() =>
        device.createTexture({
          size: [width, height],
          format: STEADY_FORMAT,
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        }),
      );
      const joins = [1, 0].map((other) =>
        device.createBindGroup({
          layout: this.steadyPipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: this.steadyData } },
            { binding: 1, resource: low.texture.createView() },
            { binding: 2, resource: pictures[other].createView() },
            { binding: 3, resource: this.skySampler },
          ],
        }),
      );
      const shows = pictures.map((picture) =>
        device.createBindGroup({
          layout: this.steadyShowPipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: this.steadyData } },
            { binding: 2, resource: picture.createView() },
          ],
        }),
      );
      s = this.steady = { pictures, joins, shows, small: low.texture, aside: [0, 0], at: 0, land: '', view: null };
    }
    const land = `${this.settings.landscape} ${this.seasonShown} ${this.awaitsSky}`;
    const rays = this.lookData.subarray(LOOK_RAYS, LOOK_RAYS + 12);
    const [x, z, y] = this.sea;
    const view = [...rays, x, Math.max(y, 1e-3), z, 0];
    view[3] = view[7] = view[11] = 0;
    const was = s.land === land ? s.view : null;
    this.steadyTurn = (this.steadyTurn + 1) % STEADY_WAYS;
    const aside = [halton(this.steadyTurn + 1, 2) - 0.5, halton(this.steadyTurn + 1, 3) - 0.5];
    const jitter = [(aside[0] * 2) / low.texture.width, (aside[1] * 2) / low.texture.height];
    view[15] = was ? 1 : 0;
    // How much of the far snow glitters: less by a low sun, against whose colour each flash stands out more.
    const glittering = 0.22 + 0.43 * Math.min(Math.max((this.lookData[13] - 0.1) / 0.25, 0), 1);
    device.queue.writeBuffer(this.steadyData, 0, new Float32Array([...view, ...(was ?? view), ...jitter, this.lookData[LOOK_RAYS + 7], glittering]));
    device.queue.writeBuffer(this.look, LOOK_BYTES - 16, new Float32Array([...jitter, 1, this.cloudy]));
    s.view = view;
    s.land = land;
    s.aside = jitter;
    s.at = 1 - s.at;
    return s;
  }

  private dropSteady(): void {
    for (const picture of this.steady?.pictures ?? []) picture.destroy();
    this.steady = undefined;
  }

  // The sea with waves, if it is ready to be drawn in this frame: made when the sea
  // is first shown. Without all of WebGPU, it stays the flat one of birds.wgsl.
  afloat = false; // the quarry is on the water, so no mesh of it nor shadow is drawn there

  // Asks how high the waves stand at some points (x and z by turns, in eye heights),
  // and tells it for the `k`th of them: 0 on a flat sea.
  probeSea(points: ArrayLike<number>): void {
    this.wavy?.probe(points);
  }
  swellAt(k: number): number {
    const waves = this.wavy;
    return waves?.whole ? waves.heightAt(k) : 0;
  }
  private get wavy(): Sea | null {
    const coast = this.is3d && !this.gpu.compat && LANDSCAPES[this.settings.landscape] === 'Coast';
    if (!coast && (!this.atSea || this.flatSea)) return null;
    this.waves ??= new Sea(this.gpu, this.look, this.noise, drawCode(false, ['relief', 'trees']), DEPTH_FORMAT);
    this.waves.level = this.level;
    return this.waves.ready ? this.waves : null;
  }

  // The coast, while it is the landscape: made when it is first shown.
  private get coast(): Coast | null {
    if (!this.is3d || LANDSCAPES[this.settings.landscape] !== 'Coast') return null;
    return (this.coastal ??= new Coast(this.gpu, this.look, this.noise, [this.treeLook, this.treeMore], drawCode(this.gpu.compat, ['relief', 'trees', 'land']), DEPTH_FORMAT));
  }

  // The red canyons and the reedbed, so too. Without all of WebGPU they aren't drawn.
  private get drawnApart(): Canyon | Marsh | null {
    const land = LANDSCAPES[this.settings.landscape];
    if (!this.is3d || this.gpu.compat || (land !== 'Canyon' && land !== 'Marsh')) return null;
    const make = <T>(Land: new (...given: ConstructorParameters<typeof Canyon>) => T) =>
      new Land(this.gpu, this.look, this.noise, [this.treeLook, this.treeMore], drawCode(false, ['relief', 'trees', 'land']), DEPTH_FORMAT);
    return land === 'Canyon' ? (this.canyons ??= make(Canyon)) : (this.marshes ??= make(Marsh));
  }

  // Whether the land has hills and valleys near the eye.
  private get hilly(): boolean {
    const land = LANDSCAPES[this.settings.landscape];
    return land === 'Hills' || land === 'Mountains';
  }

  // Whether trees from the pictures stand on it.
  private get wooded(): boolean {
    return this.hilly || ['Coast', 'Canyon', 'Marsh'].includes(LANDSCAPES[this.settings.landscape]);
  }

  private skyLowTarget(scale: number, most: number): SmallSky {
    const { device, canvas, format } = this.gpu;
    scale = Math.min(scale, Math.sqrt(most / (canvas.width * canvas.height)));
    const width = Math.max(1, Math.ceil(canvas.width * scale));
    const height = Math.max(1, Math.ceil(canvas.height * scale));
    if (!this.skyLow || this.skyLow.texture.width !== width || this.skyLow.texture.height !== height) {
      this.skyLow?.texture.destroy();
      this.skyLow?.depth.destroy();
      const texture = device.createTexture({
        size: [width, height],
        format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      const group = device.createBindGroup({
        layout: this.skyBlitPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 7, resource: texture.createView() },
          { binding: 8, resource: this.skySampler },
        ],
      });
      const depth = device.createTexture({ size: [width, height], format: DEPTH_FORMAT, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
      this.skyLow = { texture, depth, group };
    }
    return this.skyLow;
  }

  private predators(): number {
    if (this.holdPredators) return 0;
    const n = Math.round(this.settings.predators);
    return Number.isFinite(n) ? Math.min(Math.max(n, 0), MAX_PREDATORS) : 0;
  }

  // The birds on the rocks take off from any bird of prey near.
  private stirColony(dt: number): void {
    const threats: number[][] = [];
    if (this.falcon) threats.push(this.falcon.pos);
    for (let k = this.falcon ? 1 : 0; k < this.predators(); k++) {
      const seen = this.predatorAt(k);
      if (seen) threats.push(seen.pos);
    }
    if (this.colony.update(dt, threats, SPECIES[this.kind].beat.rate)) this.gpu.device.queue.writeBuffer(this.nestingBirds, 0, this.colony.birds);
  }

  // The birds on the rocks, sorted by level of detail as the flock is (see
  // cull): of its kind, with the frame's own figures but for their number.
  private sortNesting(encoder: GPUCommandEncoder, kind: (typeof SPECIES_MESHES.kinds)[number]): void {
    const { device } = this.gpu;
    const params = new DataView(this.paramData.slice(0));
    const W = 68 + MAX_OBSTACLES * 4; // as in writeParams
    params.setUint32(7 * 4, COLONY.count, true);
    params.setFloat32((W + 34) * 4, 0, true); // none is a quarry
    // (With no place to rest, land_size would draw them as if flying.)
    if (params.getFloat32((W + 36) * 4, true) <= 0) params.setFloat32((W + 36) * 4, 1, true);
    device.queue.writeBuffer(this.nestingParams, 0, params.buffer);
    kind.lods.forEach(({ first, count }, level) => this.nestingData.set([count, 0, first, 0, 0], level * INDIRECT_WORDS));
    const { first, count } = kind.lods[1];
    this.nestingData.set([count, 0, first, 0, 0], SPECIES_LODS * INDIRECT_WORDS);
    device.queue.writeBuffer(this.nestingDraws, 0, this.nestingData);
    const cull = encoder.beginComputePass();
    cull.setPipeline(this.cullPipeline);
    cull.setBindGroup(0, this.nestingCull);
    cull.dispatchWorkgroups(Math.ceil(COLONY.count / WORKGROUP));
    cull.end();
  }

  private drawNesting(render: GPURenderPassEncoder): void {
    render.setBindGroup(0, this.nestingGroup);
    render.setIndexBuffer(this.speciesIndices, 'uint32');
    render.setPipeline(this.shadowPipeline);
    render.drawIndexedIndirect(this.nestingDraws, SPECIES_LODS * INDIRECT_WORDS * 4);
    render.setPipeline(this.speciesPipeline);
    for (let level = SPECIES_LODS - 1; level >= 0; level--) render.drawIndexedIndirect(this.nestingDraws, level * INDIRECT_WORDS * 4);
  }

  // How much bigger than a starling's this flock's world is: as much as its
  // birds are, so it keeps the same room between them in wingspans and fills
  // as much more of the sky (OrbitCamera stands back by part of it).
  get worldScale(): number {
    return this.world || 1;
  }

  private extent(): [number, number, number] {
    const aspect = this.gpu.canvas.width / this.gpu.canvas.height || 1;
    const w = this.worldScale;
    return this.is3d ? [this.round || EXTENT_3D[0] * w, EXTENT_3D[1] * w, this.round || EXTENT_3D[2] * w] : [aspect, 1, 0];
  }

  destroy(): void {
    this.fineBake?.abort();
    this.destroyed = true;
    for (const buffer of [...this.buffers, ...this.readbacks, ...this.predatorReadbacks]) buffer.destroy();
    this.depth?.destroy();
    this.clouds.destroy();
    this.skyLow?.texture.destroy();
    this.skyLow?.depth.destroy();
    this.dropSteady();
    this.steadyData.destroy();
    this.waves?.destroy();
    this.skerry?.destroy();
    this.marks?.destroy();
    this.fishLayer?.destroy();
    this.coastal?.destroy();
    this.canyons?.destroy();
    this.marshes?.destroy();
    this.land?.texture.destroy();
    this.rock.destroy();
    // The fine trees take seconds to bake: they are left to the next flock.
    if (this.treesIn && this.treesHere !== null && !this.treesSwap && !this.treeUploads.length && this.treeLook.width === FINE_WIDTH) {
      for (const texture of keptTrees?.atlas ?? []) texture.destroy();
      keptTrees = { device: this.gpu.device, atlas: [this.treeLook, this.treeMore], bare: this.treesHere, own: this.treesOwn };
    } else {
      this.treeLook.destroy();
      this.treeMore.destroy();
    }
    for (const texture of this.treeStaging) texture.destroy();
    this.noise.destroy();
    for (const { texture } of this.mirrors) texture.destroy();
    this.timer?.set.destroy();
    this.timer?.resolve.destroy(); // its readbacks, mapped, go with the device's garbage
  }

  // Scenery for the 2D sky, painted by the page over the whole screen: red
  // marks the far hills, green what stands nearer, blue the roost (fs_land
  // colours them from the sky). null takes it away. A mask that `scrolls`
  // (Migration) wraps round left to right, so it must be painted to tile.
  setLand(mask: HTMLCanvasElement | OffscreenCanvas | null, scrolls = false): void {
    const { device } = this.gpu;
    this.land?.texture.destroy();
    this.land = null;
    if (!mask) return;
    const texture = device.createTexture({
      size: [mask.width, mask.height],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    device.queue.copyExternalImageToTexture({ source: mask }, { texture }, [mask.width, mask.height]);
    const group = device.createBindGroup({
      layout: this.landPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.params } }, // the turbines, whose blades it draws
        { binding: 2, resource: { buffer: this.look } },
        { binding: 4, resource: texture.createView() },
        // Migration's scenery scrolls round and round: its mask is painted to tile.
        { binding: 5, resource: device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: scrolls ? 'repeat' : 'clamp-to-edge' }) },
      ],
    });
    this.land = { texture, group };
  }

  // The 3D wind under a sky as windy as `strength` (0 to 1), along x and z:
  // steady, with gusts that come and go, a few seconds each, at no steady
  // beat, and a way that veers a little back and forth.
  private windNow(strength: number, dt: number): [number, number] {
    if (strength <= 0) return [0, 0];
    this.gustClock += dt;
    const t = this.gustClock;
    const n = (Math.sin(t * 0.9) + 0.7 * Math.sin(t * 2.3 + 1.3) + 0.8 * Math.sin(t * 0.37 + 4.1)) / 2.5;
    const gust = Math.min(Math.max(n, 0) ** 1.5 / 0.75 ** 1.5, 1);
    const speed = strength * (WIND_SPEED + WIND_GUST * gust);
    const way = this.windWay + this.veer + 0.35 * Math.sin(t * 0.05) + 0.15 * Math.sin(t * 0.31 + 2);
    return [Math.cos(way) * speed, Math.sin(way) * speed];
  }

  // Field order must match Params in common.wgsl.
  private writeParams(dt: number, camera: View, light: Light): void {
    const s = this.settings;
    const aspect = this.gpu.canvas.width / this.gpu.canvas.height || 1;
    const extent = this.extent();
    // A real bird from the Kind menu is its own size beside a starling.
    // Each keeps its distance as a bird of its size would (see
    // sizeReference), seeing at least that far.
    // The flock is the same flock at any size, only larger: the distances
    // it keeps and sees grow with its birds, and so does how hard it holds
    // them, since its pull to the middle grows with distance too. Its speed
    // grows with it as well, so that it crosses its distances in the same
    // time: flying a starling's speed through a gull's distances, it would
    // turn back toward its neighbours too soon and bunch up. The speeds set
    // (each kind's own, see KIND_RULES) are a starling's.
    const real = this.kind >= 0 && !this.packs ? SPECIES_MESHES.kinds[this.kind].size : 1;
    const wingClear = this.packs ? 0 : WING_CLEAR * s.birdSize * real;
    const scale = real * (this.sizeReference > 0 ? s.birdSize / this.sizeReference : 1);
    const space = s.separationRadius * scale;
    // It sees at least as far as its wingspan, too (WING_CLEAR).
    const view = Math.max(s.viewRadius * scale, 1.5 * space, 1.2 * wingClear);
    const starling = !this.packs && BIRD_COLOURS.find((b) => b.colour === s.birdColour)?.name === 'Starling';
    const nearest = starling && s.nearest > 0;
    const sight = starling && s.sight > 0;
    // On the flat there is hardly room for it: the birds are no less even, and touch wings more.
    const loose = starling && s.loose > 0 && this.is3d;
    let cell = nearest || sight || loose ? NEAREST_REACH * view : view;
    const cellsAlong = (half: number) => Math.max(1, Math.ceil((2 * half) / cell));
    let grid = extent.map(cellsAlong);
    while (grid[0] * grid[1] * grid[2] > MAX_CELLS) {
      cell *= 1.25;
      grid = extent.map(cellsAlong);
    }
    this.cells = grid[0] * grid[1] * grid[2];

    const v = new DataView(this.paramData);
    const f = (i: number, x: number) => v.setFloat32(i * 4, x, true);
    const u = (i: number, x: number) => v.setUint32(i * 4, x, true);
    const f3 = (i: number, xyz: readonly number[]) => xyz.forEach((x, k) => f(i + k, x));
    f3(0, extent);
    f(3, dt);
    grid.forEach((n, k) => u(4 + k, n));
    u(7, this.count);
    f(8, cell);
    f(9, view);
    f(10, space);
    f(11, s.separation * scale);
    f(12, s.alignment);
    f(13, s.cohesion);
    f(14, s.minSpeed * real);
    f(15, Math.max(s.minSpeed, s.maxSpeed) * real);
    f(16, s.edgeMargin * this.worldScale);
    f(17, s.edgeTurn);
    f(18, s.birdSize * real);
    f(19, this.time);

    // Drawing: from below in 2D; through the orbiting camera in 3D, where
    // the far side of the box fades toward the sky.
    new Float32Array(this.paramData, 80, 16).set(this.is3d ? camera.viewProj(aspect) : flatView(aspect));
    if (this.is3d) {
      f3(36, [0, 1, 0]); // up
      f(39, WING_BEAT);
      f3(40, camera.eye);
      // (A leap of the camera from one place to another is no speed.)
      const moved = camera.eye.map((x, k) => (dt > 0 && this.eyeAt ? (x - this.eyeAt[k]) / dt : 0));
      this.eyeMoves = Math.hypot(...moved) < 3 ? (moved as [number, number, number]) : [0, 0, 0];
      this.eyeAt = [...camera.eye];
      f(43, 0.6); // fog
      f(44, camera.distance - 0.5 * this.worldScale);
      f(45, camera.distance + 3 * this.worldScale);
      f(46, camera.boxAlpha);
      this.showBox = camera.boxAlpha > 0;
    } else {
      f3(36, [0, 0, 1]);
      f(39, WING_BEAT_2D);
      f3(40, [0, 0, 0]);
      f(43, 0);
      f(44, 0);
      f(45, 1);
      f(46, 0);
      this.showBox = false;
    }

    u(47, this.predators());
    // The pointer, while it hunts: in 2D a point, in 3D the line of sight
    // from the eye through it.
    const cursor = !this.is3d && this.cursor;
    const ray = this.is3d ? camera.huntRay(aspect) : null;
    f3(48, ray ? camera.eye : cursor ? [cursor[0], cursor[1], 0] : [0, 0, 0]);
    f(51, ray ? 1 : cursor ? Math.max(this.cursorStrength, 0) : 0);
    f3(56, ray ?? [0, 0, 0]);
    f(59, s.fearRadius * this.worldScale);
    // The sun, which hawks keep at their backs and which dazzles the flock
    // (3D, by day only).
    f3(60, light.dir);
    f(63, this.is3d && !light.moon ? light.strength : 0);
    f(52, this.is3d ? FEAR_RADIUS_3D : FEAR_RADIUS);
    f(53, Math.max(FLEE, FLEE_OVER_SEPARATION * s.separation));
    f(54, HUNT_SPEED * Math.max(s.minSpeed, s.maxSpeed) * real);
    f(55, (this.is3d ? PREDATOR_SIZE_3D : PREDATOR_SIZE) * s.birdSize);
    const zone = this.is3d ? null : this.zone;
    f3(64, zone ?? [0, 0, 0]);
    f(67, zone ? Math.max(this.roost, 0.01) : 0);
    for (let k = 0; k < MAX_OBSTACLES; k++) {
      const o = this.is3d ? undefined : this.obstacles[k];
      f3(68 + k * 4, o ? [o.x, o.y, o.radius] : [0, 0, 0]);
      f(71 + k * 4, o ? KIND[o.kind] + (o.kind === 'turbine' ? turbineTurn(o, this.time) : 0) : 0);
    }
    const W = 68 + MAX_OBSTACLES * 4; // where the wind starts
    const wind = this.wind; // in 3D along x and z
    f(W, wind[0]);
    f(W + 1, wind[1]);
    f(W + 2, this.aired[0]);
    f(W + 3, this.aired[1]);
    const fa = this.falcon;
    f(W + 4, fa ? (fa.diving ? 2 : 1) : 0); // 2 while it attacks, the only time it catches
    f(W + 5, fa?.reach ?? 0);
    f(W + 6, fa?.crowd ?? 0);
    f(W + 7, fa?.cooldown ?? 0);
    const r = this.is3d ? null : this.run;
    f(W + 8, r?.control ?? 0);
    f(W + 9, r?.joinReach ?? 0);
    f(W + 10, r?.avoid ?? 1);
    f(W + 11, r?.ground ?? -10);
    f(W + 12, r?.goal[0] ?? 0);
    f(W + 13, r?.goal[1] ?? 0);
    f(W + 14, r?.pull[0] ?? 0);
    f(W + 15, r?.pull[1] ?? 0);
    f(W + 16, r?.climb ?? 0);
    f(W + 17, r?.climbPull ?? 0);
    f(W + 18, r?.scroll[0] ?? 0);
    f(W + 19, r?.scroll[1] ?? 0);
    f(W + 20, wingClear);
    f(W + 21, nearest ? 1 : 0);
    f(W + 22, starling && s.roost > 0 ? 1 : 0);
    f(W + 23, sight ? 1 : 0);
    f(W + 24, starling && s.waver > 0 ? 1 : 0);
    f(W + 25, starling && s.arcs > 0 ? 1 : 0);
    f(W + 26, starling ? s.copyTurns : 0);
    f(W + 27, loose ? 1 : 0);
    f(W + 28, starling && this.is3d && s.level > 0 ? 1 : 0);
    f(W + 29, fa?.swoop ?? 1e3);
    f(W + 30, fa?.chase ?? 0);
    f(W + 31, fa?.chaseUp ?? 0);
    f(W + 32, this.kind >= 0 && !this.packs ? SPECIES[this.kind].beat.rate : 0);
    f(W + 33, this.is3d ? this.round : 0);
    f(W + 34, this.is3d ? this.quarry * PREDATOR_SIZE_3D * s.birdSize : 0);
    const atSkerries = LANDSCAPES[s.landscape] === 'Sea';
    f(W + 35, atSkerries ? SKERRY_SIZE : GROUND_SIZE);
    const places = this.is3d ? this.rests : null;
    f(W + 36, places ? (places.length ? Math.min(places.length, MAX_RESTS) : -1) : 0);
    f(W + 37, atSkerries ? REST_AFTER_SEA : REST_AFTER);
    f(W + 38, places?.some(({ perches }) => perches.some((v) => v[3] < 15)) ? LOAF_FOR : REST_FOR);
    f(W + 39, this.restShare);
    for (let k = 0; k < MAX_RESTS; k++) {
      const { at, wide, perches } = (this.is3d ? (places ?? this.trodden)?.[k] : null) ?? NOWHERE;
      const o = W + 40 + k * 8;
      f3(o, at);
      f(o + 3, wide);
      f(o + 4, perches.length);
      perches.forEach((perch, n) => perch.forEach((v, i) => f(W + 40 + MAX_RESTS * 8 + (k * PERCHES + n) * 4 + i, v)));
    }
    this.gpu.device.queue.writeBuffer(this.params, 0, this.paramData);
  }
}

// Something in the 2D sky that birds fly round: a balloon, a ball at (x, y);
// a tower standing up from below the screen, its rounded top at (x, y); or a
// wind turbine, its mast up to its hub at (x, y) and its blades `radius` long,
// turning clockwise at `spin` radians a second from `phase`.
export interface Obstacle {
  kind: 'balloon' | 'tower' | 'turbine' | 'hanging'; // hanging: a tower down from above the screen, its rounded foot at (x, y)
  x: number;
  y: number;
  radius: number;
  spin?: number;
  phase?: number;
}

const KIND = { balloon: 1, tower: 2, turbine: 3, hanging: 5 } as const; // as in common.wgsl

// How far a turbine's blades have turned at `time`, as a fraction of a turn.
export function turbineTurn(o: Obstacle, time: number): number {
  const turns = ((o.phase ?? 0) - (o.spin ?? 0) * time) / (Math.PI * 2);
  return turns - Math.floor(turns);
}

function groupedBirds(count: number, s: FlockSettings, groups: FlockGroup[]): Float32Array {
  const data = new Float32Array(count * 8);
  for (let i = 0; i < count; i++) {
    const g = groups[i % groups.length];
    const speed = s.minSpeed + Math.random() * (s.maxSpeed - s.minSpeed);
    const angle = g.heading + (Math.random() - 0.5) * 0.6;
    // Evenly through a ball, squashed to the group's height.
    const at = Math.random() * Math.PI * 2;
    const up = Math.random() * 2 - 1;
    const out = Math.cbrt(Math.random());
    const flat = Math.sqrt(1 - up * up) * out * g.radius;
    data.set([
      g.x + Math.cos(at) * flat, g.y + up * out * g.tall, g.z + Math.sin(at) * flat, Math.random() * Math.PI * 2,
      Math.cos(angle) * speed, (Math.random() - 0.5) * 0.1 * speed, Math.sin(angle) * speed,
    ], i * 8);
  }
  return data;
}

// Birds scattered through the world, each flying a random way. In 2D (where
// the extent's z is 0) they stay flat: z and its velocity are 0.
function randomBirds(count: number, extent: [number, number, number], s: FlockSettings, start?: FlockStart | FlockGroup[], round = false): Float32Array {
  if (Array.isArray(start)) return groupedBirds(count, s, start);
  const data = new Float32Array(count * 8);
  const flat = extent[2] === 0;
  for (let i = 0; i < count; i++) {
    const speed = s.minSpeed + Math.random() * (s.maxSpeed - s.minSpeed);
    const angle = start ? start.heading + (Math.random() - 0.5) * 0.6 : Math.random() * Math.PI * 2;
    // A random direction: on the circle in 2D, on the sphere in 3D.
    const z = flat ? 0 : Math.random() * 2 - 1;
    const r = Math.sqrt(1 - z * z);
    const o = i * 8;
    if (start) {
      // Evenly over the disc.
      const at = Math.random() * Math.PI * 2;
      const out = start.radius * Math.sqrt(Math.random());
      data[o] = start.x + Math.cos(at) * out;
      data[o + 1] = start.y + Math.sin(at) * out;
    } else {
      data[o] = (Math.random() * 2 - 1) * extent[0];
      data[o + 1] = (Math.random() * 2 - 1) * extent[1];
    }
    data[o + 2] = (Math.random() * 2 - 1) * extent[2];
    if (round && !flat) {
      // Evenly over the circle.
      const at = Math.random() * Math.PI * 2;
      const out = extent[0] * Math.sqrt(Math.random());
      data[o] = Math.cos(at) * out;
      data[o + 2] = Math.sin(at) * out;
    }
    data[o + 3] = Math.random() * Math.PI * 2; // wing phase
    data[o + 4] = Math.cos(angle) * r * speed;
    data[o + 5] = Math.sin(angle) * r * speed;
    data[o + 6] = z * speed;
  }
  return data;
}

// Birds of prey, each cruising in to the middle from somewhere near
// the edge of the world. In 2D the extent's z is 0, so they stay flat.
function randomPredators(extent: [number, number, number]): Uint32Array {
  const data = new ArrayBuffer(MAX_PREDATORS * PREDATOR_BYTES);
  const f = new Float32Array(data);
  const u = new Uint32Array(data);
  const flat = extent[2] === 0;
  const hunters = RAPTORS.flatMap((r, k) => (r.fisher ? [] : [k])); // those that hunt birds
  const first = Math.floor(Math.random() * hunters.length); // a lone hunter is any of them
  for (let k = 0; k < MAX_PREDATORS; k++) {
    const o = (k * PREDATOR_BYTES) / 4;
    const side = Math.random() * Math.PI * 2;
    // pos, wing phase
    f.set([Math.cos(side) * extent[0], flat ? Math.sin(side) : 0.9 * extent[1], flat ? 0 : Math.sin(side) * extent[2]], o);
    f[o + 3] = Math.random() * Math.PI * 2;
    // vel (picked up within a second), seconds before it may first attack
    f[o + 7] = 0.5 + Math.random() * 2;
    // where it cruises to first: toward the middle, up high in 3D
    f.set([(Math.random() - 0.5) * extent[0], flat ? (Math.random() - 0.5) * extent[1] : 0.85 * extent[1], (Math.random() - 0.5) * extent[2]], o + 8);
    f[o + 11] = 1; // CRUISING
    u[o + 13] = (Math.random() * 0xffffffff) >>> 0; // seed
    u[o + 14] = !flat && Math.random() < 0.75 ? 1 : 0; // STOOP (its usual way, in 3D) or CHASE
    u[o + 18] = hunters[(k + first) % hunters.length]; // each kind by turns
  }
  return u;
}
