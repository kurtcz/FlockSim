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

import { FALCON, GOSHAWK, HAWK, HOBBY, type Shape } from './raptor-mesh';

export type RaptorId = 'hawk' | 'falcon' | 'goshawk' | 'hobby';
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
// A goshawk's short wings and long tail turn it tightest of all, and it goes
// straight at its prey in a short burst, seldom stooping; but it soon tires,
// and its dive is the weakest. A hobby, a small light falcon, is nearly as fast
// as the falcon on the level and turns nearly as tightly as the hawk, and it can
// keep climbing longest; its dive is between theirs. (Neither its speed nor its
// turns were found measured: these figures are judged from what is written of it.)
// The falcon, the goshawk and the hobby also chase birds on the level, the
// goshawk in the shortest burst, the hobby the longest. The hawk, a buzzard in
// effect, only drops on birds below it, by itself too (stoopChance 1).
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
    way: 'Turns the tightest, but tires soon and dives the slowest. Its burst after a bird level with it is quick and short.',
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
