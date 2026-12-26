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

import { FALCON, GOSHAWK, HAWK, HOBBY, MERLIN, SPARROWHAWK, EAGLE, SEA_EAGLE, BALD_EAGLE, GYRFALCON, SAKER, LANNER, type Shape } from './raptor-mesh';

export type RaptorId = 'hawk' | 'falcon' | 'goshawk' | 'hobby' | 'merlin' | 'sparrowhawk' | 'eagle' | 'seaeagle' | 'bald' | 'gyrfalcon' | 'saker' | 'lanner';
export type Land = 'Hills' | 'Sea' | 'Mountains' | 'City';
export type Quarry = 'Starling' | 'Rook' | 'Jackdaw' | 'Swift' | 'Sparrow' | 'Pigeon' | 'Gull';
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
    picture: {
      box: '0 2 100 86',
      tip: '',
      path: 'M50 62C34 56 22 46 16 34L26 22C40 28 54 36 64 46zM23.3 27.2C18.8 19.6 15.4 11.5 17 6C19.6 8.4 24.2 17.2 28.7 24.8zM21.6 29.9C14.9 22.9 9.1 15.1 9 9C12.3 11 19.6 19.2 26.4 26.1zM20 32.2C12.1 26.6 5.1 20 4 14C7.6 15.4 16.1 22.1 24 27.8zM18.5 34.6C10.4 31.1 2.9 26.4 1 21C4.6 21.4 13.4 25.9 21.5 29.4zM19 37.8C11 36 3.5 32.9 1 28C4.3 27.7 13.1 30.3 21 32.2zM22.5 41.7C15.3 40.9 8.1 39.6 5 35C8.1 31.5 16.3 31.5 23.5 32.3zM27.3 45.7C20.5 46.1 13.7 46.1 10 42C12.3 38.1 19.9 36.7 26.7 36.3zM32.2 49.6C26.2 51.2 20.1 52.3 16 49C17.3 44.7 23.8 42 29.8 40.4zM37.7 54.4C32.5 56.4 27.1 58 23 55C23.6 50.7 29.1 47.6 34.3 45.6zM44 59.3C39.6 61.3 35 62.9 31 60C31.1 55.8 35.6 52.7 40 50.7zM56 46C55 34 60 26 66 19L76 26C77 34 75 41 71 47zM65 24.3C65 16.2 64.5 8.2 66 4C69.5 6.7 71 15.6 71 23.7zM67.1 23.4C69.4 15.6 71.3 7.6 74 4C76.5 7.6 75.3 16.7 72.9 24.6zM69.3 23.7C73.6 16.8 77.5 9.8 81 7C82.5 11.1 79 19.5 74.7 26.3zM70.8 25C76.6 19.9 82 14.5 86 13C86.4 17.3 81 24 75.2 29zM68.7 27.7C74.3 23.7 80.1 20.1 85 21C84.8 25.1 78.9 30.3 73.3 34.3zM68.2 32.4C73 30 78 28 82 30C81.6 33.8 76.6 37.2 71.8 39.6zM40 68C46 54 58 44 68 44C76 45 80 50 78 58C74 66 64 72 54 73C46 73 42 71 40 68zM64 46C70 41 78 40 82.5 42.5C85.5 44.2 87 46.5 87 49C89.5 51 90 54 88.2 57.5C87.4 55.6 86 55 84.3 55.4C82 58.5 78 61 72 62zM48.5 69.7C36.5 71.3 24.4 72.5 18 70C22.1 66.4 35.5 63.9 47.5 62.3zM49 70.6C36.2 74.2 23.3 77.4 16 76C20 71.8 34.2 67 47 63.4zM50.5 71.4C38.9 76.6 27.2 81.5 20 81C23.1 76.3 35.9 69.8 47.5 64.6zM52.2 71C43 77.8 33.6 84.3 27 85C28.7 80 38.6 71.8 47.8 65zM54.5 71.8C47.7 77.8 40.6 83.5 35 84C35.6 79.5 42.7 72.2 49.5 66.2zM62.2 60.5C70.2 64.5 78 69 80 75C75.2 77.1 65.8 73.5 57.8 69.5zM69.6 54.1C77.6 57.3 85.4 60.8 88 66C83.7 68 74.4 65.1 66.4 61.9zM76.7 72C82.2 70.2 87.8 69.4 91 71C89 71.8 82.7 73.2 77.3 75zM77.4 72C83.2 72.7 88.7 74.2 91 77C88.8 76.9 82.4 75.6 76.6 75zM78.1 72.5C81.9 75.3 85 78.8 85 82C83.5 81 79.7 77.4 75.9 74.5zM84.7 63C89.8 61.2 95 60.4 98 62C96.1 62.8 90.3 64.2 85.3 66zM85.4 63C91.2 63.7 96.7 65.2 99 68C96.8 67.9 90.4 66.6 84.6 66zM86.1 63.5C89.9 66.3 93 69.8 93 73C91.5 72 87.7 68.4 83.9 65.5z',
    },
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
    // In a dive, its pointed wings folded back: drawn level, and tipped down.
    picture: {
      box: '8 -24 84 96',
      tip: 'rotate(44 52 32)',
      path: 'M99 35C98.5 32.5 97.3 31 95.5 30C94 25.5 90 22.8 85 22.5C78 20 70 19.5 62 21C52 22.5 44 24.5 37 26L18 25.5C16.5 28.5 16.5 32 18 35L37 36C45 39 54 41.5 63 41.5C73 41.5 81 40 87.5 37.5C90.5 37 93 36.3 95.3 36C96.6 36.2 97.3 37 97.5 38.2C98.8 37.5 99.3 36.3 99 35zM83 26C82 16 77 10.5 69 9.5C50 8.5 28 9 6 8.5C20 14 34 18 47 22L60 29zM60 32L48 40C35 44.5 22 50 9 58C30 55 50 54.5 69 53.5C78 52.5 83 45 83 34z',
    },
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
    // Banking, from beneath: the outline of its Shape, so as measured.
    picture: {
      box: '0 -2 100 92',
      tip: 'rotate(-28 50 46)',
      path: 'M50.0 25.2L50.3 25.7L50.7 26.3L51.3 27.0L52.1 28.3L52.6 30.1L52.8 32.0L52.6 32.3L55.0 32.1L59.9 32.0L63.9 31.7L67.5 31.2L71.1 30.8L74.8 30.9L78.7 31.4L83.0 32.0L86.3 32.6L86.3 32.4L89.6 32.2L91.3 33.0L90.0 33.8L86.3 35.0L86.3 34.4L94.3 34.3L96.1 35.1L94.4 35.8L86.3 37.1L86.3 36.4L96.5 37.3L98.2 38.4L96.5 38.8L86.3 39.1L86.3 38.4L96.4 39.7L98.0 40.8L96.2 41.2L86.3 41.1L86.3 40.5L95.4 42.0L97.0 43.2L95.2 43.6L86.3 43.1L86.3 42.5L92.4 43.3L94.1 44.4L92.3 44.9L86.3 45.1L86.3 45.0L83.0 45.6L79.7 46.4L76.4 47.4L73.1 48.1L69.8 48.5L64.8 48.8L61.5 48.9L58.3 48.7L55.0 48.3L52.6 47.9L53.6 51.2L54.0 53.2L55.0 67.7L55.0 67.7L54.1 69.0L53.4 69.9L52.6 69.9L51.8 70.5L50.9 70.4L50.0 70.7L49.1 70.4L48.2 70.5L47.4 69.9L46.6 69.9L45.9 69.0L45.0 67.7L45.0 67.7L46.0 53.2L46.4 51.2L47.4 47.9L45.0 48.3L41.8 48.7L38.5 48.9L35.1 48.8L30.2 48.5L26.9 48.1L23.6 47.4L20.3 46.4L17.0 45.6L13.7 45.0L13.7 45.1L7.7 44.9L5.9 44.4L7.6 43.3L13.7 42.5L13.7 43.1L4.8 43.6L3.0 43.2L4.6 42.0L13.7 40.5L13.7 41.1L3.8 41.2L2.0 40.8L3.6 39.7L13.7 38.4L13.7 39.1L3.5 38.8L1.8 38.4L3.5 37.3L13.7 36.4L13.7 37.1L5.6 35.8L3.9 35.1L5.7 34.3L13.7 34.4L13.7 35.0L10.0 33.8L8.7 33.0L10.4 32.2L13.7 32.4L13.7 32.6L17.0 32.0L21.3 31.4L25.3 30.9L28.9 30.8L32.5 31.2L36.1 31.7L40.1 32.0L45.0 32.1L47.4 32.3L47.2 32.0L47.4 30.1L47.9 28.3L48.7 27.0L49.3 26.3L49.7 25.7L50.0 25.2z',
    },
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
    // Banking, from beneath, the other way from the goshawk: the outline of its
    // Shape, so as measured.
    picture: {
      box: '0 -2 100 92',
      tip: 'rotate(28 50 44)',
      path: 'M50.0 24.7L50.1 24.8L50.5 25.1L50.9 25.8L51.4 26.6L51.9 27.7L52.2 28.8L52.5 30.3L53.2 31.8L57.0 31.9L60.5 31.3L64.3 30.4L68.0 29.8L70.5 29.8L73.2 30.2L76.3 31.3L81.9 32.9L85.3 34.2L87.8 35.2L87.8 35.4L96.5 39.8L97.9 40.6L96.5 40.9L87.8 37.4L87.8 37.0L96.5 41.4L98.1 42.2L96.4 42.7L87.8 39.1L87.8 38.8L94.6 42.3L96.2 43.1L94.5 43.7L87.8 40.9L87.8 40.7L91.8 42.4L93.4 43.3L91.7 43.9L87.8 42.8L87.8 42.5L89.2 42.9L90.6 43.8L89.1 44.4L87.8 44.5L86.3 44.7L80.5 44.7L74.5 44.5L69.5 45.1L65.5 45.6L61.2 46.2L57.4 46.9L53.9 47.5L52.5 51.3L53.1 54.4L54.6 62.5L53.9 63.5L53.2 64.1L52.4 64.2L51.6 64.6L50.8 64.6L50.0 64.8L49.2 64.6L48.4 64.6L47.6 64.2L46.8 64.1L46.1 63.5L45.4 62.5L46.9 54.4L47.5 51.3L46.1 47.5L42.6 46.9L38.8 46.2L34.5 45.6L30.5 45.1L25.5 44.5L19.5 44.7L13.7 44.7L12.2 44.5L10.9 44.4L9.4 43.8L10.8 42.9L12.2 42.5L12.2 42.8L8.3 43.9L6.6 43.3L8.1 42.4L12.2 40.7L12.2 40.9L5.5 43.7L3.8 43.1L5.4 42.3L12.2 38.8L12.2 39.1L3.6 42.7L1.9 42.2L3.5 41.4L12.2 37.0L12.2 37.4L3.5 40.9L2.1 40.6L3.5 39.8L12.2 35.4L12.2 35.2L14.7 34.2L18.1 32.9L23.7 31.3L26.8 30.2L29.5 29.8L32.0 29.8L35.7 30.4L39.5 31.3L43.0 31.9L46.8 31.8L47.5 30.3L47.8 28.8L48.1 27.7L48.6 26.6L49.1 25.8L49.5 25.1L49.9 24.8L50.0 24.7z',
    },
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
    // Banking, from beneath: the outline of its Shape, so as measured.
    picture: {
      box: '0 -2 100 92',
      tip: 'rotate(-24 50 44)',
      path: 'M50.0 24.7L50.1 24.7L50.1 24.7L50.1 24.8L50.0 24.9L50.2 24.9L50.2 25.2L50.7 25.7L51.0 26.1L51.4 26.6L51.8 27.1L52.1 27.8L52.4 28.5L52.7 29.8L52.9 30.8L53.1 31.6L53.9 33.5L56.7 33.5L61.7 32.8L66.4 32.3L70.1 32.8L71.5 33.4L74.8 34.6L78.1 35.3L81.3 36.0L84.6 36.8L87.8 37.6L90.3 39.2L86.3 37.3L93.3 38.3L95.1 38.9L93.1 39.9L86.3 39.8L86.3 39.3L96.0 40.1L98.0 40.9L95.8 42.0L86.3 41.9L86.3 41.4L95.7 42.2L97.8 43.5L95.5 44.4L86.3 44.0L86.3 43.4L92.5 43.8L94.5 44.8L92.4 46.1L86.3 45.8L86.3 45.4L89.8 45.2L91.5 46.2L89.6 47.7L86.3 47.8L90.3 45.2L87.8 47.5L84.6 48.3L81.3 48.4L78.1 48.8L74.8 48.7L71.5 48.4L68.3 48.7L65.0 48.8L61.7 49.3L58.6 49.8L55.3 49.9L52.0 50.3L53.1 55.0L55.0 67.1L55.0 67.1L54.3 68.1L53.4 68.8L52.6 69.0L51.7 69.4L50.9 69.3L50.0 69.4L49.1 69.3L48.3 69.4L47.4 69.0L46.6 68.8L45.7 68.1L45.0 67.1L45.0 67.1L46.9 55.0L48.0 50.3L44.7 49.9L41.4 49.8L38.3 49.3L35.0 48.8L31.7 48.7L28.5 48.4L25.2 48.7L21.9 48.8L18.7 48.4L15.4 48.3L12.2 47.5L9.7 45.2L13.7 47.8L10.4 47.7L8.5 46.2L10.2 45.2L13.7 45.4L13.7 45.8L7.6 46.1L5.5 44.8L7.5 43.8L13.7 43.4L13.7 44.0L4.5 44.4L2.2 43.5L4.3 42.2L13.7 41.4L13.7 41.9L4.2 42.0L2.0 40.9L4.0 40.1L13.7 39.3L13.7 39.8L6.9 39.9L4.9 38.9L6.7 38.3L13.7 37.3L9.7 39.2L12.2 37.6L15.4 36.8L18.7 36.0L21.9 35.3L25.2 34.6L28.5 33.4L29.9 32.8L33.6 32.3L38.3 32.8L43.3 33.5L46.1 33.5L46.9 31.6L47.1 30.8L47.3 29.8L47.6 28.5L47.9 27.8L48.2 27.1L48.6 26.6L49.0 26.1L49.3 25.7L49.8 25.2L49.8 24.9L50.0 24.9L49.9 24.8L49.9 24.7L49.9 24.7z',
    },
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
    // Banking, from beneath: the outline of its Shape, so as measured.
    picture: { box: '0 -2 100 92', tip: 'rotate(26 50 46)', path: 'M50.0 24.7L50.1 24.7L50.0 24.7L50.1 24.8L50.0 24.9L50.2 24.9L50.2 25.2L50.7 25.7L50.9 26.0L51.2 26.3L51.5 26.8L51.9 27.5L52.1 28.2L52.4 29.2L52.7 30.2L52.9 31.0L52.7 31.5L54.8 31.3L60.7 30.5L65.5 29.9L69.4 29.0L74.2 28.4L79.6 28.7L83.6 29.0L87.0 31.3L83.6 29.3L86.2 28.8L88.7 28.8L86.3 30.8L83.6 32.1L83.6 32.0L90.7 31.1L94.1 31.4L90.8 33.1L83.6 34.7L83.6 34.6L94.1 34.3L97.4 35.0L94.2 36.3L83.6 37.4L83.6 37.3L94.6 37.7L98.0 38.7L94.8 39.8L83.6 40.1L83.6 39.9L93.3 41.0L96.7 42.2L93.4 43.0L83.6 42.7L83.6 42.5L90.2 43.2L93.6 44.3L90.3 45.2L83.6 45.3L87.0 44.1L83.6 45.5L80.0 47.3L75.2 48.9L70.4 50.4L65.5 50.3L60.7 49.5L56.3 48.6L52.7 48.0L54.0 52.6L55.0 72.8L55.0 72.8L54.3 73.5L53.5 73.6L52.7 73.8L51.9 73.6L50.9 73.8L50.0 73.5L49.1 73.8L48.1 73.6L47.3 73.8L46.5 73.6L45.7 73.5L45.0 72.8L45.0 72.8L46.0 52.6L47.3 48.0L43.7 48.6L39.3 49.5L34.5 50.3L29.6 50.4L24.8 48.9L20.0 47.3L16.4 45.5L13.0 44.1L16.4 45.3L9.7 45.2L6.4 44.3L9.8 43.2L16.4 42.5L16.4 42.7L6.6 43.0L3.3 42.2L6.7 41.0L16.4 39.9L16.4 40.1L5.2 39.8L2.0 38.7L5.4 37.7L16.4 37.3L16.4 37.4L5.8 36.3L2.6 35.0L5.9 34.3L16.4 34.6L16.4 34.7L9.2 33.1L5.9 31.4L9.3 31.1L16.4 32.0L16.4 32.1L13.7 30.8L11.3 28.8L13.8 28.8L16.4 29.3L13.0 31.3L16.4 29.0L20.4 28.7L25.8 28.4L30.6 29.0L34.5 29.9L39.3 30.5L45.2 31.3L47.3 31.5L47.1 31.0L47.3 30.2L47.6 29.2L47.9 28.2L48.1 27.5L48.5 26.8L48.8 26.3L49.1 26.0L49.3 25.7L49.8 25.2L49.8 24.9L50.0 24.9L49.9 24.8L50.0 24.7L49.9 24.7z' },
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
    // Banking, from beneath: the outline of its Shape, so as measured.
    picture: { box: '0 -2 100 92', tip: 'rotate(26 50 46)', path: 'M50.0 24.7L50.1 24.7L50.0 24.7L50.1 24.8L50.0 24.9L50.1 25.0L50.2 25.3L50.5 26.0L50.7 26.3L51.0 26.7L51.2 27.3L51.4 27.9L51.7 28.8L52.0 29.7L52.3 30.3L53.0 31.3L55.6 31.9L59.9 32.3L63.9 32.2L67.9 31.9L71.8 31.1L75.8 30.3L79.8 29.7L83.1 29.1L85.0 29.1L86.4 30.3L82.4 29.4L87.1 28.9L90.2 29.3L87.2 30.7L82.4 31.9L82.4 31.7L91.2 31.2L94.5 31.8L91.3 33.0L82.4 34.2L82.4 34.1L93.6 33.9L96.9 34.7L93.8 35.7L82.4 36.5L82.4 36.4L94.7 36.8L98.0 37.7L94.8 38.6L82.4 38.9L82.4 38.7L94.6 39.6L97.9 40.7L94.8 41.4L82.4 41.2L82.4 41.0L92.1 41.9L95.5 43.0L92.3 43.7L82.4 43.5L82.4 43.4L87.9 43.5L91.5 44.2L88.0 45.2L82.4 45.8L86.4 44.6L84.7 46.0L81.7 47.4L78.4 48.8L74.8 49.8L71.2 50.4L67.2 50.3L63.2 49.9L58.9 49.3L55.6 48.6L53.0 47.9L54.1 52.5L58.3 62.1L58.3 62.1L57.3 62.8L56.4 63.9L55.6 63.7L54.8 64.7L54.0 64.4L53.1 65.2L52.3 64.9L51.5 65.6L50.7 65.2L50.0 65.6L49.3 65.2L48.5 65.6L47.7 64.9L46.9 65.2L46.0 64.4L45.2 64.7L44.4 63.7L43.6 63.9L42.7 62.8L41.7 62.1L41.7 62.1L45.9 52.5L47.0 47.9L44.4 48.6L41.1 49.3L36.8 49.9L32.8 50.3L28.8 50.4L25.2 49.8L21.6 48.8L18.3 47.4L15.3 46.0L13.6 44.6L17.6 45.8L12.0 45.2L8.5 44.2L12.1 43.5L17.6 43.4L17.6 43.5L7.7 43.7L4.5 43.0L7.9 41.9L17.6 41.0L17.6 41.2L5.2 41.4L2.1 40.7L5.4 39.6L17.6 38.7L17.6 38.9L5.2 38.6L2.0 37.7L5.3 36.8L17.6 36.4L17.6 36.5L6.2 35.7L3.1 34.7L6.4 33.9L17.6 34.1L17.6 34.2L8.7 33.0L5.5 31.8L8.8 31.2L17.6 31.7L17.6 31.9L12.8 30.7L9.8 29.3L12.9 28.9L17.6 29.4L13.6 30.3L15.0 29.1L16.9 29.1L20.2 29.7L24.2 30.3L28.2 31.1L32.1 31.9L36.1 32.2L40.1 32.3L44.4 31.9L47.0 31.3L47.7 30.3L48.0 29.7L48.3 28.8L48.6 27.9L48.8 27.3L49.0 26.7L49.3 26.3L49.5 26.0L49.8 25.3L49.9 25.0L50.0 24.9L49.9 24.8L50.0 24.7L49.9 24.7z' },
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
    // Banking, from beneath: the outline of its Shape, so as measured.
    picture: { box: '0 -2 100 92', tip: 'rotate(26 50 46)', path: 'M50.0 24.7L50.0 24.7L50.1 24.7L50.0 24.8L50.1 25.0L50.1 25.4L50.2 25.9L50.5 26.9L50.6 27.2L50.9 27.6L51.1 28.1L51.3 28.6L51.5 29.4L51.8 30.2L52.1 30.9L52.9 33.7L55.5 34.5L59.7 34.7L63.6 34.5L67.5 33.9L71.4 33.1L75.3 32.5L79.1 32.1L82.4 32.0L84.3 32.2L85.6 33.4L81.7 32.2L87.3 31.7L90.3 32.1L87.4 33.6L81.7 34.8L81.7 34.6L91.3 34.1L94.5 34.7L91.4 36.0L81.7 37.2L81.7 37.1L93.7 36.9L97.0 37.7L93.9 38.8L81.7 39.6L81.7 39.5L94.8 39.9L98.0 40.9L94.9 41.8L81.7 42.0L81.7 41.9L94.7 42.8L97.9 43.9L94.8 44.7L81.7 44.4L81.7 44.3L92.3 45.2L95.5 46.3L92.4 47.1L81.7 46.9L81.7 46.7L88.1 46.8L91.6 47.5L88.2 48.7L81.7 49.3L85.6 48.3L84.0 49.8L81.1 51.3L77.9 52.7L74.3 53.6L70.7 54.1L66.8 54.1L63.0 53.8L58.7 53.3L55.5 52.7L52.9 52.0L54.0 55.3L57.4 60.5L57.4 60.5L56.5 61.2L55.8 62.3L55.1 62.1L54.3 63.2L53.6 63.0L52.8 63.8L52.1 63.5L51.3 64.1L50.6 63.8L50.0 64.2L49.4 63.8L48.7 64.1L47.9 63.5L47.2 63.8L46.4 63.0L45.7 63.2L44.9 62.1L44.2 62.3L43.5 61.2L42.6 60.5L42.6 60.5L46.0 55.3L47.1 52.0L44.5 52.7L41.3 53.3L37.0 53.8L33.2 54.1L29.3 54.1L25.7 53.6L22.1 52.7L18.9 51.3L16.0 49.8L14.4 48.3L18.3 49.3L11.8 48.7L8.4 47.5L11.9 46.8L18.3 46.7L18.3 46.9L7.6 47.1L4.5 46.3L7.7 45.2L18.3 44.3L18.3 44.4L5.2 44.7L2.1 43.9L5.3 42.8L18.3 41.9L18.3 42.0L5.1 41.8L2.0 40.9L5.2 39.9L18.3 39.5L18.3 39.6L6.1 38.8L3.0 37.7L6.3 36.9L18.3 37.1L18.3 37.2L8.6 36.0L5.5 34.7L8.7 34.1L18.3 34.6L18.3 34.8L12.6 33.6L9.7 32.1L12.7 31.7L18.3 32.2L14.4 33.4L15.7 32.2L17.6 32.0L20.9 32.1L24.7 32.5L28.6 33.1L32.5 33.9L36.4 34.5L40.3 34.7L44.5 34.5L47.1 33.7L47.9 30.9L48.2 30.2L48.5 29.4L48.7 28.6L48.9 28.1L49.1 27.6L49.4 27.2L49.5 26.9L49.8 25.9L49.9 25.4L49.9 25.0L50.0 24.8L49.9 24.7L50.0 24.7z' },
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
    // Banking, from beneath: the outline of its Shape, so as measured.
    picture: { box: '0 -2 100 92', tip: 'rotate(26 50 46)', path: 'M50.0 24.7L50.0 24.7L50.1 24.7L50.0 24.8L50.1 25.0L50.2 25.4L50.2 26.0L50.5 27.0L50.7 27.3L50.9 27.7L51.2 28.2L51.4 28.8L51.7 29.7L52.0 30.6L52.2 31.2L53.1 32.4L53.0 33.6L55.6 34.2L59.9 34.4L63.9 34.3L67.9 33.9L71.8 33.4L75.8 32.8L79.8 32.4L83.1 32.1L85.0 32.2L86.4 33.4L82.4 32.2L87.1 31.8L90.2 32.1L87.2 33.4L82.4 34.5L82.4 34.4L91.2 33.9L94.5 34.5L91.3 35.6L82.4 36.7L82.4 36.5L93.6 36.4L96.9 37.1L93.8 38.1L82.4 38.8L82.4 38.7L94.7 39.1L98.0 39.9L94.8 40.7L82.4 41.0L82.4 40.8L94.6 41.7L97.9 42.6L94.8 43.3L82.4 43.1L82.4 43.0L92.1 43.7L95.5 44.7L92.3 45.4L82.4 45.2L82.4 45.1L87.9 45.2L91.5 45.8L88.0 46.8L82.4 47.4L86.4 46.2L84.7 47.3L81.7 48.5L78.4 49.6L74.8 50.6L71.2 51.1L67.2 51.3L63.2 51.2L58.9 51.0L55.6 50.7L53.0 50.5L54.1 54.6L57.8 63.3L57.8 63.3L56.8 63.7L56.0 64.3L55.3 64.2L54.5 64.8L53.7 64.7L52.9 65.1L52.2 65.0L51.4 65.3L50.6 65.1L50.0 65.3L49.4 65.1L48.6 65.3L47.8 65.0L47.1 65.1L46.3 64.7L45.5 64.8L44.7 64.2L44.0 64.3L43.2 63.7L42.2 63.3L42.2 63.3L45.9 54.6L47.0 50.5L44.4 50.7L41.1 51.0L36.8 51.2L32.8 51.3L28.8 51.1L25.2 50.6L21.6 49.6L18.3 48.5L15.3 47.3L13.6 46.2L17.6 47.4L12.0 46.8L8.5 45.8L12.1 45.2L17.6 45.1L17.6 45.2L7.7 45.4L4.5 44.7L7.9 43.7L17.6 43.0L17.6 43.1L5.2 43.3L2.1 42.6L5.4 41.7L17.6 40.8L17.6 41.0L5.2 40.7L2.0 39.9L5.3 39.1L17.6 38.7L17.6 38.8L6.2 38.1L3.1 37.1L6.4 36.4L17.6 36.5L17.6 36.7L8.7 35.6L5.5 34.5L8.8 33.9L17.6 34.4L17.6 34.5L12.8 33.4L9.8 32.1L12.9 31.8L17.6 32.2L13.6 33.4L15.0 32.2L16.9 32.1L20.2 32.4L24.2 32.8L28.2 33.4L32.1 33.9L36.1 34.3L40.1 34.4L44.4 34.2L47.0 33.6L46.9 32.4L47.8 31.2L48.0 30.6L48.3 29.7L48.6 28.8L48.8 28.2L49.1 27.7L49.3 27.3L49.5 27.0L49.8 26.0L49.8 25.4L49.9 25.0L50.0 24.8L49.9 24.7L50.0 24.7z' },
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
    // Banking, from beneath: the outline of its Shape, so as measured.
    picture: { box: '0 -2 100 92', tip: 'rotate(26 50 46)', path: 'M50.0 24.7L50.1 24.7L50.1 24.7L50.1 24.8L50.0 24.9L50.2 25.0L50.2 25.4L50.2 25.8L50.6 26.0L50.9 26.3L51.2 26.8L51.5 27.3L51.8 27.9L52.0 28.6L52.2 29.8L52.4 30.6L52.6 31.4L51.8 31.8L55.2 31.1L57.5 31.0L62.0 30.7L66.6 30.2L69.9 30.3L73.3 30.7L76.7 32.1L80.2 33.6L83.6 34.7L87.1 35.9L91.1 37.3L87.4 36.1L95.7 38.6L97.2 39.1L95.7 39.8L87.4 38.2L87.4 38.1L96.4 40.1L98.0 40.9L96.4 41.3L87.4 40.3L87.4 40.1L95.2 41.8L96.6 42.7L95.1 43.2L87.4 42.4L87.4 42.1L93.8 43.0L95.3 44.0L93.7 44.4L87.4 44.6L87.4 44.1L92.0 44.2L93.3 45.1L91.8 45.6L87.4 46.5L91.1 45.1L89.3 45.9L85.9 46.7L83.1 47.1L77.9 47.2L74.5 47.4L71.2 47.9L67.8 48.2L64.3 48.7L60.9 49.4L58.1 49.4L55.2 49.4L51.8 49.3L53.7 54.7L57.2 65.8L57.2 65.8L56.0 67.5L54.9 68.3L53.7 68.5L52.5 69.0L51.2 68.9L50.0 69.2L48.8 68.9L47.5 69.0L46.3 68.5L45.1 68.3L44.0 67.5L42.8 65.8L42.8 65.8L46.3 54.7L48.2 49.3L44.8 49.4L41.9 49.4L39.1 49.4L35.7 48.7L32.2 48.2L28.8 47.9L25.5 47.4L22.1 47.2L16.9 47.1L14.1 46.7L10.7 45.9L8.9 45.1L12.6 46.5L8.2 45.6L6.7 45.1L8.0 44.2L12.6 44.1L12.6 44.6L6.3 44.4L4.7 44.0L6.2 43.0L12.6 42.1L12.6 42.4L4.9 43.2L3.4 42.7L4.8 41.8L12.6 40.1L12.6 40.3L3.6 41.3L2.0 40.9L3.6 40.1L12.6 38.1L12.6 38.2L4.3 39.8L2.8 39.1L4.3 38.6L12.6 36.1L8.9 37.3L12.9 35.9L16.4 34.7L19.8 33.6L23.3 32.1L26.7 30.7L30.1 30.3L33.4 30.2L38.0 30.7L42.5 31.0L44.8 31.1L48.2 31.8L47.4 31.4L47.6 30.6L47.8 29.8L48.0 28.6L48.2 27.9L48.5 27.3L48.8 26.8L49.1 26.3L49.4 26.0L49.8 25.8L49.8 25.4L49.8 25.0L50.0 24.9L49.9 24.8L49.9 24.7L49.9 24.7z' },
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
    // Banking, from beneath: the outline of its Shape, so as measured.
    picture: { box: '0 -2 100 92', tip: 'rotate(26 50 46)', path: 'M50.0 24.7L50.1 24.7L50.0 24.7L50.1 24.8L50.0 24.9L50.2 25.0L50.2 25.3L50.2 25.7L50.6 25.9L50.9 26.2L51.2 26.8L51.5 27.3L51.8 27.9L52.0 28.5L52.2 29.7L52.4 30.6L52.6 31.3L51.8 31.8L55.2 31.0L57.5 31.0L62.0 30.6L66.6 30.1L70.0 30.2L73.3 30.6L76.7 32.0L80.2 33.5L83.6 34.6L87.2 35.9L91.2 37.2L87.5 36.0L95.8 38.6L97.3 39.1L95.8 39.7L87.5 38.2L87.5 38.0L96.4 40.0L98.0 40.8L96.4 41.2L87.5 40.2L87.5 39.9L95.1 41.6L96.5 42.6L95.0 43.0L87.5 42.2L87.5 41.9L93.7 42.8L95.1 43.8L93.5 44.2L87.5 44.4L87.5 43.8L91.7 43.9L93.1 44.9L91.6 45.4L87.5 46.3L91.2 44.9L89.3 45.7L85.9 46.4L83.2 46.8L77.9 46.9L74.6 47.1L71.2 47.5L67.8 47.8L64.3 48.3L61.0 48.9L58.1 48.9L55.2 48.9L51.8 48.8L53.7 54.6L56.6 65.6L56.6 65.6L55.6 67.0L54.5 67.8L53.4 68.0L52.3 68.5L51.1 68.5L50.0 68.8L48.9 68.5L47.7 68.5L46.6 68.0L45.5 67.8L44.4 67.0L43.4 65.6L43.4 65.6L46.3 54.6L48.2 48.8L44.8 48.9L41.9 48.9L39.0 48.9L35.7 48.3L32.2 47.8L28.8 47.5L25.4 47.1L22.1 46.9L16.8 46.8L14.1 46.4L10.7 45.7L8.8 44.9L12.5 46.3L8.4 45.4L6.9 44.9L8.3 43.9L12.5 43.8L12.5 44.4L6.5 44.2L4.9 43.8L6.3 42.8L12.5 41.9L12.5 42.2L5.0 43.0L3.5 42.6L4.9 41.6L12.5 39.9L12.5 40.2L3.6 41.2L2.0 40.8L3.6 40.0L12.5 38.0L12.5 38.2L4.2 39.7L2.7 39.1L4.2 38.6L12.5 36.0L8.8 37.2L12.8 35.9L16.4 34.6L19.8 33.5L23.3 32.0L26.7 30.6L30.0 30.2L33.4 30.1L38.0 30.6L42.5 31.0L44.8 31.0L48.2 31.8L47.4 31.3L47.6 30.6L47.8 29.7L48.0 28.5L48.2 27.9L48.5 27.3L48.8 26.8L49.1 26.2L49.4 25.9L49.8 25.7L49.8 25.3L49.8 25.0L50.0 24.9L49.9 24.8L50.0 24.7L49.9 24.7z' },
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
    // Banking, from beneath: the outline of its Shape, so as measured.
    picture: { box: '0 -2 100 92', tip: 'rotate(26 50 46)', path: 'M50.0 24.7L50.1 24.7L50.0 24.7L50.1 24.8L50.0 24.9L50.2 25.0L50.2 25.3L50.2 25.8L50.6 25.9L50.8 26.2L51.1 26.7L51.5 27.2L51.7 27.8L51.9 28.4L52.1 29.6L52.3 30.4L52.5 31.1L51.8 31.7L55.2 31.0L57.5 30.9L62.0 30.6L66.6 30.0L70.0 30.1L73.4 30.6L76.8 32.0L80.3 33.4L83.7 34.6L87.3 35.8L91.3 37.2L87.6 36.0L95.9 38.5L97.4 39.0L95.9 39.7L87.6 38.1L87.6 37.7L96.4 39.8L98.0 40.7L96.4 41.0L87.6 40.0L87.6 39.6L94.9 41.3L96.4 42.3L94.8 42.7L87.6 41.9L87.6 41.4L93.3 42.4L94.8 43.4L93.2 43.8L87.6 43.9L87.6 43.2L91.2 43.4L92.6 44.3L91.1 44.9L87.6 45.6L91.3 44.2L89.4 45.0L86.0 45.8L83.3 46.2L78.0 46.2L74.6 46.3L71.3 46.7L67.9 46.9L64.4 47.4L61.0 47.9L58.1 48.0L55.2 48.0L51.8 47.8L52.8 50.0L53.7 54.6L55.7 65.8L55.7 65.8L54.8 66.8L53.9 67.6L52.9 67.7L52.0 68.3L51.0 68.2L50.0 68.5L49.0 68.2L48.0 68.3L47.1 67.7L46.1 67.6L45.2 66.8L44.3 65.8L44.3 65.8L46.3 54.6L47.2 50.0L48.2 47.8L44.8 48.0L41.9 48.0L39.0 47.9L35.6 47.4L32.1 46.9L28.7 46.7L25.4 46.3L22.0 46.2L16.7 46.2L14.0 45.8L10.6 45.0L8.7 44.2L12.4 45.6L8.9 44.9L7.4 44.3L8.8 43.4L12.4 43.2L12.4 43.9L6.8 43.8L5.2 43.4L6.7 42.4L12.4 41.4L12.4 41.9L5.2 42.7L3.6 42.3L5.1 41.3L12.4 39.6L12.4 40.0L3.6 41.0L2.0 40.7L3.6 39.8L12.4 37.7L12.4 38.1L4.1 39.7L2.6 39.0L4.1 38.5L12.4 36.0L8.7 37.2L12.7 35.8L16.3 34.6L19.7 33.4L23.2 32.0L26.6 30.6L30.0 30.1L33.4 30.0L38.0 30.6L42.5 30.9L44.8 31.0L48.2 31.7L47.5 31.1L47.7 30.4L47.9 29.6L48.1 28.4L48.3 27.8L48.5 27.2L48.9 26.7L49.2 26.2L49.4 25.9L49.8 25.8L49.8 25.3L49.8 25.0L50.0 24.9L49.9 24.8L50.0 24.7L49.9 24.7z' },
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
