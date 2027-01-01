// The sound: recordings of the birds the Kind menu names, and under them
// soft gusts of wind made up from noise as it plays. The recordings (see
// public/sounds and the About box for whose they are) are each trimmed, levelled
// to about -40 dB and looped; the pigeons' is a take-off, played now and then.
//
// It follows Hearing (see flock.ts and listen.wgsl): the birds are louder and
// clearer the more of the flock is near, and lean to its side; the wind blows
// while the flock flies. Both die down when it is paused. When the flock takes
// fright, the hawk cries (a recording of a red-tailed hawk, one of its cries
// at random); the other birds of prey have calls of their own, but for four
// that borrow another's (see CRIES). Wings, calls and a hawk made from noise were tried and set
// aside: they crackled or sounded like a gale. An early version is in the git
// history (644cdd4).

import type { Hearing } from './flock';
import type { RaptorId } from './raptors';

// The two volumes are settings, 0 to 100 (see setVolumes); at 100 they are
// these gains.
const BIRDS_FULL = 0.6;
const WIND_FULL = 0.08;
// The wind's gusts, tuned by ear.
const GUST_EVERY = 3; // seconds between gusts, on average
const GUST_LENGTH = 10; // seconds a gust lasts, about
const WIND_CALM = 0.12; // the air between gusts, as a share of a gust
const WIND_TONE = 350; // Hz, the wind's low-pass at rest
// The rain: a recording of rain on a porch that builds from medium to heavy
// (see the About box), two steady stretches of it trimmed, levelled (-38 and
// -35 LUFS, the birds' loops about -35) and looped. RAIN_MIX is how loud each
// plays at a given rain (SkyColours.rain: Rain is 0.7, a storm 1), weaker rain
// between none and the first a share of it; RAIN_FULL is the whole at the
// wind's volume setting's full. (Rain made up from noise, tried first,
// crackled like hail; a light rain and rain on a terrace, layered over it,
// added little, the terrace's drips a crackle.)
const RAIN_LAYERS = ['rain-medium', 'rain-heavy'];
const RAIN_MIX: [number, number[]][] = [
  [0.7, [1, 0]], // steady rain
  [1, [0, 1]], // a downpour
];
const RAIN_FULL = 0.5;
// A dive's rush of air, over the wind: a hiss, brighter the faster it goes.
const RUSH_FULL = 6; // its gain at full speed: about three times as loud as the strongest gust, so a dive roars over the wind
const RUSH_TONE = [500, 2600]; // Hz, its band at rest and at full speed
// Climbing on rising air (Falcon 3D): soft swishes of wind, one after another,
// louder, brighter and closer together the faster it climbs.
const SWISH_GAIN = [2.2, 5]; // climbing slowly, and at its fastest; as RUSH_FULL
const SWISH_EVERY = [1.15, 0.5]; // seconds from one to the next
const SWISH_TONE = [[380, 800], [700, 1900]]; // Hz, from and to which each sweeps up

const MASTER = 0.9;
const STORAGE_KEY = 'flocksim.sound';
const NEAR_REF = 250; // Hearing.near at which the flock is about two thirds of full

const LOOP_FADE = 2; // seconds a loop's end crossfades into its start
const SWITCH = 0.6; // seconds (time constant) one bird's sound fades into another's
const TAKE_OFF_GAIN = 1.5; // a take-off over the loops' level
const TAKE_OFF_FRIGHT = 0.25; // Hearing.alarm above which the flock takes fright

// The cries of the birds of prey: where each begins in its recording, in
// seconds, how much of it is played, and when in that it begins to fade. A
// hawk screams once; a goshawk chatters, so three of its calls are played in a
// row, from any of the first four; a falcon chatters faster and harsher, and six
// notes of it are played; a hobby's notes are clear and quick, and eight are
// played. The merlin, sparrowhawk, golden eagle and gyrfalcon have their calls
// cut out one by one, with silence between: a merlin's fast, shrill series, a
// sparrowhawk's chatter, one yelp of a golden eagle, three or four harsh notes
// of a gyrfalcon. One is played, at random, when the flock takes fright, at
// most every CRY_REST seconds.
interface Cries {
  recording: string;
  starts: number[];
  length: number;
  fade: number;
}
const HAWK_CRIES: Cries = {
  recording: 'hawk',
  starts: [0, 1.4, 2.75, 4.75, 6.15, 7.4, 8.8, 10.2, 11.6, 13.65, 15.15, 16.6, 18.05, 19.6, 21.15, 22.55],
  length: 0.9,
  fade: 0.675,
};
const GOSHAWK_CRIES: Cries = { recording: 'goshawk', starts: [0.28, 0.92, 1.45, 2.05], length: 1.75, fade: 1.6 };
const FALCON_CRIES: Cries = { recording: 'falcon', starts: [0.59, 0.84, 3.0, 3.23, 4.79], length: 1.56, fade: 1.52 };
const HOBBY_CRIES: Cries = { recording: 'hobby', starts: [0.82, 1.27, 1.75, 2.25, 2.72], length: 1.34, fade: 1.24 };
const MERLIN_CRIES: Cries = { recording: 'merlin', starts: [0.38, 1.9, 3.43], length: 1.25, fade: 1.2 };
const SPARROWHAWK_CRIES: Cries = { recording: 'sparrowhawk', starts: [0.38, 2.23, 4.09], length: 1.5, fade: 1.45 };
const EAGLE_CRIES: Cries = { recording: 'eagle', starts: [0.38, 1.56, 2.73, 3.79], length: 0.82, fade: 0.78 };
const BALD_CRIES: Cries = HAWK_CRIES; // TODO: its own recording; the one tried was faint and hissed
const SEA_EAGLE_CRIES: Cries = HAWK_CRIES; // TODO: its own recording
const GYRFALCON_CRIES: Cries = { recording: 'gyrfalcon', starts: [0.38, 2.1, 3.88, 5.84], length: 1.59, fade: 1.54 };
const SAKER_CRIES: Cries = GYRFALCON_CRIES; // TODO: its own recording
const LANNER_CRIES: Cries = GYRFALCON_CRIES; // TODO: its own recording
const OSPREY_CRIES: Cries = HAWK_CRIES; // TODO: its own recording
const HARRIER_CRIES: Cries = HAWK_CRIES; // TODO: its own recording
const CRIES: Record<RaptorId, Cries> = { hawk: HAWK_CRIES, falcon: FALCON_CRIES, goshawk: GOSHAWK_CRIES, hobby: HOBBY_CRIES, merlin: MERLIN_CRIES, sparrowhawk: SPARROWHAWK_CRIES, eagle: EAGLE_CRIES, seaeagle: SEA_EAGLE_CRIES, bald: BALD_CRIES, gyrfalcon: GYRFALCON_CRIES, saker: SAKER_CRIES, lanner: LANNER_CRIES, osprey: OSPREY_CRIES, harrier: HARRIER_CRIES };
const CRY_PEAK = 0.12; // each cry is levelled to this peak
const CRY_REST = 5;
// The player's own cry at a catch (Falcon 3D) is this much louder, to be heard
// over the rush of the dive.
const CATCH_CRY = 5;

// What plays for each bird of the Kind menu (by its name there): a loop, or
// a take-off. Any other colour has the starlings.
const BIRDS: Record<string, { loop?: string; takeOff?: string }> = {
  Coot: {}, // silent: no recording of it
  Eider: {},
  'Young coot': {},
  Starling: { loop: 'starling' },
  Rook: { loop: 'rook' },
  Jackdaw: { loop: 'jackdaw' },
  Sparrow: { loop: 'sparrow' },
  Swift: { loop: 'swift' },
  'White-throated swift': { loop: 'swift' }, // (the common swift's calls: none of its own yet)
  Gull: { loop: 'gull' },
  Pigeon: { takeOff: 'pigeon' },
  Woodpigeon: { takeOff: 'pigeon' },
};
const DEFAULT_BIRD = 'Starling';

export class FlockSound {
  private ctx: AudioContext | null = null;
  private nodes: ReturnType<typeof buildGraph> | null = null;
  private wanted = false;
  private startedAt = -Infinity; // when the first click or key started sound left on
  private nextGust = 0; // audio time of the next gust
  private blowing = false; // whether the air between gusts is up
  private bird = DEFAULT_BIRD;
  private voice: { source: AudioBufferSourceNode; gain: GainNode } | null = null; // the bird's loop
  private takeOff: AudioBuffer | null = null; // the bird's take-off, if it has one
  private nextTakeOff = 0; // audio time of the next take-off, unless the flock takes fright first
  private lastTakeOff = -Infinity;
  private frightened = false;
  private lastCry = -Infinity;
  // Whether the hawk keeps quiet as the flock takes fright: in Falcon 3D it
  // hunts by stealth, and cries only once it has caught a bird.
  stealthy = false;
  // Whose cry it is: the player's bird in Falcon 3D, or a hawk.
  private raptor: RaptorId = 'hawk';
  private noise: AudioBuffer | null = null; // for wingbeats
  private nextSwish = 0; // audio time of the next swish of a climb; 0 when not climbing
  private swishSide = 1;
  private birdVolume = 0; // gains, from the volume settings
  private windVolume = 0;
  private weather = 0;
  private raining = 0;
  private rainLayers: GainNode[] | null = null; // loaded the first time it rains
  private readonly recordings = new Map<string, Promise<AudioBuffer | null>>();

  constructor() {
    try {
      this.wanted = localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      // Blocked storage: sound starts off.
    }
    // Browsers let sound start only from a click or a key; if it was left on,
    // it starts with the first one.
    if (this.wanted) {
      const start = () => {
        if (this.wanted) {
          this.start();
          this.startedAt = performance.now();
        }
        removeEventListener('pointerdown', start, true);
        removeEventListener('keydown', start, true);
      };
      addEventListener('pointerdown', start, true);
      addEventListener('keydown', start, true);
    }
    // Nothing plays from a hidden page, as nothing is drawn there.
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else if (this.wanted) void this.ctx.resume();
    });
  }

  // The bird whose sound plays, by its name in the Kind menu.
  setBird(name: string | undefined): void {
    const bird = name && name in BIRDS ? name : DEFAULT_BIRD;
    if (bird === this.bird) return;
    this.bird = bird;
    if (this.ctx) void this.playBird();
  }

  // The volume settings, 0 to 100 each.
  // How windy the sky is, 0 calm to 1 a gale (SkyColours.wind): the windier,
  // the more the air moves between gusts, and the stronger and more often they
  // come; and how hard it rains, 0 dry to 1 a downpour (SkyColours.rain).
  setWeather(wind: number, rain = 0): void {
    this.weather = Math.min(Math.max(wind, 0), 1);
    this.raining = Math.min(Math.max(rain, 0), 1);
  }

  setVolumes(birds: number, wind: number): void {
    this.birdVolume = BIRDS_FULL * Math.max(0, birds) / 100;
    this.windVolume = WIND_FULL * Math.max(0, wind) / 100;
    if (this.ctx && this.nodes) {
      this.nodes.windVolume.gain.setTargetAtTime(this.windVolume, this.ctx.currentTime, 0.1);
      this.nodes.rainVolume.gain.setTargetAtTime(this.windVolume / WIND_FULL, this.ctx.currentTime, 0.1);
    }
  }

  get on(): boolean {
    return this.wanted;
  }

  // Whether it is heard: on, and let play by the browser, which holds sound
  // back until the page's first click or key press.
  get playing(): boolean {
    return this.wanted && this.ctx?.state === 'running';
  }

  // Whether the click or key being handled just now is the one that started
  // sound left on, so a press of the speaker or M then leaves it on.
  get justStarted(): boolean {
    return performance.now() - this.startedAt < 600;
  }

  // Called when `playing` may have changed.
  onPlaying: (() => void) | null = null;

  // Call from a click or a key press, so the browser lets it play.
  setOn(on: boolean): void {
    this.wanted = on;
    this.onPlaying?.();
    try {
      localStorage.setItem(STORAGE_KEY, on ? '1' : '0');
    } catch {
      // The setting still holds for this visit.
    }
    if (on) this.start();
    else if (this.ctx && this.nodes) {
      this.nodes.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
      const ctx = this.ctx;
      setTimeout(() => {
        if (!this.wanted) void ctx.suspend();
      }, 400);
    }
  }

  private start(): void {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.ctx.addEventListener('statechange', () => this.onPlaying?.());
      this.nodes = buildGraph(this.ctx);
      this.nodes.windVolume.gain.value = this.windVolume;
      this.nodes.rainVolume.gain.value = this.windVolume / WIND_FULL;
      void this.playBird();
      void this.recording(CRIES[this.raptor].recording, false);
      void this.recording('splash', false); // ready before the first plunge
    }
    void this.ctx.resume();
    this.nodes!.master.gain.setTargetAtTime(MASTER, this.ctx.currentTime, 0.3);
  }

  // How hard the air rushes past (Falcon 3D's dive), 0 to about 1.3.
  rush(amount: number): void {
    if (!this.ctx || !this.nodes || this.ctx.state !== 'running') return;
    const a = Math.max(0, amount);
    if (a === 0 && this.nodes.rush.gain.value < 1e-4) return;
    const t = this.ctx.currentTime;
    this.nodes.rush.gain.setTargetAtTime(RUSH_FULL * a ** 1.5, t, 0.12);
    this.nodes.rushTone.frequency.setTargetAtTime(RUSH_TONE[0] + (RUSH_TONE[1] - RUSH_TONE[0]) * Math.min(a, 1.3), t, 0.12);
  }

  // The plunge: into the water or out of it, `hard` 0 to 1. A recording, the
  // smaller splash coming out played a little quicker, so higher.
  splash(hard: number): void {
    if (!this.ctx || !this.nodes || !this.wanted || this.ctx.state !== 'running') return;
    void this.recording('splash', false).then((buffer) => {
      if (!buffer) return;
      const ctx = this.ctx!;
      const source = new AudioBufferSourceNode(ctx, { buffer, playbackRate: 1.3 - 0.3 * hard });
      // (As loud as the wind setting, as the air is.)
      const gain = new GainNode(ctx, { gain: hard * (this.windVolume / WIND_FULL) });
      source.connect(gain).connect(this.nodes!.master);
      source.start();
    });
  }

  // A heavy wingbeat, lifting off with a fish.
  flap(): void {
    this.burst(0.45, 'lowpass', 420, 160, 0.06, 0.22);
  }

  // Noise swelling over `rise` seconds and dying by `lasts`, its corner gliding.
  private burst(level: number, type: BiquadFilterType, from: number, to: number, rise: number, lasts: number): void {
    if (!this.ctx || !this.nodes || !this.wanted || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    this.noise ??= pinkNoise(ctx, 2);
    const source = new AudioBufferSourceNode(ctx, { buffer: this.noise });
    const tone = new BiquadFilterNode(ctx, { type, frequency: from, Q: 0.6 });
    tone.frequency.exponentialRampToValueAtTime(to, t + lasts);
    const gain = new GainNode(ctx, { gain: 0 });
    // (As loud as the wind setting, and the air itself.)
    gain.gain.linearRampToValueAtTime(2.5 * level * (this.windVolume / WIND_FULL), t + rise);
    gain.gain.setTargetAtTime(0, t + rise, (lasts - rise) / 3);
    source.connect(tone).connect(gain).connect(this.nodes.master);
    source.start(t, Math.random(), lasts + 0.1);
  }

  // How fast it climbs on rising air (Falcon 3D), 0 (not at all) to 1.
  climb(amount: number): void {
    if (!this.ctx || !this.nodes || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const { swish, swishTone, swishPan } = this.nodes;
    const a = Math.min(Math.max(amount, 0), 1);
    if (a <= 0) {
      // The last one is let go, and the next climb begins with one at once.
      if (this.nextSwish > 0) {
        swish.gain.cancelScheduledValues(t);
        swish.gain.setTargetAtTime(0, t, 0.15);
      }
      this.nextSwish = 0;
      return;
    }
    if (t < this.nextSwish) return;
    const between = (pair: number[]) => pair[0] + (pair[1] - pair[0]) * a;
    const every = between(SWISH_EVERY) * (0.92 + 0.16 * Math.random());
    const rise = 0.4 * every;
    swish.gain.cancelScheduledValues(t);
    swish.gain.setTargetAtTime(between(SWISH_GAIN), t, rise / 2);
    swish.gain.setTargetAtTime(0.12 * between(SWISH_GAIN), t + rise, every * 0.2);
    swishTone.frequency.cancelScheduledValues(t);
    swishTone.frequency.setTargetAtTime(between(SWISH_TONE.map((s) => s[1])), t, rise / 1.5);
    swishTone.frequency.setTargetAtTime(between(SWISH_TONE.map((s) => s[0])), t + rise, every * 0.25);
    this.swishSide = -this.swishSide; // from one wing to the other
    swishPan.pan.setTargetAtTime(0.35 * this.swishSide, t, rise);
    this.nextSwish = t + every;
  }

  // The flock stopped (paused): the wind dies down.
  quiet(): void {
    if (!this.ctx || !this.nodes) return;
    const t = this.ctx.currentTime;
    this.nodes.wind.gain.cancelScheduledValues(t);
    this.nodes.wind.gain.setTargetAtTime(0, t, 0.8);
    this.nodes.birds.gain.setTargetAtTime(0, t, 0.8);
    this.nodes.rain.gain.setTargetAtTime(0, t, 0.8);
    this.blowing = false;
  }

  hear(h: Hearing): void {
    if (!this.ctx || !this.nodes || !this.wanted || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const n = this.nodes;

    // The birds: a far flock a quiet, dull murmur, a near one louder and clearer.
    const level = 1 - Math.exp(-h.near / NEAR_REF);
    n.birds.gain.setTargetAtTime(this.birdVolume * (0.25 + 0.75 * level), t, 0.5);
    n.birdTone.frequency.setTargetAtTime(1500 + 14000 * level * level, t, 0.5);
    n.birdPan.pan.setTargetAtTime(h.pan * 0.6, t, 0.5);
    this.takeOffs(h, t);
    n.rain.gain.setTargetAtTime(RAIN_FULL, t, 1);
    if (this.raining > 0 && !this.rainLayers) this.rainLayers = this.loadRain();
    if (this.rainLayers) {
      const mix = rainMix(this.raining);
      this.rainLayers.forEach((layer, i) => layer.gain.setTargetAtTime(mix[i], t, 1));
    }
    // Between gusts, the air barely moves.
    if (!this.blowing) {
      this.blowing = true;
      n.wind.gain.cancelScheduledValues(t);
      n.wind.gain.setTargetAtTime(WIND_CALM * (1 + 3 * this.weather), t, 1.5);
      if (this.nextGust < t) this.nextGust = t + 2 + Math.random() * GUST_EVERY;
    }
    if (t < this.nextGust) return;

    // A gust: it rises over a second or so, holds a moment, then falls away
    // more slowly; stronger gusts are brighter, and each leans to one side.
    const strength = (0.4 + 0.6 * Math.random()) * (1 + 1.2 * this.weather);
    const rise = GUST_LENGTH * (0.25 + 0.2 * Math.random());
    const hold = GUST_LENGTH * 0.15 * Math.random();
    const fall = GUST_LENGTH * (0.4 + 0.3 * Math.random());
    const calm = WIND_CALM * (1 + 3 * this.weather);
    const peak = Math.max(calm, strength);
    const ramps: [AudioParam, number, number][] = [
      [n.wind.gain, calm, peak],
      [n.tone.frequency, WIND_TONE, WIND_TONE * (1.6 + 1.4 * strength)],
    ];
    for (const [param, from, to] of ramps) {
      param.cancelScheduledValues(t);
      param.setTargetAtTime(to, t, rise / 3);
      param.setTargetAtTime(from, t + rise + hold, fall / 3);
    }
    n.pan.pan.setTargetAtTime((Math.random() - 0.5) * 0.8, t, rise / 2);
    // The next comes once this one has passed, at random: on average about
    // GUST_EVERY seconds later.
    this.nextGust = t + rise + hold + fall + GUST_EVERY * (1 - 0.7 * this.weather) * (0.3 - 0.7 * Math.log(1 - Math.random()));
  }

  // A bird that takes off does so when the flock takes fright, and otherwise
  // now and then, every 20 to 60 seconds.
  private takeOffs(h: Hearing, t: number): void {
    const fright = h.alarm > TAKE_OFF_FRIGHT;
    const startle = fright && !this.frightened;
    this.frightened = fright;
    if (startle && !this.stealthy) void this.cry(h.pan, false);
    if (!this.takeOff || !this.nodes) return;
    if (this.nextTakeOff === 0) this.nextTakeOff = t + 10 + 20 * Math.random();
    if (!(startle || t > this.nextTakeOff) || t < this.lastTakeOff + 4) return;
    this.lastTakeOff = t;
    this.nextTakeOff = t + 20 + 40 * Math.random();
    const source = new AudioBufferSourceNode(this.ctx!, { buffer: this.takeOff });
    source.connect(new GainNode(this.ctx!, { gain: TAKE_OFF_GAIN })).connect(this.nodes.birds);
    source.start(t);
  }

  // Sets whose cry it is, and has it loaded by the time it is wanted.
  setRaptor(id: RaptorId): void {
    this.raptor = id;
    if (this.ctx) void this.recording(CRIES[id].recording, false);
  }

  // One of the bird of prey's cries: from the flock's side (pan, -1 to 1) when
  // it takes fright, or (Falcon 3D) the player's own as it has caught a bird.
  async cry(pan: number, caught: boolean): Promise<void> {
    if (!this.ctx || !this.nodes || !this.wanted || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    if (!caught && t < this.lastCry + CRY_REST) return;
    this.lastCry = t;
    const ctx = this.ctx!;
    const { recording, starts, length, fade } = CRIES[this.raptor];
    const buffer = await this.recording(recording, false);
    const now = ctx.currentTime;
    if (!buffer || now > t + 0.5) return; // it came too late to be for this
    const from = starts[Math.floor(Math.random() * starts.length)];
    const level = CRY_PEAK / Math.max(0.01, peak(buffer, from, length));
    const source = new AudioBufferSourceNode(ctx, { buffer, playbackRate: 0.95 + 0.1 * Math.random() });
    const gain = new GainNode(ctx, { gain: level * this.birdVolume * (caught ? CATCH_CRY : 1) });
    gain.gain.setTargetAtTime(0, now + fade, 0.07);
    source.connect(gain).connect(new StereoPannerNode(ctx, { pan: pan * 0.6 })).connect(this.nodes.master);
    source.start(now, from, length);
  }

  // Fade out the last bird's loop, and in this one's once it has loaded.
  private async playBird(): Promise<void> {
    const ctx = this.ctx!;
    const n = this.nodes!;
    const bird = this.bird;
    if (this.voice) {
      const { source, gain } = this.voice;
      gain.gain.setTargetAtTime(0, ctx.currentTime, SWITCH);
      source.stop(ctx.currentTime + SWITCH * 6);
      this.voice = null;
    }
    const { loop, takeOff } = BIRDS[bird];
    this.takeOff = null;
    this.nextTakeOff = 0;
    const [buffer, takeOffBuffer] = await Promise.all([loop && this.recording(loop, true), takeOff && this.recording(takeOff, false)]);
    if (this.bird !== bird) return; // another bird was chosen meanwhile
    this.takeOff = takeOffBuffer || null;
    if (!buffer || this.voice) return;
    const source = new AudioBufferSourceNode(ctx, { buffer, loop: true });
    const gain = new GainNode(ctx, { gain: 0 });
    source.connect(gain).connect(n.birds);
    gain.gain.setTargetAtTime(1, ctx.currentTime, SWITCH);
    source.start(0, Math.random() * buffer.duration);
    this.voice = { source, gain };
  }

  // The rain's layers, each silent until heard, looping from a random point
  // once its recording is in.
  private loadRain(): GainNode[] {
    const ctx = this.ctx!;
    return RAIN_LAYERS.map((name) => {
      const gain = new GainNode(ctx, { gain: 0 });
      gain.connect(this.nodes!.rain);
      void this.recording(name, true).then((buffer) => {
        if (!buffer) return;
        const source = new AudioBufferSourceNode(ctx, { buffer, loop: true });
        source.connect(gain);
        source.start(0, Math.random() * buffer.duration);
      });
      return gain;
    });
  }

  // A recording, fetched and decoded once; made seamless if it is to loop.
  // Without it (offline, an old browser) that bird is silent.
  private recording(name: string, loop: boolean): Promise<AudioBuffer | null> {
    let recording = this.recordings.get(name);
    if (!recording) {
      const ctx = this.ctx!;
      recording = fetch(`${import.meta.env.BASE_URL}sounds/${name}.mp3`)
        .then((response) => response.arrayBuffer())
        .then((data) => ctx.decodeAudioData(data))
        .then((buffer) => (loop ? seamless(ctx, buffer, LOOP_FADE) : buffer))
        .catch((e: unknown) => {
          console.warn(`No ${name} sound:`, e);
          return null;
        });
      this.recordings.set(name, recording);
    }
    return recording;
  }
}

function buildGraph(ctx: AudioContext) {
  const noise = pinkNoise(ctx, 6);
  const master = new GainNode(ctx, { gain: 0 });
  const limiter = new DynamicsCompressorNode(ctx, { threshold: -12, knee: 12, ratio: 6, attack: 0.01, release: 0.25 });
  master.connect(limiter).connect(ctx.destination);

  // Pink noise through a softly resonant low-pass whose corner rises with each
  // gust: the low hush of moving air, a little brighter as it blows harder.
  const source = new AudioBufferSourceNode(ctx, { buffer: noise, loop: true });
  const rumbleCut = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 60, Q: 0.7 });
  const tone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: WIND_TONE, Q: 1.5 });
  const wind = new GainNode(ctx, { gain: 0 }); // the gusts
  const windVolume = new GainNode(ctx, { gain: 0 }); // the setting
  const pan = new StereoPannerNode(ctx);
  source.connect(rumbleCut).connect(tone).connect(wind).connect(windVolume).connect(pan).connect(master);
  source.start(0, Math.random() * noise.duration);
  // The rush of a dive: the same air through a band that brightens with speed.
  const rushTone = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: RUSH_TONE[0], Q: 0.8 });
  const rush = new GainNode(ctx, { gain: 0 });
  rumbleCut.connect(rushTone).connect(rush).connect(windVolume);

  // The swishes of a climb (see climb): the same air through a narrower band.
  const swishTone = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: SWISH_TONE[0][0], Q: 1.1 });
  const swish = new GainNode(ctx, { gain: 0 });
  const swishPan = new StereoPannerNode(ctx);
  rumbleCut.connect(swishTone).connect(swish).connect(swishPan).connect(windVolume);

  // The rain: its layers (see loadRain), panned not at all.
  const rain = new GainNode(ctx, { gain: 0 });
  const rainVolume = new GainNode(ctx, { gain: 1 });
  rain.connect(rainVolume).connect(master);

  // The birds, through a low-pass that dulls them when the flock is far.
  const birds = new GainNode(ctx, { gain: 0 });
  const birdTone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 4000, Q: 0.5 });
  const birdPan = new StereoPannerNode(ctx);
  birds.connect(birdTone).connect(birdPan).connect(master);

  return { master, tone, wind, windVolume, pan, rush, rushTone, swish, swishTone, swishPan, rain, rainVolume, birds, birdTone, birdPan };
}

// The recording with its last `fade` seconds crossfaded (at equal power) into
// its first, so it loops with no seam.
function seamless(ctx: AudioContext, recording: AudioBuffer, fade: number): AudioBuffer {
  const rate = recording.sampleRate;
  const overlap = Math.round(fade * rate);
  const length = recording.length - overlap;
  const out = ctx.createBuffer(recording.numberOfChannels, length, rate);
  for (let c = 0; c < recording.numberOfChannels; c++) {
    const data = recording.getChannelData(c);
    const loop = new Float32Array(length);
    loop.set(data.subarray(0, length));
    for (let i = 0; i < overlap; i++) {
      const k = i / overlap;
      loop[i] = data[i] * Math.sin(k * Math.PI / 2) + data[length + i] * Math.cos(k * Math.PI / 2);
    }
    out.copyToChannel(loop, c);
  }
  return out;
}

// The loudest sample of a recording from `from` for `seconds`.
function peak(recording: AudioBuffer, from: number, seconds: number): number {
  const data = recording.getChannelData(0);
  const end = Math.min(data.length, Math.round((from + seconds) * recording.sampleRate));
  let most = 0;
  for (let i = Math.round(from * recording.sampleRate); i < end; i++) most = Math.max(most, Math.abs(data[i]));
  return most;
}

// How loud each of RAIN_LAYERS plays when it rains this hard: between two of
// RAIN_MIX's rains, a blend; under the first, a share of it.
function rainMix(rain: number): number[] {
  const [first, firstMix] = RAIN_MIX[0];
  if (rain <= first) return firstMix.map((w) => (w * rain) / first);
  for (let k = 1; k < RAIN_MIX.length; k++) {
    const [from, a] = RAIN_MIX[k - 1];
    const [to, b] = RAIN_MIX[k];
    if (rain <= to) {
      const f = (rain - from) / (to - from);
      return a.map((w, i) => w + (b[i] - w) * f);
    }
  }
  return RAIN_MIX[RAIN_MIX.length - 1][1];
}

// Pink noise (Paul Kellet's filter).
function pinkNoise(ctx: AudioContext, seconds: number): AudioBuffer {
  const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < data.length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
  }
  // Fade the ends into each other so the loop has no click...
  const fade = Math.round(ctx.sampleRate * 0.05);
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    const end = data.length - fade + i;
    data[i] = data[i] * k + data[end] * (1 - k);
  }
  // ...and drop the tail, which now begins the loop again.
  const out = ctx.createBuffer(1, data.length - fade, ctx.sampleRate);
  out.copyToChannel(data.subarray(0, out.length), 0);
  return out;
}
