// The kinds of bird of prey: one record each, with all that tells one from
// another but its plumage, which is painted in birds.wgsl (see fs_predator).
// Everything else goes by a kind's number, its place in RAPTORS: the shaders
// have the figures they need of each as a table (see raptorTable).
//
// To add a kind: its id in RaptorId, its record in RAPTORS (its wingbeat from
// docs/raptor-wingbeats.md), its Shape in raptor-mesh.ts and its plumage in
// birds.wgsl. FlockSim's own birds of prey
// are then of that kind too, by turns with the others, and Falcon 3D offers it
// to the player.

import { FALCON, GOSHAWK, HAWK, HOBBY, MERLIN, SPARROWHAWK, EAGLE, SEA_EAGLE, BALD_EAGLE, GYRFALCON, SAKER, LANNER, OSPREY, HARRIER, type Shape } from './raptor-mesh';

export type RaptorId = 'hawk' | 'falcon' | 'goshawk' | 'hobby' | 'merlin' | 'sparrowhawk' | 'eagle' | 'seaeagle' | 'bald' | 'gyrfalcon' | 'saker' | 'lanner' | 'osprey' | 'harrier';
export type Land = 'Hills' | 'Sea' | 'Mountains' | 'City';
export type Quarry = 'Starling' | 'Rook' | 'Jackdaw' | 'Swift' | 'Sparrow' | 'Pigeon' | 'Gull' | 'Woodpigeon' | 'White-throated swift' | 'Coot' | 'Young coot';
// How usual something is of the real bird: left out, it does not happen.
type Usual = 'real' | 'rare';

// How it flies in the player's hands (Falcon 3D), in world units and seconds.
export interface Flight {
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
  // Its attacks, besides the dive every kind makes: only those the real bird
  // is known for (docs/ideas-world-and-predators.md, section 6).
  // Chasing a bird about level with it, faster than it cruises, if it does.
  sprint?: {
    speed: number; // faster than a fleeing bird, slower than a dive
    gather: number; // how quickly it gets up to it (a second)
    time: number; // seconds that tire out rested wings
    up: number; // the steepest it chases a bird upward, radians
  };
  swoop: boolean; // whether it takes a bird above it, pulling up out of a dive
}

// How it hunts by itself (see hunt in flock.wgsl): speeds of hunt_speed, turns
// how quickly it comes round (per second).
interface Hunt {
  cruiseSpeed: number; // a slow glide, slower than the flock
  cruiseTurn: number;
  attackTurn: number; // toward its prey
  stoopSpeed: number; // at the steepest of a dive
  stoopTurn: number; // diving, it turns less sharply
  stoopChance: number; // in 3D, the share of its attacks that are stoops
}

// A wingbeat: how far above and below level its wings reach, in degrees, from
// the shoulder to the tip, and beats a second.
interface Beat {
  up: number;
  down: number;
  rate: number;
}

export interface Raptor {
  id: RaptorId; // as the player's choice is stored
  name: string;
  many: string;
  way: string; // what Falcon 3D's briefing says of it
  // On the hunt, for its button. Drawn level, `tip` turns it.
  picture: { box: string; tip: string; path: string };
  shape: Shape;
  size: number; // its length, of a bird of prey's as each mode has it (PREDATOR_SIZE in flock.ts)
  // How the real bird beats its wings flying level, and at its hardest, climbing
  // steeply or chasing. The games show it beating them in steep climbs, between
  // the two by how steep, and sprinting or carrying a bird off at its hardest, and slower (BEAT_PACE). From the table in
  // docs/raptor-wingbeats.md, which has the birds still to come too.
  beat: { level: Beat; hard: Beat };
  // Cruising on the level most kinds only glide in the games. One that beats its
  // wings there too, in short bursts between long glides, does so once in this
  // many seconds (cruise_flapping in common.wgsl).
  cruiseBeats?: number;
  // How far above level it holds its wings gliding, in degrees, from the
  // shoulder to the tip; below 0, under it. Its wrists stand a little higher
  // (Shape.wingArch), so the tips droop from there. From the same document.
  glide: number;
  // The same soaring: circling, its wings and tail spread wide. Its arch is as
  // it glides, unless `soarArch` has it otherwise: below 0 its wrists hang under
  // that line and the tips turn up.
  soar: number;
  soarArch?: number;
  // How far it draws its hands back at the wrist to glide, as a share of how
  // far it does at the top of a beat (WRIST_BACK in birds.wgsl).
  drawn: number;
  hunt: Hunt;
  flight: Flight;
  // Where the real bird hunts flying birds, and which: from the tables in
  // docs/ideas-world-and-predators.md. Nothing goes by `prey` yet: every kind
  // hunts whatever flies.
  fisher?: boolean; // it takes fish, not birds: no hunter of flocks, and not to be chosen
  lands: Partial<Record<Land, Usual>>;
  prey: Partial<Record<Quarry, Usual>>;
}

// A hawk's broad wings turn it tightly and lift it well, but its dive is
// slower; a falcon's pointed ones make it fast, and fastest in a long, steep
// dive, and it stoops more often, but it turns wide and climbing slows it more.
// A goshawk's short wings and long tail turn it very tightly, and it goes
// straight at its prey in a short burst, seldom stooping; but it soon tires,
// and its dive is weak. A hobby, a small light falcon, is nearly as fast
// as the falcon on the level and turns nearly as tightly as the hawk, and it can
// keep climbing longest; its dive is between theirs. (Neither its speed nor its
// turns were found measured: these figures are judged from what is written of it.)
// A merlin, the smallest, turns more tightly than the hobby and gathers speed
// faster, and it follows a bird through every turn; its dive is weaker. (Judged
// the same way.)
// A sparrowhawk, a small goshawk in its build, turns tightest of all and is off
// the quickest, but its burst is over soonest, though it is soon rested; its
// dive is the weakest, and it does not swoop up out of one.
// Of the large falcons, the gyrfalcon is slow to get going but fastest and
// longest on the level; the saker is quicker off and sooner tired; the lanner
// is the lightest and turns tightest of the three.
// All but the hawk and the eagles also chase birds on the level, the sparrowhawk and the
// goshawk in the shortest bursts, the hobby, the merlin and the gyrfalcon the longest. The hawk, a buzzard in
// effect, only drops on birds below it, by itself too (stoopChance 1). The player's
// eagles do the same.
export const RAPTORS: Raptor[] = [
  {
    id: 'hawk',
    name: 'hawk',
    many: 'hawks',
    way: 'Turns tightly and climbs well, but dives slower. It only drops on birds below it.',
    // Charging, its broad wings thrown up and its talons reaching ahead.
    picture: { box: '0 -2 100 92', tip: '', path: 'M20.1 2.0L21.6 2.7L28.4 9.8L29.2 9.1L29.2 8.8L28.5 7.5L27.9 5.2L29.5 6.1L29.9 6.6L30.2 7.2L34.0 12.7L34.0 13.1L34.3 13.4L35.9 15.7L41.0 22.3L45.5 27.5L48.1 31.1L49.0 32.9L50.2 36.7L51.5 40.0L53.6 43.9L54.2 45.8L54.5 46.2L54.9 46.3L58.6 43.0L60.7 41.8L61.0 41.2L62.7 39.3L64.8 37.9L65.9 37.8L66.4 38.0L66.7 38.4L67.7 38.4L68.3 39.0L68.6 40.2L68.2 39.8L67.8 39.9L68.0 41.0L67.8 43.2L70.4 40.7L72.4 38.3L73.2 36.6L73.2 35.7L73.4 35.5L73.3 35.0L74.0 33.8L74.5 32.2L74.3 32.1L74.3 31.6L75.4 29.3L75.2 28.5L75.9 27.3L76.0 26.4L76.9 22.9L78.8 17.9L79.6 14.1L80.4 14.0L79.9 16.9L80.0 17.3L80.9 14.0L81.5 10.9L81.8 9.5L82.0 9.5L82.4 9.8L82.4 10.8L81.7 14.2L81.8 14.6L82.6 11.5L83.0 8.4L83.4 6.5L83.6 6.3L83.9 6.7L84.2 5.2L84.6 5.5L84.9 5.9L85.0 6.8L84.8 10.5L85.2 11.6L85.3 13.0L86.2 11.8L86.4 11.6L86.5 11.8L86.2 12.3L85.8 14.2L84.8 21.5L84.2 25.1L82.8 29.6L80.4 34.4L77.7 38.7L72.1 46.2L68.2 50.9L66.1 53.1L66.7 53.1L67.0 53.4L66.9 53.8L63.3 57.6L63.6 58.3L64.0 58.3L68.0 57.3L68.3 53.7L69.0 53.2L69.9 53.7L70.8 51.7L71.4 51.4L71.8 51.4L72.1 51.8L72.1 52.6L71.8 52.3L70.4 55.9L72.1 54.8L73.0 54.5L73.5 54.6L73.6 55.0L72.9 55.9L72.4 56.0L69.8 58.1L70.3 59.5L70.7 60.5L71.0 60.4L71.6 59.6L71.4 60.7L71.2 61.1L70.7 61.4L70.4 61.4L69.6 60.8L68.5 58.8L65.7 59.6L65.6 60.6L65.0 61.1L64.4 61.0L63.6 60.2L62.1 60.6L60.1 61.9L58.9 62.4L57.1 65.3L56.1 66.5L55.9 67.1L55.0 83.6L54.2 84.2L53.6 84.3L53.1 84.1L51.8 85.0L50.5 84.7L49.3 85.4L47.8 85.2L46.7 85.8L45.2 85.5L44.8 85.8L43.9 86.0L43.1 85.5L41.6 85.8L41.0 85.4L39.5 85.8L38.7 85.2L37.1 85.3L36.6 84.6L35.1 84.8L34.4 83.9L33.0 84.0L32.5 83.2L31.3 83.2L31.2 83.0L31.0 82.4L33.4 78.7L40.6 69.2L44.4 64.6L44.9 62.1L42.6 61.9L41.4 60.5L41.2 59.5L40.7 59.4L39.6 58.5L39.3 57.6L39.3 57.0L38.8 57.0L37.9 56.3L37.4 55.4L37.4 54.5L36.6 54.3L35.8 53.4L35.5 52.7L35.6 51.8L35.2 51.7L34.3 50.7L33.9 49.6L34.0 48.9L33.7 48.9L33.4 48.7L32.7 47.6L32.3 46.5L32.4 46.0L31.9 45.8L31.0 44.0L30.9 42.8L30.6 42.7L29.6 40.8L29.6 39.4L29.0 39.1L28.4 38.2L28.2 37.0L28.3 36.2L27.5 35.6L27.0 34.9L26.9 33.9L27.0 32.9L26.7 32.9L26.4 32.6L25.6 31.4L25.5 30.4L25.6 29.7L25.2 29.5L24.2 27.9L24.2 26.5L23.9 26.5L23.7 26.3L22.9 24.7L22.8 23.6L22.5 23.4L20.8 19.9L21.1 19.3L16.3 14.0L16.3 13.9L13.4 10.9L15.8 10.9L19.8 14.5L20.0 14.5L21.0 15.6L21.2 15.6L22.5 17.0L22.8 17.2L22.9 17.1L20.0 13.6L14.7 8.0L14.0 6.2L14.0 6.0L14.2 6.0L15.9 6.7L23.9 14.1L24.1 14.1L24.6 14.8L24.9 14.6L16.8 5.2L16.1 3.2L16.1 2.9L16.3 2.9L17.9 3.7L18.4 4.2L18.6 4.2L26.6 12.3L26.9 12.1L20.8 4.8L20.5 4.1z' },
    shape: HAWK,
    size: 1,
    beat: { level: { up: 27, down: 40, rate: 4 }, hard: { up: 42, down: 70, rate: 4.9 } },
    glide: -2,
    soar: 1,
    soarArch: 0.03,
    drawn: 0.6,
    hunt: { cruiseSpeed: 0.3, cruiseTurn: 1.3, attackTurn: 3.2, stoopSpeed: 1.9, stoopTurn: 2.0, stoopChance: 1 },
    flight: { cruise: 0.38, dive: 0.78, drop: 0.4, turn: 2.2, diveTurn: 1.6, climb: 0.7, climbLoss: 0.22, climbTime: 7, levelRest: 14, glideRest: 6, swoop: false },
    lands: { Hills: 'rare', Mountains: 'rare', City: 'rare' },
    prey: { Starling: 'rare', Rook: 'rare', Jackdaw: 'rare', Sparrow: 'rare', Pigeon: 'rare' },
  },
  {
    id: 'falcon',
    name: 'falcon',
    many: 'falcons',
    way: 'Dives the fastest, but turns wide and climbs slowly. It can chase a bird level with it for a short while.',
    // In a dive, its pointed wings folded back.
    picture: { box: '0 -2 100 92', tip: '', path: 'M75.0 2.1L76.1 4.8L76.7 7.8L76.8 7.4L76.5 5.4L77.0 3.5L79.6 14.4L81.5 20.9L81.4 21.6L80.9 22.0L81.0 22.4L87.7 41.7L88.3 44.2L89.1 49.3L89.1 53.0L87.3 58.7L87.5 60.1L87.5 62.9L87.0 65.5L86.3 67.0L85.3 68.5L84.5 69.3L83.2 69.9L83.5 72.7L84.3 74.6L85.9 76.9L86.3 78.5L86.1 81.2L85.7 82.2L85.6 84.4L85.0 85.4L84.2 86.0L83.5 86.0L83.9 85.2L83.2 84.7L82.8 83.9L82.2 83.8L81.0 83.1L78.0 80.2L75.7 78.4L75.1 77.7L71.0 75.5L66.4 70.2L64.6 67.9L63.9 66.6L61.2 64.1L59.6 62.0L56.2 58.8L52.3 55.7L49.5 52.8L48.8 51.8L43.6 46.2L38.9 40.3L32.7 32.8L24.5 23.8L24.5 23.7L22.4 21.6L22.4 21.4L19.0 18.0L18.8 17.7L18.7 16.4L16.3 13.4L13.6 9.5L12.1 7.6L12.1 7.2L12.0 7.3L12.1 7.1L11.4 6.1L11.1 5.9L11.2 5.7L13.0 7.4L13.9 8.7L17.1 12.1L17.1 12.3L17.7 12.8L17.7 12.7L15.0 9.4L13.3 6.8L13.4 6.6L15.4 8.5L17.2 10.8L17.1 10.4L15.6 8.4L15.6 8.3L15.8 8.3L17.6 9.8L19.2 11.9L19.3 11.8L18.4 10.7L18.6 10.6L18.9 11.0L20.3 11.9L21.1 12.9L22.6 14.1L24.3 15.2L25.5 15.6L25.8 16.1L25.6 16.7L26.1 17.6L26.5 17.6L28.2 18.4L28.9 19.1L29.7 20.5L30.0 20.5L31.7 21.6L32.5 22.3L33.2 23.6L35.4 25.1L36.2 25.9L36.5 26.5L39.6 29.1L40.5 30.4L42.2 31.4L43.6 33.3L44.3 33.5L45.5 34.4L46.7 36.2L48.0 36.8L48.0 37.0L50.0 39.1L50.3 39.6L51.0 39.9L51.2 40.2L51.3 39.9L50.9 39.1L50.5 37.2L49.9 35.5L49.9 34.0L50.6 34.8L50.9 35.4L51.1 35.2L51.6 35.8L52.9 38.2L53.4 39.6L54.0 40.0L54.1 39.6L52.0 33.6L51.6 32.1L47.0 23.7L44.6 20.0L43.8 17.1L43.8 16.6L44.3 16.4L44.3 15.3L44.9 15.5L45.2 15.0L45.9 15.4L46.6 15.3L47.6 16.2L48.5 16.4L51.1 18.9L51.3 18.9L53.4 21.3L57.3 27.4L59.9 31.9L61.7 35.2L63.0 38.3L69.0 44.7L69.2 43.9L69.7 43.3L70.3 43.3L70.1 43.0L70.1 41.6L70.6 40.9L71.1 40.8L70.9 40.4L70.9 38.3L71.1 37.9L71.4 37.9L71.1 37.2L71.1 35.9L70.9 35.2L71.0 34.7L71.4 34.6L71.4 34.4L71.1 33.9L70.9 31.8L71.1 31.4L71.6 31.3L71.0 29.5L71.0 28.5L71.2 28.1L71.7 27.9L71.4 27.7L70.8 26.1L70.9 25.1L71.0 24.8L71.3 24.8L71.4 24.6L70.9 23.8L70.5 22.3L70.6 21.7L70.9 21.2L70.7 20.9L70.2 19.0L70.2 18.5L70.6 18.1L70.3 17.8L70.1 16.1L70.1 15.3L70.5 15.3L70.1 13.0L70.3 12.5L70.7 12.4L70.5 10.8L70.9 10.0L71.1 9.2L71.5 9.4L71.6 7.7L71.8 7.7L72.6 9.4L72.4 7.7L72.5 5.0L73.7 7.2L73.3 5.2L73.5 3.4L73.7 3.4L74.6 5.6L75.5 8.9L74.9 4.6z' },
    shape: FALCON,
    size: 1,
    beat: { level: { up: 28, down: 44, rate: 5.1 }, hard: { up: 45, down: 62, rate: 5.9 } },
    glide: -2,
    soar: 4,
    soarArch: -0.04,
    drawn: 0.9,
    hunt: { cruiseSpeed: 0.37, cruiseTurn: 1.0, attackTurn: 2.4, stoopSpeed: 2.6, stoopTurn: 1.5, stoopChance: 0.9 },
    flight: { cruise: 0.44, dive: 0.9, drop: 0.65, turn: 1.7, diveTurn: 1.1, climb: 0.55, climbLoss: 0.35, climbTime: 6, levelRest: 12, glideRest: 5, sprint: { speed: 0.68, gather: 1.8, time: 3.5, up: 0.15 }, swoop: true },
    lands: { Hills: 'real', Sea: 'real', Mountains: 'real', City: 'real' },
    prey: { Starling: 'real', Rook: 'rare', Jackdaw: 'real', Swift: 'real', Sparrow: 'rare', Pigeon: 'real', Gull: 'rare' },
  },
  {
    id: 'goshawk',
    name: 'goshawk',
    many: 'goshawks',
    way: 'Turns very tightly, but tires soon and dives slowly. Its burst after a bird level with it is quick and short.',
    // Banking, seen from beneath.
    picture: { box: '0 -2 100 92', tip: '', path: 'M90.8 2.1L90.9 2.3L89.3 6.2L87.3 9.6L88.2 8.7L90.1 5.9L93.2 3.5L93.6 2.9L93.8 2.9L93.8 3.1L92.0 7.1L89.7 10.8L91.0 9.3L92.4 7.2L96.1 4.4L93.2 10.1L90.9 13.4L90.4 13.8L90.5 14.0L91.7 12.9L93.0 11.0L96.9 8.6L94.2 12.9L93.9 13.5L92.4 15.6L92.6 15.7L94.3 14.8L94.5 14.9L92.7 17.6L92.3 19.0L91.8 19.9L90.4 20.7L89.7 21.9L88.5 23.1L85.8 26.8L81.2 32.5L78.2 35.5L70.6 41.1L66.7 44.4L62.4 48.5L59.9 50.3L60.1 51.0L61.4 52.3L62.3 52.9L62.6 53.6L63.0 56.6L64.0 58.7L63.9 59.9L63.3 59.9L62.9 59.6L62.2 59.5L61.4 58.8L60.2 58.7L58.4 58.1L56.8 57.2L55.6 56.3L54.0 55.8L52.0 57.9L51.8 57.9L47.7 61.7L47.5 61.7L43.3 65.9L43.3 66.1L40.9 68.5L40.1 69.6L37.5 72.2L32.0 76.0L25.7 79.8L23.9 81.1L22.9 81.5L22.2 82.5L21.8 82.7L20.5 82.7L17.6 84.2L17.5 83.9L18.3 82.7L18.1 82.6L16.3 83.6L15.1 83.9L11.1 85.9L13.4 82.7L14.9 82.0L15.8 81.3L15.5 81.2L14.2 82.2L11.7 83.4L6.3 85.4L9.1 82.3L11.3 81.2L12.3 80.5L11.7 80.7L8.6 82.2L4.2 83.6L7.2 80.5L8.9 79.8L11.2 78.3L11.1 78.2L8.0 79.7L3.1 81.2L6.3 78.1L6.6 78.1L9.4 76.5L9.2 76.4L5.3 78.1L4.9 78.1L7.7 75.0L9.5 74.0L10.7 72.7L11.1 72.6L11.4 71.4L11.9 70.9L12.5 70.8L12.4 70.2L12.7 69.5L13.5 68.9L14.0 69.0L13.9 68.4L14.3 67.6L14.7 67.1L15.3 67.0L15.2 66.6L15.7 65.8L16.3 65.2L16.7 65.2L16.7 64.3L17.4 63.3L18.0 63.2L18.0 62.5L18.4 61.7L18.8 61.3L19.3 61.3L19.3 60.7L19.8 59.7L20.4 59.4L20.8 59.5L20.7 59.2L21.0 58.4L21.7 57.7L22.3 57.7L22.3 57.1L23.0 56.3L24.0 56.1L24.0 55.4L24.6 54.6L25.0 54.4L25.7 54.5L25.6 54.1L26.5 52.8L27.3 52.7L27.2 52.4L27.5 52.0L28.2 51.3L29.0 51.2L29.0 50.6L30.0 49.7L30.8 49.6L30.9 49.0L31.4 48.5L31.9 48.1L32.7 48.1L32.7 47.6L33.2 47.1L34.0 46.7L34.5 46.8L34.5 46.4L35.3 45.6L35.8 45.4L36.6 45.5L39.4 43.8L39.2 43.4L37.6 42.1L36.2 40.2L34.2 39.0L33.9 38.5L21.1 28.7L20.6 25.7L21.4 25.0L21.5 23.8L22.5 23.2L23.2 22.0L24.1 21.7L24.9 20.7L26.2 20.6L27.0 19.9L30.4 20.3L41.3 31.4L44.5 35.3L47.0 36.9L49.1 34.4L49.0 33.6L49.3 33.0L49.7 32.6L50.5 32.4L50.5 31.8L51.1 30.9L51.7 30.6L52.2 30.6L52.1 30.1L52.5 29.5L53.3 28.8L53.9 28.8L54.0 28.1L54.9 27.3L55.6 27.2L55.7 26.5L56.3 26.0L57.0 25.6L57.5 25.6L57.4 25.3L58.0 24.4L58.9 24.0L59.4 24.0L59.4 23.5L60.0 22.8L60.8 22.5L61.4 22.6L61.3 22.0L61.9 21.2L62.6 20.9L63.3 21.0L63.3 20.4L63.8 19.7L64.5 19.4L65.2 19.4L65.2 18.9L65.8 18.4L66.6 18.1L67.3 18.1L67.4 17.5L68.1 17.0L69.5 16.7L69.5 16.4L69.8 16.1L70.9 15.6L71.8 15.6L71.8 15.2L72.2 14.7L73.3 14.2L74.0 14.2L74.0 13.8L74.4 13.4L75.7 12.9L76.2 13.0L76.1 12.5L76.6 11.9L77.7 11.5L78.3 11.6L78.3 11.2L78.7 10.7L80.3 10.1L80.7 9.6L81.4 9.3L82.5 8.3L83.5 6.7L86.9 4.2L87.2 4.1L87.2 4.3L85.2 8.0L85.3 8.2L87.2 5.5L87.3 5.1z' },
    shape: GOSHAWK,
    size: 1,
    beat: { level: { up: 37, down: 52, rate: 4.5 }, hard: { up: 48, down: 65, rate: 6 } },
    cruiseBeats: 8,
    glide: -4,
    soar: 1,
    soarArch: 0.03,
    drawn: 0.6,
    hunt: { cruiseSpeed: 0.31, cruiseTurn: 1.5, attackTurn: 3.9, stoopSpeed: 1.7, stoopTurn: 2.4, stoopChance: 0.3 },
    flight: { cruise: 0.4, dive: 0.72, drop: 0.3, turn: 2.6, diveTurn: 1.9, climb: 0.7, climbLoss: 0.24, climbTime: 4.5, levelRest: 14, glideRest: 6, sprint: { speed: 0.64, gather: 3.5, time: 2.6, up: 0.15 }, swoop: true },
    lands: { Hills: 'real', Mountains: 'real', City: 'real' },
    prey: { Starling: 'real', Rook: 'real', Jackdaw: 'real', Sparrow: 'rare', Pigeon: 'real', Gull: 'rare' },
  },
  {
    id: 'hobby',
    name: 'hobby',
    many: 'hobbies',
    way: 'Small and light: fast, agile and slow to tire, but dives slower than the falcon. It chases birds level with it the longest.',
    // Half stooping, its wings swept back like scythes.
    picture: { box: '0 -2 100 92', tip: '', path: 'M46.0 2.0L49.2 2.0L52.6 2.4L56.2 3.7L61.1 5.9L65.1 6.3L67.4 6.8L70.4 8.1L72.4 9.6L73.7 11.0L76.2 9.2L76.9 8.9L77.8 8.1L78.2 8.0L79.0 7.1L80.1 6.4L80.7 5.5L81.3 5.3L81.6 5.4L82.0 5.1L84.2 4.6L85.1 4.0L86.0 4.0L86.2 4.2L86.3 5.2L85.9 5.9L85.6 9.5L85.1 10.1L84.9 10.1L84.3 11.5L83.5 12.4L81.3 17.4L82.8 18.4L84.9 20.3L86.4 22.5L87.3 24.5L88.7 29.1L91.4 33.0L93.5 36.7L94.6 40.5L95.2 44.8L94.8 58.8L94.1 68.1L92.8 77.3L91.9 81.8L90.9 85.1L90.1 84.1L89.3 86.0L88.2 84.0L88.3 83.6L88.2 83.9L88.0 83.8L86.8 81.8L87.0 80.4L85.7 78.4L85.8 77.0L85.6 77.0L84.4 74.7L84.5 74.5L84.2 74.0L84.3 73.3L83.8 73.2L82.9 72.0L82.7 70.8L83.0 70.3L82.7 70.3L82.4 70.0L82.0 69.0L82.0 67.6L82.3 67.2L81.9 67.1L81.4 65.9L81.4 64.4L81.7 64.0L81.1 63.6L80.8 62.7L80.7 61.7L81.1 60.7L80.6 60.5L80.2 59.3L80.2 58.0L80.5 57.4L80.1 57.3L79.6 55.9L79.6 54.7L79.9 54.2L79.6 54.2L79.0 53.3L78.8 52.7L78.8 51.4L79.0 51.1L78.5 51.0L78.1 50.4L77.8 49.5L77.8 48.4L78.0 48.1L77.4 47.8L76.8 46.4L76.8 45.3L77.0 45.0L76.6 44.9L76.0 44.0L75.6 42.8L75.8 42.1L75.3 42.0L74.8 41.5L74.2 40.4L74.1 39.5L74.3 39.3L73.8 39.1L73.0 38.2L72.6 37.3L72.7 36.3L72.0 36.1L71.5 35.3L71.5 34.4L71.8 34.1L71.5 33.6L72.0 32.7L70.4 31.5L69.8 31.3L67.9 32.9L67.2 34.1L65.4 36.2L63.8 37.5L62.0 38.5L60.7 40.3L56.0 46.0L54.0 48.9L53.9 49.3L51.5 50.2L50.9 50.1L50.8 49.9L49.6 49.9L49.2 49.3L48.3 49.1L48.0 48.3L47.2 47.8L47.2 47.1L46.7 46.5L46.7 45.1L47.1 43.6L50.4 40.5L54.9 35.1L56.4 33.7L56.8 32.3L57.9 30.2L59.2 28.4L60.8 26.9L62.1 24.8L60.4 23.0L60.1 22.9L59.5 23.5L59.0 23.5L58.9 23.2L58.4 23.8L57.6 23.8L56.9 23.4L56.6 22.8L56.3 23.0L55.3 23.0L54.2 22.6L53.5 21.8L53.2 22.0L51.8 21.9L50.9 21.5L50.5 20.8L50.2 21.0L48.5 20.9L47.5 20.5L47.3 20.1L47.0 20.4L45.5 20.5L44.4 20.1L44.2 19.7L43.2 20.1L42.1 20.0L41.1 19.6L41.0 19.2L40.3 19.6L39.0 19.6L37.9 19.3L37.7 18.9L36.6 19.4L35.0 19.3L34.4 18.8L33.9 19.2L32.8 19.4L31.4 19.2L31.1 18.8L30.7 19.2L29.6 19.4L28.4 19.3L28.0 19.1L27.9 18.8L26.9 19.3L25.3 19.3L24.8 19.1L24.6 18.7L24.2 19.1L23.2 19.3L21.8 19.1L21.4 18.6L20.7 19.0L19.9 19.0L18.8 18.6L18.3 18.0L16.6 18.0L14.1 17.1L12.8 17.4L10.8 16.5L9.4 16.9L7.3 16.1L7.1 16.0L7.2 15.8L6.9 15.9L4.9 15.2L5.2 14.8L6.6 14.1L6.5 13.9L5.5 13.6L5.5 13.4L6.4 12.8L11.7 10.5L18.4 8.2L29.9 5.1L38.2 3.5L42.0 2.5z' },
    shape: HOBBY,
    size: 0.77, // a unit of its Shape is 25.5 cm, of the falcon's 33
    beat: { level: { up: 28, down: 43, rate: 5.2 }, hard: { up: 47, down: 60, rate: 5.8 } },
    glide: 0,
    soar: 0,
    soarArch: 0.02,
    drawn: 1.2,
    hunt: { cruiseSpeed: 0.36, cruiseTurn: 1.3, attackTurn: 3.3, stoopSpeed: 2.2, stoopTurn: 2.0, stoopChance: 0.6 },
    flight: { cruise: 0.43, dive: 0.84, drop: 0.5, turn: 2.15, diveTurn: 1.55, climb: 0.68, climbLoss: 0.25, climbTime: 8, levelRest: 11, glideRest: 5, sprint: { speed: 0.66, gather: 2.2, time: 6, up: 0.15 }, swoop: true },
    lands: { Hills: 'real', Mountains: 'rare', City: 'rare' },
    prey: { Starling: 'rare', Swift: 'real', Sparrow: 'rare' },
  },
  {
    id: 'merlin',
    name: 'merlin',
    many: 'merlins',
    way: 'The smallest: quick off the mark, and it follows a bird through every turn in a long, low chase. It dives slower than the hobby.',
    // At the top of its up-stroke.
    picture: { box: '0 -2 100 92', tip: '', path: 'M23.8 2.1L26.2 5.2L27.4 8.3L28.3 11.1L28.4 10.8L28.1 9.8L28.6 6.2L30.1 8.7L31.6 12.7L33.5 19.0L34.6 23.4L34.6 23.9L34.4 24.2L35.5 26.5L42.8 41.4L46.9 47.1L48.6 48.9L51.9 54.3L53.5 57.7L55.0 61.6L58.4 69.1L59.1 68.5L58.9 68.4L59.0 67.7L60.6 66.1L61.1 65.8L60.8 65.6L61.1 64.4L63.1 62.9L63.1 62.7L62.8 62.6L62.9 61.4L63.9 60.1L64.5 59.7L64.1 59.4L64.0 58.6L65.1 56.7L65.7 56.3L65.3 56.0L65.2 55.4L65.8 54.5L66.3 53.3L66.9 52.8L66.6 52.5L66.9 51.5L67.9 49.6L68.5 49.1L68.2 48.8L68.3 48.0L69.3 46.0L69.9 45.5L69.9 45.3L69.5 45.1L69.7 43.8L70.8 42.2L71.5 41.8L71.2 41.4L71.3 40.6L71.8 39.7L73.0 38.3L73.4 36.4L73.5 34.7L75.4 32.5L76.1 31.5L76.6 32.5L76.8 29.8L79.1 26.5L79.3 26.5L79.9 28.6L80.1 28.5L80.7 24.7L82.7 21.5L83.0 21.4L83.6 23.3L83.8 24.9L84.0 23.5L86.5 20.1L86.8 22.1L86.6 24.2L87.2 23.3L87.4 23.2L87.7 25.3L87.8 28.8L87.5 32.7L87.0 35.4L87.0 37.1L86.6 39.9L86.2 45.6L85.6 49.8L84.6 53.8L84.1 59.9L82.3 64.0L80.1 67.0L76.4 70.8L76.4 71.1L77.1 72.1L77.2 73.1L77.6 73.5L77.9 74.5L77.5 76.2L77.3 75.6L76.4 75.7L76.1 76.7L75.4 77.6L73.7 79.1L71.0 80.6L68.9 81.4L67.0 82.7L60.7 84.7L55.7 85.5L50.4 86.0L45.7 86.0L42.8 85.7L40.3 85.7L38.2 85.2L34.5 84.9L30.2 84.2L24.7 85.4L20.6 85.4L17.4 85.0L16.6 84.6L13.4 83.9L13.1 83.4L12.2 83.0L12.3 82.5L13.3 81.6L16.1 80.4L18.2 79.8L29.1 77.9L32.8 77.4L35.9 77.4L36.7 77.0L35.6 74.7L34.6 74.3L33.5 72.7L33.4 71.5L33.7 71.2L32.8 70.5L31.9 68.9L31.9 67.9L32.3 67.3L31.7 67.1L30.6 65.8L30.4 64.3L30.8 63.6L30.2 63.4L29.1 62.1L28.8 61.3L28.8 60.3L29.2 59.9L28.6 59.7L28.2 59.2L27.2 57.7L27.2 56.5L27.4 56.0L26.8 55.7L26.0 54.1L25.8 53.1L25.8 52.5L26.0 52.0L25.4 51.7L24.2 49.4L24.1 48.5L24.4 48.0L23.7 47.7L22.5 45.7L22.4 44.4L22.7 44.1L22.7 43.8L22.2 43.6L21.8 43.2L21.1 41.9L20.9 41.2L21.0 40.2L21.4 39.8L21.4 39.5L20.8 39.2L20.1 37.8L20.0 36.5L20.2 35.7L20.4 35.5L20.5 35.1L20.0 34.9L19.1 33.2L19.0 31.6L19.5 30.8L18.9 30.6L18.2 28.4L18.2 27.3L18.8 26.5L18.3 26.1L18.2 25.7L18.2 23.2L19.0 21.0L18.4 18.7L19.3 15.2L20.5 16.5L19.5 13.5L20.0 9.4L20.2 9.4L21.7 11.3L20.3 7.4L20.1 3.3L23.2 6.4L25.1 11.1L24.6 9.1L23.6 6.2z' },
    shape: MERLIN,
    size: 0.636, // a unit of its Shape is 21 cm, of the falcon's 33
    beat: { level: { up: 30, down: 45, rate: 6.1 }, hard: { up: 50, down: 70, rate: 7 } },
    glide: 0,
    soar: 0,
    soarArch: 0.03,
    drawn: 1.1,
    hunt: { cruiseSpeed: 0.35, cruiseTurn: 1.45, attackTurn: 3.7, stoopSpeed: 2.0, stoopTurn: 2.2, stoopChance: 0.35 },
    flight: { cruise: 0.42, dive: 0.79, drop: 0.42, turn: 2.35, diveTurn: 1.75, climb: 0.7, climbLoss: 0.24, climbTime: 7, levelRest: 11, glideRest: 5, sprint: { speed: 0.655, gather: 3, time: 6, up: 0.2 }, swoop: true },
    lands: { Hills: 'real', Sea: 'real', Mountains: 'rare', City: 'rare' },
    prey: { Starling: 'real', Sparrow: 'real' },
  },
  {
    id: 'sparrowhawk',
    name: 'sparrowhawk',
    many: 'sparrowhawks',
    way: 'Turns the tightest and darts up at birds above it, but its burst is the shortest and its dive the weakest. It cannot swoop up.',
    // Dashing, its wings half closed.
    picture: { box: '0 -2 100 92', tip: '', path: 'M82.1 9.7L83.4 9.8L81.0 12.0L82.0 12.6L85.9 11.7L90.6 11.8L87.3 13.9L85.5 14.3L83.2 15.0L83.2 15.8L86.7 15.1L90.7 14.7L92.2 14.7L96.0 15.2L92.5 16.9L85.9 18.0L84.2 18.4L84.2 19.0L89.7 18.4L94.1 18.4L97.9 19.2L94.6 20.6L87.2 21.3L85.3 21.6L85.1 21.7L85.1 22.1L92.8 22.1L97.3 23.0L97.5 23.2L94.1 24.3L86.3 24.7L89.8 24.9L94.5 26.0L91.1 27.2L87.2 27.4L84.5 27.9L83.2 29.1L82.6 29.3L82.2 29.2L82.1 29.7L81.0 30.7L80.4 30.8L80.2 30.6L80.1 31.1L79.4 31.8L79.0 32.0L78.2 32.0L77.9 31.8L77.9 32.2L77.3 32.8L76.8 33.0L75.7 32.9L75.7 33.4L74.5 34.1L73.8 34.1L73.6 33.9L73.5 34.4L73.1 34.7L72.3 35.2L71.7 35.2L71.3 35.0L71.3 35.4L70.3 36.1L69.3 36.1L69.1 35.9L69.1 36.2L68.2 36.8L67.2 36.8L66.7 36.5L66.5 36.9L65.6 37.3L64.8 37.3L64.3 37.0L63.9 37.6L63.1 37.8L62.4 37.8L61.7 37.5L61.6 37.9L60.9 38.3L59.9 38.3L59.3 37.8L59.2 38.3L58.4 38.6L57.6 38.6L57.1 38.4L57.0 38.1L56.8 38.4L56.4 38.4L55.7 37.7L55.7 37.5L55.5 37.7L55.0 37.7L54.4 37.2L53.7 37.2L51.6 38.1L52.8 41.6L55.2 44.7L63.7 58.3L69.0 66.0L68.8 67.5L68.5 67.6L67.8 68.5L66.7 68.7L66.1 69.4L65.3 69.5L64.6 70.4L63.7 70.6L63.0 71.4L62.2 71.5L61.8 71.9L60.3 71.5L56.5 64.6L46.9 49.4L45.4 46.2L42.9 43.6L42.6 43.6L40.8 45.4L40.9 46.8L40.8 47.0L40.6 46.9L40.6 47.1L40.9 47.7L40.9 48.2L40.4 48.4L40.6 48.7L40.4 49.8L39.9 50.3L39.2 50.4L39.3 51.1L38.8 52.1L38.2 52.6L37.7 52.5L37.8 53.2L37.5 53.8L36.9 54.5L36.2 54.5L36.3 55.0L36.0 55.8L35.5 56.3L34.6 56.5L34.7 57.1L34.4 57.9L33.7 58.4L33.1 58.4L33.3 58.9L33.0 59.3L32.1 60.0L31.3 60.0L31.3 60.7L30.5 61.4L29.9 61.6L29.4 61.5L29.3 62.3L28.5 63.0L27.5 63.0L27.5 63.7L27.1 64.2L26.3 64.6L25.6 64.5L25.7 64.9L25.0 65.8L24.1 66.1L23.5 66.0L23.5 66.4L23.0 67.0L22.3 67.3L21.3 67.3L21.3 67.6L20.9 68.0L19.3 68.7L17.1 71.5L15.9 74.1L13.2 76.8L13.1 76.6L14.1 72.7L15.0 70.3L15.9 68.8L15.8 68.7L13.0 73.3L11.9 75.6L9.4 78.3L9.3 77.9L10.3 73.6L13.6 66.6L13.3 66.5L12.2 68.0L9.8 71.8L8.4 74.3L5.6 76.9L5.5 76.7L6.6 72.8L8.8 68.5L11.3 64.4L11.0 64.2L10.0 65.3L6.7 69.6L5.8 71.1L4.6 72.0L3.1 73.4L2.9 73.4L2.9 73.1L4.5 68.8L8.8 62.2L8.3 61.8L6.6 63.5L5.3 65.3L2.0 67.3L3.8 63.2L5.2 61.2L6.5 59.8L6.5 58.6L3.5 59.7L3.4 59.5L5.2 56.2L6.1 55.3L6.8 55.0L7.4 53.2L8.9 51.1L11.2 46.8L13.2 43.7L17.1 39.3L20.3 37.2L23.1 34.6L23.3 34.6L27.2 30.5L29.3 28.9L33.4 26.9L33.1 24.9L32.9 24.7L32.5 22.9L31.8 21.8L32.0 21.1L32.0 16.7L32.9 16.7L33.6 17.4L34.4 17.6L35.8 18.4L36.9 18.6L37.2 19.0L37.3 19.5L38.7 20.9L40.7 22.3L43.4 20.1L46.4 18.4L51.7 16.8L55.4 15.2L59.7 12.9L65.6 11.4L72.6 11.0L75.7 10.5L77.7 10.6L79.1 9.9z' },
    shape: SPARROWHAWK,
    size: 0.655, // a unit of its Shape is 21.6 cm, of the falcon's 33
    beat: { level: { up: 29, down: 44, rate: 5.2 }, hard: { up: 48, down: 68, rate: 6 } },
    cruiseBeats: 5, // a few quick beats and a short glide, all the way
    glide: -3,
    soar: 1,
    soarArch: 0.03,
    drawn: 0.6,
    hunt: { cruiseSpeed: 0.32, cruiseTurn: 1.6, attackTurn: 4.1, stoopSpeed: 1.6, stoopTurn: 2.6, stoopChance: 0.15 },
    flight: { cruise: 0.4, dive: 0.7, drop: 0.24, turn: 2.75, diveTurn: 2.1, climb: 0.7, climbLoss: 0.24, climbTime: 5, levelRest: 9, glideRest: 4, sprint: { speed: 0.72, gather: 6, time: 2.2, up: 0.65 }, swoop: false },
    lands: { Hills: 'real', Mountains: 'real', City: 'real' },
    prey: { Starling: 'real', Jackdaw: 'rare', Sparrow: 'real', Pigeon: 'rare' },
  },
  {
    id: 'eagle',
    name: 'golden eagle',
    many: 'golden eagles',
    way: 'Huge: it soars almost for nothing and its dive is long, fast and heavy, but it is the slowest to turn, and too big to chase birds on the level.',
    // Soaring, seen nearly head on, its wings raised in a V.
    picture: { box: '0 -2 100 92', tip: '', path: 'M89.4 27.7L89.5 27.8L87.3 30.2L85.5 32.9L82.7 36.1L83.2 36.0L85.4 34.1L90.2 29.8L93.0 28.1L93.2 28.2L85.3 35.8L89.4 33.1L92.5 30.6L95.9 28.8L96.1 28.8L95.9 29.1L87.4 36.0L93.9 31.8L96.8 30.4L97.6 30.3L89.6 36.0L90.0 36.0L93.7 33.7L96.4 32.5L96.6 32.6L94.2 34.5L89.3 37.6L89.6 37.7L93.2 35.7L93.5 35.8L92.5 36.5L91.2 37.7L89.3 38.7L89.3 39.2L88.5 40.4L87.4 41.4L87.1 41.4L87.1 41.9L86.7 42.4L85.7 42.7L85.7 43.2L85.4 43.6L84.3 43.8L84.2 44.6L83.9 44.9L82.9 45.1L82.7 45.8L81.3 46.3L81.0 46.9L79.8 47.4L79.4 47.9L79.0 47.9L78.4 48.4L77.9 48.4L77.8 48.8L77.2 48.9L76.5 49.4L76.0 49.4L75.9 49.7L74.0 50.2L74.0 50.6L73.8 50.7L72.1 50.9L72.1 51.2L71.4 51.6L70.1 51.6L69.8 52.2L69.4 52.4L68.0 52.4L67.5 53.0L66.1 53.0L66.0 53.3L65.4 53.7L63.9 53.8L63.9 54.0L63.4 54.2L61.2 54.5L67.2 55.8L69.3 56.6L70.1 57.3L69.3 57.5L69.1 57.8L68.0 57.8L67.8 58.1L66.6 58.1L66.3 58.5L65.0 58.5L64.8 58.7L63.4 58.7L63.1 58.9L62.3 58.8L61.7 59.0L56.8 59.1L54.6 60.1L51.9 60.3L49.6 59.7L47.5 58.7L45.3 57.1L43.7 55.3L42.6 55.0L41.9 55.0L40.6 54.5L39.8 54.6L38.7 54.1L37.5 54.1L36.6 53.6L35.4 53.6L34.5 53.0L33.6 53.0L32.5 52.5L31.5 52.4L30.5 51.8L29.9 51.8L25.7 50.1L20.6 48.4L15.1 46.2L9.3 43.1L10.9 43.1L10.7 42.9L8.4 41.8L8.5 41.6L8.1 41.7L8.3 41.5L7.9 41.6L8.1 41.4L7.8 41.2L5.1 39.9L5.4 39.8L6.4 40.3L6.6 40.2L4.9 39.0L4.0 38.7L4.3 38.6L6.4 39.8L4.8 38.3L4.2 38.1L4.1 37.9L4.3 37.9L7.1 39.9L7.8 40.3L7.9 40.2L6.9 39.4L6.3 38.4L4.8 37.1L6.3 38.0L8.5 40.3L9.9 41.4L10.0 41.3L9.1 39.8L8.8 38.5L7.7 37.6L7.9 37.4L8.3 37.8L9.6 38.8L10.1 40.4L10.9 41.6L12.6 43.1L14.5 44.0L15.4 44.1L23.3 46.6L32.6 48.6L42.5 49.9L42.7 49.9L43.6 48.9L44.1 48.6L45.1 48.8L46.4 49.3L47.1 49.1L49.6 49.1L52.5 49.6L53.9 48.8L57.0 47.9L65.0 45.1L71.5 41.8L77.3 38.2L77.2 37.6L78.5 36.4L79.4 35.0L80.4 33.1L80.8 31.6L83.5 29.1L83.6 29.3L81.9 31.8L80.9 34.8L80.1 36.3L80.3 36.4L81.4 35.6L83.3 33.7L83.3 33.5L85.4 31.3L86.2 30.1z' },
    shape: EAGLE,
    size: 2.19, // a unit of its Shape is 72 cm, of the falcon's 33
    beat: { level: { up: 22, down: 34, rate: 2.8 }, hard: { up: 37, down: 61, rate: 3.2 } },
    glide: 4,
    soar: 10,
    soarArch: 0.03,
    drawn: 0.6,
    hunt: { cruiseSpeed: 0.36, cruiseTurn: 0.8, attackTurn: 2, stoopSpeed: 1.9, stoopTurn: 1.3, stoopChance: 0.5 },
    flight: { cruise: 0.42, dive: 0.86, drop: 0.5, turn: 1.4, diveTurn: 1, climb: 0.6, climbLoss: 0.2, climbTime: 5, levelRest: 6, glideRest: 3, swoop: false },
    lands: { Hills: 'rare', Mountains: 'real' },
    prey: { Rook: 'rare', Jackdaw: 'rare', Pigeon: 'rare', Gull: 'rare' },
  },
  {
    id: 'seaeagle',
    name: 'white-tailed eagle',
    many: 'white-tailed eagles',
    way: 'The widest wings of all: it glides far, beats them slowly and long, and dives gently. It turns wide and cannot swoop up.',
    // Gliding, seen from above.
    picture: { box: '0 -2 100 92', tip: '', path: 'M15.2 16.5L18.4 17.4L20.7 18.4L23.2 20.3L25.4 21.3L30.4 24.4L37.4 29.8L40.6 32.0L44.3 34.0L48.4 35.6L50.4 35.9L51.7 34.4L53.5 33.5L53.6 33.1L54.8 32.1L55.0 31.5L56.4 30.7L57.3 29.1L57.9 28.4L58.2 28.4L58.4 29.2L57.6 31.3L57.7 33.1L57.3 35.0L57.5 37.8L57.1 39.2L58.6 40.6L64.1 43.6L67.1 44.8L71.2 46.0L78.1 47.8L83.2 49.6L86.3 51.1L89.4 51.9L91.5 53.0L93.9 54.8L94.1 55.0L90.5 54.9L89.1 54.3L88.9 54.3L88.7 54.7L94.3 57.2L96.9 59.6L93.3 59.2L92.1 58.5L88.4 57.1L87.5 57.0L87.5 57.4L90.1 58.4L95.3 61.2L98.0 63.8L94.8 63.2L87.4 59.9L86.6 59.6L86.3 59.6L86.3 59.9L88.8 61.1L94.6 64.4L97.4 67.1L97.4 67.3L94.2 66.6L87.7 63.2L85.2 62.2L85.0 62.4L88.0 64.0L93.5 67.5L96.0 70.3L92.6 69.4L89.9 67.7L83.9 64.6L83.8 64.8L86.4 66.2L89.7 68.4L92.3 71.2L92.3 71.4L89.4 70.7L85.4 68.3L85.2 68.3L85.3 68.6L88.0 70.8L84.1 70.2L84.0 69.9L81.7 68.9L78.9 69.7L77.9 69.8L77.4 69.5L76.5 70.0L75.4 70.0L75.2 69.5L74.9 69.9L73.8 70.2L73.1 69.9L72.9 69.4L72.3 69.9L71.2 69.8L70.9 69.5L70.9 69.2L70.2 69.6L69.3 69.5L68.9 69.1L68.9 68.8L68.5 69.1L67.6 69.1L67.0 68.7L67.0 68.1L66.6 68.4L66.0 68.6L65.0 68.0L65.0 67.5L64.6 67.8L64.0 67.8L63.3 67.5L63.1 66.7L62.9 67.0L62.1 67.0L61.5 66.6L61.3 65.9L60.5 66.1L59.8 65.8L59.6 65.5L59.6 64.8L59.3 65.1L58.7 65.1L58.0 64.7L57.8 64.0L56.6 64.0L56.1 63.3L56.1 62.8L55.9 63.0L54.9 62.9L54.4 62.3L54.4 61.7L54.1 61.9L53.1 61.7L52.7 61.1L52.7 60.6L52.5 60.8L51.5 60.6L51.2 60.2L51.1 59.3L49.4 57.9L49.1 57.9L47.8 59.4L47.5 60.1L48.4 67.2L47.0 67.5L46.1 68.2L45.7 68.2L45.4 67.7L45.0 67.7L44.1 68.3L43.5 67.8L42.2 68.2L41.8 67.6L40.5 67.8L40.2 67.2L39.2 67.3L38.9 66.5L37.9 66.5L37.6 65.6L36.8 65.6L36.5 64.4L35.5 64.2L35.4 62.8L34.4 62.7L34.3 61.1L33.8 60.0L39.7 56.6L39.7 56.4L40.3 55.9L40.6 53.6L38.6 53.1L38.3 53.1L37.7 53.5L37.0 53.5L36.3 53.1L36.3 52.7L35.8 53.0L34.9 52.9L34.4 52.4L34.4 52.0L33.9 52.3L33.0 52.2L32.5 51.8L32.5 51.3L32.2 51.6L31.2 51.6L30.6 51.1L30.6 50.6L29.8 51.0L29.1 50.7L28.8 50.4L28.8 49.8L28.5 50.1L27.6 50.1L27.0 49.7L26.9 49.0L26.6 49.2L25.8 49.2L25.3 48.9L25.0 48.2L24.2 48.4L23.5 48.1L23.3 47.8L23.3 47.1L22.9 47.4L22.1 47.2L21.6 46.7L21.6 46.0L21.3 46.3L20.3 46.0L19.9 45.4L19.9 44.9L19.6 45.1L18.9 44.9L18.3 44.1L18.3 43.6L17.7 43.7L16.9 43.1L16.8 42.0L16.3 42.2L15.7 41.7L15.3 41.0L15.4 40.4L14.8 40.5L14.5 40.2L14.1 39.2L14.1 38.6L13.7 38.6L13.1 37.8L12.1 35.1L11.6 34.6L9.4 33.7L6.5 31.1L6.7 31.0L9.8 31.8L10.2 31.6L5.9 30.0L3.3 28.0L7.1 28.2L13.8 30.6L9.1 28.2L4.7 26.5L2.1 24.4L5.8 24.7L10.7 26.4L15.1 28.2L15.0 27.9L12.0 26.3L6.1 23.6L3.4 21.4L7.2 21.8L16.3 25.7L16.4 25.5L16.2 25.2L14.6 24.3L8.5 21.2L6.2 19.0L5.9 19.0L6.3 18.8L9.9 19.5L17.6 23.1L17.7 22.8L16.6 22.0L12.2 19.6L9.9 17.2L10.4 17.1L13.3 17.8L18.9 20.6L19.0 20.1L17.5 19.3z' },
    shape: SEA_EAGLE,
    size: 2.3, // a unit of its Shape is 76 cm, of the falcon's 33
    beat: { level: { up: 22, down: 33, rate: 2.7 }, hard: { up: 51, down: 57, rate: 3.1 } },
    cruiseBeats: 6, // slow shallow beats, then a glide
    glide: 1,
    soar: 3,
    soarArch: 0.02,
    drawn: 0.4,
    hunt: { cruiseSpeed: 0.33, cruiseTurn: 0.8, attackTurn: 2.1, stoopSpeed: 1.45, stoopTurn: 1.5, stoopChance: 0.35 },
    flight: { cruise: 0.4, dive: 0.72, drop: 0.36, turn: 1.45, diveTurn: 1.2, climb: 0.6, climbLoss: 0.18, climbTime: 6, levelRest: 6, glideRest: 3, swoop: false },
    lands: { Sea: 'real', Hills: 'rare', Mountains: 'rare' },
    prey: { Gull: 'real' },
  },
  {
    id: 'bald',
    name: 'bald eagle',
    many: 'bald eagles',
    way: 'Holds its wings flat as a plank. Quicker than the white-tailed eagle and turns a little tighter, but tires sooner in a climb.',
    // Striking, its talons reaching out.
    picture: { box: '0 -2 100 92', tip: '', path: 'M32.9 2.1L36.0 5.2L38.4 9.0L41.2 14.2L41.5 14.1L41.3 13.5L39.0 8.8L37.8 6.9L36.6 2.3L39.6 5.7L41.7 9.0L43.3 12.1L43.6 11.9L42.0 9.4L40.9 4.9L45.7 10.9L46.8 12.9L47.5 14.9L48.4 16.6L49.8 19.8L52.7 23.2L54.9 26.7L55.4 28.5L56.2 29.8L57.7 33.6L59.6 39.0L61.6 47.0L63.4 46.1L66.1 43.3L66.8 43.0L67.8 42.8L68.6 41.9L69.2 41.6L69.9 41.4L70.9 41.5L71.5 41.8L71.9 42.4L71.2 42.3L70.8 42.5L71.0 42.9L70.7 43.6L69.3 45.2L68.7 47.6L67.5 49.8L67.1 51.7L66.1 53.3L63.5 58.7L66.3 57.6L68.1 53.5L68.8 52.9L69.3 52.8L69.9 53.1L70.2 53.9L69.3 53.4L68.9 54.6L69.6 54.7L70.1 54.5L70.7 54.6L71.1 55.5L70.7 55.2L70.5 55.2L70.6 55.4L70.2 55.3L70.2 55.5L70.7 55.7L71.2 56.2L71.0 56.3L70.6 56.0L70.1 56.0L69.4 57.5L70.3 57.2L71.4 57.3L71.3 57.5L70.6 57.7L70.2 58.4L69.7 58.7L69.4 59.2L70.7 59.8L71.2 59.3L71.5 58.6L71.6 59.3L71.3 60.1L71.1 60.3L70.3 60.6L71.5 61.1L71.8 60.8L72.3 59.9L72.1 61.3L71.5 61.8L70.3 61.8L68.1 60.8L67.5 60.7L59.7 63.5L57.5 65.6L53.6 68.2L52.1 70.1L47.7 74.5L45.8 76.1L45.1 78.3L42.4 85.4L41.8 85.6L41.5 86.0L41.3 85.9L41.3 85.5L40.9 85.9L40.7 85.4L40.2 85.7L40.1 85.2L39.7 85.3L39.7 84.8L39.4 84.8L39.4 84.1L39.1 84.2L39.1 83.4L38.8 83.3L38.9 82.4L38.6 82.3L38.7 81.1L38.5 81.1L38.5 80.0L38.9 77.4L40.5 74.2L42.2 71.8L43.6 69.2L44.7 67.7L45.7 63.5L45.6 62.8L44.9 62.8L44.5 62.2L44.4 61.3L44.6 60.9L43.9 60.9L43.5 60.3L43.4 59.3L43.6 58.8L42.9 58.9L42.5 58.5L42.3 57.9L42.5 56.9L41.9 57.0L41.5 56.4L41.3 55.6L41.5 54.9L40.8 54.9L40.5 54.4L40.4 53.3L40.6 52.9L39.9 53.0L39.5 52.5L39.5 51.2L39.6 50.8L39.1 50.9L38.5 50.3L38.4 49.0L38.7 48.6L38.1 48.7L37.8 48.5L37.4 47.7L37.4 46.9L37.7 46.2L37.1 46.3L36.6 45.7L36.5 44.5L36.7 43.7L36.1 43.7L35.6 43.0L35.6 41.6L35.8 41.1L35.3 41.1L34.9 40.5L34.7 39.0L35.0 38.3L34.5 38.4L34.0 37.7L33.9 36.0L34.2 35.4L33.8 35.5L33.5 35.2L33.2 33.9L33.2 33.2L33.5 32.5L33.0 32.5L32.7 32.0L32.7 29.9L32.9 29.5L32.5 29.4L32.3 28.5L32.3 25.1L31.1 22.8L30.7 22.3L29.4 17.7L29.5 17.4L32.0 20.5L32.3 20.8L32.4 20.7L30.1 16.9L29.2 15.7L27.8 11.8L27.9 11.5L30.6 14.1L30.8 14.1L35.3 20.7L35.2 20.2L32.2 14.9L29.4 10.6L28.0 6.7L28.0 6.5L28.3 6.6L31.2 9.5L34.3 13.9L37.0 18.5L37.3 18.5L34.5 12.9L31.4 7.8L30.1 4.0L30.2 3.7L33.5 7.0L36.1 11.1L39.0 16.2L39.2 16.5L39.5 16.3L36.7 10.7L34.3 6.6z' },
    shape: BALD_EAGLE,
    size: 2.13, // a unit of its Shape is 70 cm, of the falcon's 33
    beat: { level: { up: 23, down: 34, rate: 2.7 }, hard: { up: 38, down: 53, rate: 3.1 } },
    cruiseBeats: 5,
    glide: -2,
    soar: 1,
    soarArch: 0.02,
    drawn: 0.5,
    hunt: { cruiseSpeed: 0.35, cruiseTurn: 0.85, attackTurn: 2.2, stoopSpeed: 1.65, stoopTurn: 1.5, stoopChance: 0.4 },
    flight: { cruise: 0.42, dive: 0.78, drop: 0.42, turn: 1.6, diveTurn: 1.25, climb: 0.62, climbLoss: 0.21, climbTime: 5, levelRest: 6, glideRest: 3, swoop: false },
    lands: {},
    prey: { Gull: 'real' },
  },
  {
    id: 'gyrfalcon',
    name: 'gyrfalcon',
    many: 'gyrfalcons',
    way: 'The biggest falcon and the fastest on the level: it wears a bird down in a long, low chase. It gathers speed slowly and turns wide.',
    // On a down-stroke, seen level from the side.
    picture: { box: '0 -2 100 92', tip: '', path: 'M64.5 6.6L68.9 6.6L75.4 7.3L79.9 8.1L82.5 9.6L84.7 10.5L91.2 10.9L93.0 11.3L94.5 12.3L95.3 13.5L97.4 14.7L98.0 16.1L97.9 17.4L97.6 17.9L97.4 17.9L97.1 17.0L96.2 17.4L95.1 17.3L94.6 17.9L93.5 18.6L90.2 19.4L86.6 20.7L87.9 28.0L87.9 31.2L86.8 37.5L86.2 39.5L85.0 41.8L83.4 44.2L80.0 50.0L77.9 54.0L76.5 57.6L72.7 65.0L71.7 68.4L69.3 73.5L67.2 76.9L65.0 79.8L64.0 77.9L63.3 79.3L61.1 81.3L60.9 81.1L60.7 78.9L61.7 76.2L62.6 72.4L62.1 72.4L61.5 74.0L59.7 77.6L57.7 79.3L57.3 79.5L56.7 77.6L57.5 75.2L56.8 76.1L54.6 77.8L54.2 75.7L54.6 73.2L52.3 75.0L51.7 72.9L51.7 71.3L50.3 69.0L50.1 67.4L50.4 66.9L49.7 66.5L49.1 65.5L48.8 63.4L43.5 70.5L42.9 71.1L42.2 72.0L38.8 75.2L33.0 79.7L32.7 79.8L32.9 78.8L32.8 78.3L31.8 79.4L28.7 81.3L28.5 81.2L28.9 80.3L29.2 79.2L32.0 76.2L34.6 72.4L34.0 72.4L32.7 74.1L29.2 77.6L25.7 79.5L26.2 77.3L28.3 75.0L27.6 75.7L24.1 77.7L24.6 75.4L25.7 74.1L26.1 73.3L23.2 75.0L23.5 72.7L24.4 70.7L24.4 70.1L24.1 69.3L24.1 68.1L24.3 67.3L24.7 67.1L24.7 66.9L24.3 66.7L24.0 65.7L23.9 64.4L24.0 63.7L24.5 62.8L25.3 62.6L25.3 62.4L24.6 61.9L24.5 59.9L25.1 58.5L25.6 58.0L26.2 57.8L25.7 57.4L25.6 56.3L25.8 55.2L26.5 53.7L27.7 53.0L27.2 52.6L27.4 50.5L28.3 48.7L29.2 48.3L29.2 48.1L28.8 47.9L28.7 47.1L29.4 44.8L29.9 44.1L30.7 43.9L30.2 43.2L30.6 40.7L31.1 39.9L32.0 39.6L31.3 39.1L31.3 37.3L31.8 36.3L32.4 35.9L33.0 35.7L33.0 35.5L32.5 35.3L32.5 33.7L32.9 32.8L33.4 32.3L34.4 31.9L33.9 31.4L33.9 30.1L34.3 29.0L35.0 28.5L35.6 28.4L35.1 28.0L35.1 26.8L35.6 25.6L36.0 25.2L36.6 25.1L36.6 24.9L36.2 24.9L36.0 24.5L36.0 23.9L36.3 22.9L36.8 22.5L35.6 21.8L31.9 21.5L27.8 20.4L27.1 20.0L27.2 19.7L31.2 19.5L28.6 18.9L22.1 16.8L18.4 15.2L2.1 14.4L3.5 14.2L7.4 13.0L13.4 12.2L33.3 12.1L39.4 11.0L53.4 7.9L58.4 7.2z' },
    shape: GYRFALCON,
    size: 1.27, // a unit of its Shape is 42 cm, of the falcon's 33
    beat: { level: { up: 25, down: 37, rate: 4.3 }, hard: { up: 42, down: 57, rate: 4.9 } },
    glide: -2,
    soar: 2,
    soarArch: -0.03,
    drawn: 0.75,
    hunt: { cruiseSpeed: 0.38, cruiseTurn: 0.95, attackTurn: 2.4, stoopSpeed: 2.3, stoopTurn: 1.5, stoopChance: 0.3 },
    flight: { cruise: 0.46, dive: 0.86, drop: 0.55, turn: 1.6, diveTurn: 1.1, climb: 0.6, climbLoss: 0.28, climbTime: 8, levelRest: 11, glideRest: 5, sprint: { speed: 0.74, gather: 1.4, time: 6.5, up: 0.2 }, swoop: true },
    lands: { Mountains: 'real', Sea: 'rare' },
    prey: { Gull: 'rare', Pigeon: 'rare' },
  },
  {
    id: 'saker',
    name: 'saker',
    many: 'sakers',
    way: 'Hunts low and fast over open ground: quick after a bird level with it, and nimbler than the gyrfalcon. It cannot swoop up.',
    // Banking hard.
    picture: { box: '0 -2 100 92', tip: '', path: 'M94.8 12.7L95.0 12.8L93.7 14.5L90.2 15.9L94.7 14.4L97.6 14.4L96.1 15.8L93.4 16.8L89.1 19.0L89.5 19.1L95.0 17.1L98.0 17.1L96.7 18.6L95.0 19.3L97.9 19.6L96.6 21.0L94.7 21.9L95.3 22.2L96.7 22.2L96.8 22.4L95.7 23.8L94.4 24.7L93.8 26.5L93.3 27.1L92.8 27.2L92.9 27.7L92.6 28.7L91.5 29.4L90.9 29.3L91.1 29.8L90.9 30.5L89.5 31.3L88.8 31.2L88.9 31.8L88.4 32.4L87.2 32.8L86.4 32.7L86.5 33.4L85.8 34.1L85.1 34.3L83.9 34.2L84.0 35.0L83.4 35.7L83.0 35.9L81.6 35.8L81.7 36.6L81.5 37.0L81.0 37.4L80.2 37.7L79.3 37.6L79.3 38.8L78.4 39.5L77.2 39.6L77.3 40.3L76.9 40.8L75.8 41.4L74.9 41.2L74.9 42.3L73.8 43.1L72.7 43.1L72.9 43.7L72.5 44.6L71.3 45.1L70.8 45.0L70.9 45.7L70.5 46.6L69.6 47.0L68.8 46.9L68.9 47.6L68.5 48.3L67.4 48.7L66.3 48.6L66.4 49.2L65.8 50.0L64.9 50.3L63.7 50.2L62.5 51.0L64.7 54.2L69.8 57.6L78.4 62.7L81.9 65.1L83.7 66.7L84.2 68.6L84.2 70.0L83.2 71.0L82.7 72.3L81.6 72.7L80.7 73.8L79.3 74.0L78.3 74.8L76.3 74.8L75.3 75.4L73.8 75.3L70.7 74.3L63.8 65.2L60.6 63.9L59.1 62.7L56.6 62.0L55.0 61.3L52.6 59.7L51.2 58.3L50.5 58.6L49.5 58.4L49.5 59.1L48.4 59.8L47.5 59.8L47.0 59.5L47.1 59.9L46.2 60.7L45.3 60.8L44.2 60.3L44.2 60.8L43.4 61.4L42.5 61.6L41.4 61.3L41.1 61.9L39.9 62.5L39.0 62.5L38.6 62.3L38.7 62.8L38.3 63.1L37.4 63.5L36.1 63.4L36.0 64.0L34.5 64.6L33.5 64.3L33.3 64.9L32.3 65.5L31.3 65.5L30.8 65.1L30.9 65.7L30.4 66.3L29.6 66.6L28.3 66.3L28.5 66.8L27.6 67.7L27.1 67.9L26.0 67.7L26.0 68.2L25.7 68.6L24.7 69.1L23.5 69.0L23.4 69.5L22.8 69.8L22.2 70.0L21.2 70.0L20.8 69.8L20.8 70.3L20.0 70.6L18.3 70.7L17.8 70.5L17.5 70.8L16.6 71.0L13.1 70.9L12.1 71.1L12.1 69.7L10.7 70.5L9.1 70.7L9.0 69.0L9.4 68.7L8.2 69.7L6.5 69.9L6.5 68.2L8.2 66.3L8.1 65.9L6.7 66.7L5.0 68.3L3.2 68.8L3.4 67.1L5.2 64.9L3.8 66.3L2.0 66.3L3.0 64.3L4.1 62.5L5.6 60.7L7.7 58.7L9.0 56.3L10.9 53.8L13.7 47.8L15.1 46.2L18.5 43.8L21.2 42.4L26.2 40.7L30.6 38.8L32.1 37.8L33.7 37.4L31.2 33.4L30.7 31.3L29.9 30.7L29.8 29.9L29.5 30.0L29.5 29.3L29.9 28.8L33.9 28.8L35.9 29.2L36.9 29.7L37.7 30.6L38.1 31.2L39.7 32.3L41.7 32.9L43.5 31.2L44.7 30.7L47.5 28.7L52.7 24.2L54.4 23.1L59.6 20.7L62.5 20.0L70.2 19.3L79.2 17.6L79.3 17.2L80.0 16.9L83.8 15.6z' },
    shape: SAKER,
    size: 1.17, // a unit of its Shape is 38.6 cm, of the falcon's 33
    beat: { level: { up: 26, down: 38, rate: 4.3 }, hard: { up: 43, down: 59, rate: 4.9 } },
    glide: -2,
    soar: 2,
    soarArch: -0.02,
    drawn: 0.7,
    hunt: { cruiseSpeed: 0.36, cruiseTurn: 1.1, attackTurn: 2.7, stoopSpeed: 2.1, stoopTurn: 1.7, stoopChance: 0.35 },
    flight: { cruise: 0.44, dive: 0.83, drop: 0.45, turn: 1.85, diveTurn: 1.35, climb: 0.6, climbLoss: 0.26, climbTime: 7, levelRest: 11, glideRest: 5, sprint: { speed: 0.71, gather: 2.6, time: 4.5, up: 0.2 }, swoop: false },
    lands: { Hills: 'rare' },
    prey: { Starling: 'rare', Pigeon: 'rare' },
  },
  {
    id: 'lanner',
    name: 'lanner',
    many: 'lanners',
    way: 'Slender and light: slower than the saker, but it turns tighter and keeps up a level chase for long. Its dive is weak, and it cannot swoop up.',
    // Gliding, its hands drawn back.
    picture: { box: '0 -2 100 92', tip: '', path: 'M31.7 10.0L32.3 10.1L33.7 11.8L34.6 12.4L35.3 13.3L36.0 13.6L36.2 14.5L37.1 15.7L37.4 16.6L38.1 17.2L40.0 15.9L41.5 15.4L47.4 14.3L55.8 12.0L56.6 12.1L61.6 14.8L64.5 16.6L75.8 25.6L77.9 27.0L82.5 30.7L86.9 33.4L92.1 37.3L96.5 40.8L95.2 40.8L97.8 43.0L97.6 43.1L96.0 42.5L93.4 40.7L90.5 39.1L94.4 41.9L96.6 44.2L95.0 43.8L93.9 42.9L93.7 42.9L93.8 43.2L95.3 44.7L93.6 44.2L92.0 43.1L91.8 43.2L93.2 44.6L91.5 44.2L90.9 43.8L89.1 43.8L88.5 43.2L88.3 43.6L87.2 43.6L86.3 43.1L85.8 42.5L85.6 42.8L84.8 42.8L83.4 42.1L83.1 41.5L82.9 41.7L82.0 41.6L80.8 41.0L80.2 40.1L80.0 40.4L79.1 40.3L77.5 39.3L77.2 38.8L76.6 39.0L75.2 38.3L74.3 37.4L74.1 37.4L74.1 37.6L72.9 37.4L71.9 36.7L71.4 36.1L71.2 36.4L70.5 36.4L69.3 35.9L68.7 35.1L68.0 35.3L66.7 34.8L65.8 33.9L65.6 33.9L65.6 34.1L65.0 34.1L64.3 33.7L63.1 33.6L62.8 33.3L62.6 33.9L61.8 34.4L61.1 34.6L59.9 34.6L59.6 34.4L59.2 35.1L58.3 35.6L56.9 35.7L56.5 35.3L56.5 35.7L56.2 36.0L55.4 36.3L54.3 36.4L53.3 36.0L53.0 36.5L51.7 36.9L50.5 36.8L50.1 36.4L47.3 36.8L47.1 36.9L47.1 37.6L48.1 43.7L49.8 47.4L52.3 55.2L54.3 59.2L53.9 61.6L53.8 62.0L53.1 62.5L53.0 63.2L52.7 63.5L52.0 63.5L51.5 64.1L50.5 64.0L50.3 64.4L49.8 64.4L49.1 63.9L48.3 64.0L46.3 62.3L45.6 59.6L42.2 50.7L40.9 46.2L37.5 40.6L37.1 40.6L34.7 42.0L34.6 42.7L33.7 43.6L32.9 43.9L32.0 43.8L31.9 44.3L30.8 45.3L29.6 45.6L29.1 45.4L29.0 45.8L28.5 46.3L27.5 46.8L26.4 46.8L26.1 46.5L26.0 47.0L25.5 47.5L24.6 47.9L23.4 48.0L23.0 47.8L23.0 48.3L21.9 49.3L21.8 49.7L21.5 50.1L21.1 50.0L20.9 51.7L20.5 52.5L20.0 52.9L19.7 52.8L19.7 53.7L19.3 54.9L18.7 55.5L18.2 55.4L18.0 57.1L17.3 58.3L16.8 58.2L16.6 60.0L16.2 60.8L15.8 61.3L15.4 61.2L15.5 61.9L14.8 63.9L14.5 64.3L14.2 64.1L14.2 65.1L13.8 66.2L13.2 67.1L12.8 67.0L12.9 67.6L12.2 69.3L11.8 69.7L11.3 69.6L11.3 70.5L10.9 71.4L10.4 71.8L9.7 72.0L9.5 72.9L9.1 73.3L8.3 73.7L8.0 74.7L7.1 75.9L7.0 74.0L6.4 76.0L5.5 77.4L5.5 74.5L5.0 76.6L4.0 77.9L4.3 74.5L5.5 70.2L5.4 69.9L3.5 76.2L2.4 77.9L3.0 74.2L2.1 75.2L2.0 75.0L3.3 68.8L4.9 62.4L6.1 58.9L7.1 53.8L8.5 48.6L11.0 36.0L13.8 28.1L14.2 27.5L14.9 26.8L19.7 24.8L25.8 21.7L27.7 20.4L29.0 19.9L31.5 19.6L31.7 18.5L30.9 15.1L31.2 14.2L31.4 10.4z' },
    shape: LANNER,
    size: 1.02, // a unit of its Shape is 33.5 cm, of the falcon's 33
    beat: { level: { up: 27, down: 40, rate: 4.4 }, hard: { up: 45, down: 62, rate: 5.1 } },
    glide: -1,
    soar: 2,
    soarArch: 0.01,
    drawn: 0.8,
    hunt: { cruiseSpeed: 0.35, cruiseTurn: 1.25, attackTurn: 3.0, stoopSpeed: 2.0, stoopTurn: 1.8, stoopChance: 0.3 },
    flight: { cruise: 0.42, dive: 0.8, drop: 0.4, turn: 2.05, diveTurn: 1.5, climb: 0.65, climbLoss: 0.25, climbTime: 7, levelRest: 10, glideRest: 5, sprint: { speed: 0.675, gather: 2.2, time: 6, up: 0.2 }, swoop: false },
    lands: { Hills: 'rare' },
    prey: { Starling: 'real', Pigeon: 'real' },
  },
  {
    id: 'osprey',
    name: 'osprey',
    many: 'ospreys',
    way: 'A fisher: long narrow wings, raised at the wrist, that hover over the water and haul a heavy fish up out of it.',
    // Banking, seen from beneath, its long wings crooked in an M.
    picture: { box: '0 -2 100 92', tip: '', path: 'M93.8 11.2L93.9 11.7L93.5 15.2L91.7 19.1L89.7 22.2L89.7 22.6L89.9 22.7L91.6 20.8L93.7 17.8L95.0 15.4L96.1 14.4L96.5 13.6L96.6 14.4L96.2 17.9L94.3 21.2L92.8 23.3L91.4 24.8L91.3 25.3L91.4 25.5L91.7 25.4L93.1 24.0L96.2 19.8L97.9 18.6L98.0 18.9L96.9 22.6L95.0 25.5L93.6 27.0L93.3 29.9L92.8 31.3L91.9 32.3L91.4 36.1L89.8 43.2L88.3 47.4L86.8 50.1L68.6 50.7L63.7 51.4L61.9 52.1L61.8 52.5L62.1 53.1L61.6 54.6L61.6 55.5L61.8 55.8L62.2 57.8L62.6 58.3L62.6 60.2L62.9 61.1L62.9 61.8L63.5 63.4L63.5 64.5L63.0 64.4L61.5 62.7L60.5 62.1L59.8 61.3L58.9 60.9L58.5 60.6L58.5 60.2L57.0 59.2L56.3 58.3L54.4 57.8L53.6 57.0L53.1 57.1L52.0 57.9L50.9 59.2L48.3 62.7L39.4 76.9L36.5 76.9L32.0 76.0L24.8 73.8L21.5 72.4L19.2 72.3L17.1 71.4L16.5 70.9L13.8 71.3L10.2 71.3L6.9 70.3L8.8 69.3L13.5 69.0L15.3 68.6L15.3 68.1L12.6 68.5L7.2 68.5L6.6 68.3L3.0 66.5L5.3 66.2L9.0 66.3L12.5 66.0L13.6 65.8L13.8 65.6L13.6 65.3L12.1 65.4L10.1 65.4L6.1 64.9L2.1 63.2L2.2 63.0L3.8 62.7L10.0 63.0L7.4 62.7L3.8 60.9L5.6 60.6L10.5 60.7L12.2 59.5L13.0 59.5L13.4 59.8L13.8 59.3L14.6 59.3L15.1 59.8L15.1 59.4L15.5 59.2L16.3 59.3L16.9 59.8L17.1 59.3L18.0 59.3L18.6 59.8L19.0 59.3L19.9 59.3L20.6 59.9L20.5 59.5L20.8 59.2L21.5 59.2L22.2 59.7L22.2 59.3L22.5 59.0L23.1 59.0L23.9 59.6L23.8 58.9L24.1 58.5L24.8 58.6L25.4 59.2L25.3 58.5L25.5 58.2L26.2 58.2L26.9 58.7L26.9 58.1L27.2 57.8L27.7 57.8L28.5 58.3L28.3 57.4L28.8 56.1L29.5 55.2L30.1 55.3L29.9 54.5L30.5 53.1L31.0 52.5L31.8 52.5L31.8 51.2L32.6 49.8L32.9 49.6L33.5 49.7L33.5 48.7L34.0 47.7L34.9 47.0L35.4 47.2L35.4 46.3L35.8 45.4L36.8 44.8L37.4 45.0L37.4 44.1L38.3 43.0L38.9 42.6L39.7 42.9L40.7 41.8L42.0 40.9L39.8 33.8L39.0 30.7L29.4 22.4L29.4 22.2L30.5 21.2L31.2 19.7L32.4 19.4L33.4 17.9L34.5 17.7L35.4 16.7L36.6 16.5L37.6 15.5L39.1 15.5L40.1 14.7L41.8 14.8L43.4 14.4L45.9 26.9L49.6 30.4L49.6 30.6L51.0 31.9L52.2 33.5L53.2 34.4L53.5 34.4L54.9 33.8L56.3 33.5L56.4 32.8L57.4 32.2L58.7 32.2L59.4 32.6L59.4 32.0L60.0 31.5L61.3 31.4L62.4 31.9L62.5 31.3L63.3 31.0L64.9 31.1L65.6 31.5L65.7 31.1L66.0 30.9L67.7 30.8L68.2 30.9L69.0 31.4L69.0 31.0L69.3 30.8L70.6 30.7L71.8 30.9L72.4 31.4L72.4 30.9L73.7 30.7L75.2 31.0L75.8 31.4L75.7 30.6L76.0 30.2L76.3 30.1L77.0 30.4L76.9 29.3L77.1 29.0L77.8 29.0L78.2 29.3L77.9 28.9L78.1 28.1L78.5 27.8L79.2 28.1L79.2 26.9L79.7 26.6L80.3 26.9L80.2 25.8L80.8 25.3L81.3 25.5L81.0 24.9L81.1 24.3L81.7 23.8L82.1 24.0L82.0 23.0L82.5 22.3L83.0 22.5L82.9 21.5L83.1 21.0L83.5 20.7L83.9 21.0L83.7 20.5L83.8 19.8L84.2 19.4L84.8 19.4L84.8 18.7L85.3 18.1L87.1 17.4L88.8 14.7L89.5 13.2L90.2 12.6L90.9 11.6L91.0 12.5L90.6 15.7L89.7 17.5L89.8 17.7L91.4 14.9L92.2 12.9z' },
    shape: OSPREY,
    size: 1.67, // a unit of its Shape is 55 cm, of the falcon's 33
    beat: { level: { up: 25, down: 38, rate: 3.1 }, hard: { up: 45, down: 64, rate: 3.6 } },
    glide: -3,
    soar: 3,
    soarArch: 0.07,
    drawn: 0.7,
    hunt: { cruiseSpeed: 0.34, cruiseTurn: 0.9, attackTurn: 2.1, stoopSpeed: 1.75, stoopTurn: 1.4, stoopChance: 0.5 },
    flight: { cruise: 0.4, dive: 0.76, drop: 0.42, turn: 1.55, diveTurn: 1.2, climb: 0.62, climbLoss: 0.2, climbTime: 6, levelRest: 7, glideRest: 3, swoop: false },
    fisher: true,
    lands: {},
    prey: {},
  },
  {
    id: 'harrier',
    name: 'marsh harrier',
    many: 'marsh harriers',
    way: 'Light on long wings held up in a V: it sails lower and slower than any other without falling, and turns and drops on the spot.',
    // Sailing over, seen from beneath.
    picture: { box: '0 -2 100 92', tip: '', path: 'M91.8 13.9L92.0 14.0L92.0 14.8L90.1 17.0L87.3 19.0L83.1 21.1L83.4 21.2L84.7 20.8L93.4 17.2L96.3 16.3L96.6 16.5L96.4 16.9L95.7 17.8L94.5 18.7L90.7 20.7L87.2 22.0L86.4 22.4L86.7 22.5L88.2 22.2L88.3 22.0L89.4 22.0L91.8 21.2L92.5 21.2L96.3 20.5L97.8 20.5L98.0 20.8L97.4 21.3L95.7 22.3L88.2 24.4L88.3 24.6L89.4 24.6L92.5 24.2L95.8 24.2L96.4 24.2L96.4 24.6L96.1 24.9L94.8 25.4L94.3 25.4L90.8 26.5L90.5 26.8L90.6 27.1L89.9 28.0L87.1 29.2L86.8 29.9L86.2 30.5L84.8 31.3L84.7 32.1L84.1 32.8L82.5 33.5L82.1 34.6L80.4 35.7L79.9 36.8L79.4 37.4L78.2 38.0L78.3 38.2L78.2 38.7L77.5 39.6L77.1 39.7L77.1 40.4L76.8 40.8L75.5 41.8L74.5 43.1L73.3 43.5L72.2 44.6L71.0 45.0L70.5 46.5L69.4 47.1L68.8 48.2L68.3 48.6L67.2 48.9L66.5 49.8L65.3 50.2L64.8 51.1L63.4 51.6L63.0 52.1L62.9 52.5L61.3 53.5L60.5 54.2L60.4 54.4L60.6 54.7L60.5 55.3L59.8 56.0L59.0 56.1L58.8 56.3L59.1 56.7L59.2 57.3L58.6 57.9L58.6 58.3L59.8 60.1L64.3 63.9L70.7 68.3L71.5 69.5L71.5 69.8L70.9 70.4L68.7 71.3L67.7 71.3L66.9 72.2L66.2 72.7L64.3 72.8L63.3 73.7L62.0 74.1L59.9 73.8L59.2 73.2L58.7 72.4L55.2 67.4L53.5 64.6L51.8 63.4L50.8 63.0L47.5 61.1L46.6 61.5L45.9 61.5L45.4 61.9L44.2 62.0L43.5 62.6L42.5 62.6L41.4 63.4L40.2 63.1L38.9 63.4L38.1 63.1L37.4 63.7L36.2 63.8L35.4 64.4L33.6 64.5L32.6 65.1L30.7 65.0L29.7 65.3L28.7 65.3L27.7 65.9L26.1 65.8L24.5 66.6L23.3 66.4L21.8 67.2L20.1 66.8L19.0 67.5L17.2 67.5L15.5 68.7L15.0 68.9L13.5 68.7L11.1 71.3L9.9 71.5L9.7 70.9L10.8 67.7L10.7 67.2L8.6 69.9L7.2 70.6L6.1 70.6L6.1 69.8L7.5 66.8L8.3 65.8L8.2 65.3L6.7 66.7L5.4 67.4L3.4 67.5L3.0 67.2L3.6 66.2L6.0 64.1L7.1 62.7L7.0 62.6L6.0 63.4L4.7 63.8L3.6 63.8L2.2 63.4L2.0 63.1L6.0 61.2L8.6 59.3L8.5 59.2L6.5 59.9L5.0 60.0L2.9 59.2L4.8 59.2L6.1 58.9L9.1 58.0L11.4 56.8L15.6 55.1L17.5 54.0L21.8 52.4L22.9 52.1L28.8 51.7L34.7 51.0L35.7 48.0L36.3 47.5L37.6 46.9L40.0 46.6L41.3 46.8L44.4 46.6L46.5 45.9L48.2 44.5L54.6 38.1L59.0 32.8L60.1 32.1L63.0 29.7L67.3 27.2L69.9 25.3L73.9 22.7L82.4 15.9L83.9 15.0L84.1 15.1L83.9 16.1L83.1 17.2L81.2 19.1L77.3 21.9L77.1 22.1L77.2 22.2L83.1 19.2L91.8 14.0z' },
    shape: HARRIER,
    size: 1.23, // a unit of its Shape is 40.5 cm, of the falcon's 33
    beat: { level: { up: 25, down: 38, rate: 3.3 }, hard: { up: 42, down: 59, rate: 3.8 } },
    glide: 10,
    soar: 12,
    drawn: 0.65,
    hunt: { cruiseSpeed: 0.28, cruiseTurn: 1.3, attackTurn: 3.2, stoopSpeed: 1.4, stoopTurn: 2.2, stoopChance: 0.2 },
    flight: { cruise: 0.3, dive: 0.62, drop: 0.36, turn: 2.3, diveTurn: 2.4, climb: 0.6, climbLoss: 0.2, climbTime: 7, levelRest: 7, glideRest: 3, swoop: false },
    lands: {},
    prey: { Coot: 'real', 'Young coot': 'real', Starling: 'rare' },
  },
];

// A kind's number, as Predator.kind in common.wgsl, and its record.
export const raptorNumber = (id: RaptorId): number => RAPTORS.findIndex((r) => r.id === id);
export const raptor = (id: RaptorId): Raptor => RAPTORS[raptorNumber(id)];

// The games show every kind's wings beating this much of the real bird's rate.
// Birds here fly far fewer of their own lengths a second than real ones, so at
// the full rate their wings whirr. Judged by eye.
const BEAT_PACE = 0.5;

// How hard a bird of prey works its wings climbing at this slope, its sine: 0 to
// 1. As raptor_work in common.wgsl.
const climbWork = (rise: number): number => {
  const x = Math.min(Math.max((rise - 0.35) / 0.35, 0), 1);
  return x * x * (3 - 2 * x);
};

// How far it rests its wings `t` seconds into a steep climb, 0 to 1, beating them
// in bursts between. As climb_rest in common.wgsl.
export const climbRest = (t: number): number => {
  const ease = (from: number, x: number) => {
    const y = Math.min(Math.max((x - from) / 0.4, 0), 1);
    return y * y * (3 - 2 * y);
  };
  return ease(1.6, t % 4) * (1 - ease(3.6, t % 4));
};

// How many times a second a kind is shown beating its wings, climbing at this
// slope, its sine, or sprinting or carrying a bird off (`sprint`, 0 to 1). As raptor_beat in common.wgsl.
export const beatRate = (id: RaptorId, rise: number, sprint = 0): number => {
  const { level, hard } = raptor(id).beat;
  return BEAT_PACE * (level.rate + (hard.rate - level.rate) * Math.max(climbWork(rise), sprint));
};

// The fields of the shaders' Raptor, in the order raptorTable writes them.
const RAPTOR_FIELDS: [name: string, type: 'u32' | 'f32' | 'vec2f' | 'vec3f'][] = [
  ['first', 'u32'], // where its solid begins in the buffer of them, and how many vertices it has
  ['vertices', 'u32'],
  ['size', 'f32'], // times predator_size
  ['cruise_speed', 'f32'], // these as Hunt in raptors.ts
  ['cruise_turn', 'f32'],
  ['attack_turn', 'f32'],
  ['stoop_speed', 'f32'],
  ['stoop_turn', 'f32'],
  ['stoop_chance', 'f32'],
  ['wing_root', 'f32'], // and these as Shape in raptor-mesh.ts
  ['wing_arch', 'f32'],
  ['tail_close', 'f32'],
  ['hip', 'vec2f'],
  ['holds', 'f32'],
  ['beat_level', 'vec3f'], // and these as Beat in raptors.ts: its wings' top and bottom, in radians, and beats a second
  ['beat_hard', 'vec3f'],
  ['glide', 'f32'], // and as Raptor.glide there, in radians
  ['soar', 'f32'], // and soaring
  ['soar_arch', 'f32'],
  ['drawn', 'f32'], // how far its hands are drawn back gliding
  ['cruise_beats', 'f32'], // seconds from one burst of beats to the next, cruising on the level; 0, it only glides
];

// The kinds as the shaders have them: each one's number, as HAWK_KIND, and
// raptor_figures, the figures of each. `vertices` is how many each one's solid
// has; they lie one after another in the buffer.
//
// The figures lie in one plain list of numbers, not a list of Raptors: Firefox
// on a Mac hands a constant list of structs to Metal in a way that, past some
// size, does not compile ("cannot have global constructors").
export function raptorTable(vertices: number[]): string {
  let first = 0;
  const wings = ({ up, down, rate }: Beat): number[] => [(up * Math.PI) / 180, (-down * Math.PI) / 180, rate * BEAT_PACE];
  const rows = RAPTORS.map(({ shape, size, hunt, beat, glide, soar, soarArch, drawn, cruiseBeats }, k) => {
    const row = [
      first, vertices[k], size,
      hunt.cruiseSpeed, hunt.cruiseTurn, hunt.attackTurn, hunt.stoopSpeed, hunt.stoopTurn, hunt.stoopChance,
      shape.wingRoot, shape.wingArch, shape.tailClose, ...shape.leg.hip, shape.leg.holds,
      ...wings(beat.level), ...wings(beat.hard), (glide * Math.PI) / 180,
      (soar * Math.PI) / 180, soarArch ?? shape.wingArch, drawn, cruiseBeats ?? 0,
    ];
    first += vertices[k];
    return row;
  });
  const each = rows[0].length;
  // The fields of Raptor in order, each from its place in a kind's row.
  let at = 0;
  const next = (): string => `RAPTOR_FIGURES[i + ${at++}u]`;
  const fields = RAPTOR_FIELDS.map(([, type]) => {
    if (type === 'u32') return `u32(${next()})`;
    if (type === 'vec2f') return `vec2f(${next()}, ${next()})`;
    if (type === 'vec3f') return `vec3f(${next()}, ${next()}, ${next()})`;
    return next();
  });
  if (at !== each) throw new Error(`Raptor has ${at} figures, its rows ${each}`);
  return `${RAPTORS.map(({ id }, k) => `const ${id.toUpperCase()}_KIND = ${k}u;\n`).join('')}
struct Raptor {
${RAPTOR_FIELDS.map(([name, type]) => `  ${name}: ${type},\n`).join('')}}
const RAPTOR_COUNT = ${RAPTORS.length}u;
const RAPTOR_FIGURES = array<f32, ${each * RAPTORS.length}>(
${rows.map((row) => `  ${row.map((x) => `f32(${x})`).join(', ')},\n`).join('')});
fn raptor_figures(kind: u32) -> Raptor {
  let i = min(kind, RAPTOR_COUNT - 1u) * ${each}u;
  return Raptor(${fields.join(', ')});
}
`;
}
