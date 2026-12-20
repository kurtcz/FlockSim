// The sound of the flock, made up as it plays from what the GPU hears (see
// Hearing in flock.ts and listen.wgsl): no recordings, only noise and a few
// oscillators through Web Audio.
//
//  - rush:    the wings of the whole flock, an airy hiss high up (a steady
//             mid-range hiss sounds like running water), louder the more birds
//             are near, and swelling as the flock turns and in slow gusts
//  - swell:   a low roar as the flock turns sharply or a wave of panic runs
//             through it, the sound people go to hear murmurations for
//  - flutter: the wingbeats of the nearest birds, when one comes close
//  - hawk:    the air through a hawk's wings as it attacks near you
//  - chatter: starlings' clicks and whistles while the flock is calm
// The flock's sound sits where the flock is, left to right across the screen.

import type { Hearing } from './flock';

const NEAR_REF = 250; // Hearing.near at which the flock is about two thirds of full
const SMOOTH = 0.12; // seconds: how quickly the sound follows the flock
const MASTER = 0.9;
const STORAGE_KEY = 'flocksim.sound';

export class FlockSound {
  private ctx: AudioContext | null = null;
  private nodes: ReturnType<typeof buildGraph> | null = null;
  private wanted = false;
  private chatterDue = 0;
  private level = 0;
  private calm = 0;
  private pan = 0;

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
        if (this.wanted) this.start();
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

  get on(): boolean {
    return this.wanted;
  }

  // Call from a click or a key press, so the browser lets it play.
  setOn(on: boolean): void {
    this.wanted = on;
    try {
      localStorage.setItem(STORAGE_KEY, on ? '1' : '0');
    } catch {
      // The setting still holds for this visit.
    }
    if (on) this.start();
    else if (this.ctx && this.nodes) {
      const t = this.ctx.currentTime;
      this.nodes.master.gain.setTargetAtTime(0, t, 0.08);
      const ctx = this.ctx;
      setTimeout(() => {
        if (!this.wanted) void ctx.suspend();
      }, 400);
    }
  }

  private start(): void {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.nodes = buildGraph(this.ctx);
    }
    void this.ctx.resume();
    this.nodes!.master.gain.setTargetAtTime(MASTER, this.ctx.currentTime, 0.3);
  }

  // The flock stopped (paused): only the air is left.
  quiet(): void {
    if (!this.ctx || !this.nodes) return;
    const t = this.ctx.currentTime;
    const n = this.nodes;
    for (const g of [n.rush.gain, n.swell.gain, n.flutter.gain, n.hawk.gain]) g.setTargetAtTime(0, t, 0.25);
    this.level = 0;
  }

  hear(h: Hearing): void {
    if (!this.ctx || !this.nodes || !this.wanted || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const n = this.nodes;
    const set = (param: AudioParam, value: number, smooth = SMOOTH) => param.setTargetAtTime(value, t, smooth);

    const level = 1 - Math.exp(-h.near / NEAR_REF);
    const excited = Math.min(1, h.turn * 1.6 + h.alarm * 0.9);
    this.level = level;
    this.calm = 1 - Math.min(1, h.alarm * 2 + h.turn);
    this.pan = h.pan;

    // Rush: all the wings at once. Quiet while the flock flies straight; it
    // comes as the birds turn together.
    const turning = Math.min(1, Math.max(0, (h.turn - 0.1) * 2.5));
    set(n.rush.gain, 0.55 * level * (0.2 + 0.8 * turning) * (0.6 + 0.4 * h.flapping) * (0.7 + 0.6 * h.speed), 0.25);
    set(n.rushFilter.frequency, 1800 + 2400 * h.speed + 1500 * excited, 0.25);
    set(n.rushPan.pan, h.pan * 0.7);

    // Swell: the roar of the flock turning or taking fright.
    set(n.swell.gain, 0.55 * level * excited * excited, 0.2);
    set(n.swellFilter.frequency, 160 + 700 * excited + 400 * h.speed, 0.2);
    set(n.swellPan.pan, h.pan * 0.5);

    // Flutter: a bird about as close as the ear distance or closer.
    const close = Math.min(1, Math.max(0, (h.nearest - 0.6) / 2.4));
    set(n.flutter.gain, 0.18 * close, 0.06);
    set(n.flutterRate.frequency, 11 + 5 * h.speed);

    // Hawk: a tearing rush as one goes by.
    const hawk = Math.min(1, h.hawk);
    set(n.hawk.gain, 0.5 * hawk * hawk, 0.08);
    set(n.hawkFilter.frequency, 400 + 2200 * hawk, 0.08);
    set(n.hawkPan.pan, h.hawkPan * 0.8, 0.08);

    this.chatter(t);
  }

  // Starling calls, now and then: more of them the more birds are near, none
  // while the flock is alarmed.
  private chatter(t: number): void {
    const ctx = this.ctx!;
    if (t < this.chatterDue) return;
    const rate = 5 * this.level * this.calm; // calls a second
    if (rate < 0.05) {
      this.chatterDue = t + 0.5;
      return;
    }
    this.chatterDue = t - Math.log(1 - Math.random()) / rate;
    if (this.chatterDue - t > 2) return;
    const at = this.chatterDue;
    const out = new StereoPannerNode(ctx, { pan: clamp(this.pan + (Math.random() - 0.5) * 0.8, -1, 1) });
    out.connect(this.nodes!.calls);
    const volume = 0.05 * (0.4 + 0.6 * this.level) * (0.4 + Math.random() * 0.6);
    const kind = Math.random();
    if (kind < 0.45) {
      // A whistle: a slide up or down.
      const f0 = 2200 + Math.random() * 3000;
      call(ctx, out, at, 0.08 + Math.random() * 0.14, f0, f0 * (0.6 + Math.random() * 0.9), volume);
    } else if (kind < 0.8) {
      // A run of clicks.
      const clicks = 2 + Math.floor(Math.random() * 5);
      const f = 3000 + Math.random() * 3000;
      for (let k = 0; k < clicks; k++) call(ctx, out, at + k * 0.035, 0.012, f, f * 0.8, volume * 1.3);
    } else {
      // A warble: notes hopping about.
      const notes = 3 + Math.floor(Math.random() * 4);
      let f = 2500 + Math.random() * 2500;
      for (let k = 0; k < notes; k++) {
        const g = f * (0.75 + Math.random() * 0.6);
        call(ctx, out, at + k * 0.06, 0.05, f, g, volume * 0.8);
        f = g;
      }
    }
    setTimeout(() => out.disconnect(), (at - t + 1) * 1000);
  }
}

// One short note, sliding from f0 to f1.
function call(ctx: AudioContext, out: AudioNode, at: number, length: number, f0: number, f1: number, volume: number): void {
  const osc = new OscillatorNode(ctx, { type: 'sine', frequency: f0 });
  osc.frequency.exponentialRampToValueAtTime(Math.max(f1, 50), at + length);
  const env = new GainNode(ctx, { gain: 0 });
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(volume, at + Math.min(0.01, length / 3));
  env.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(env).connect(out);
  osc.start(at);
  osc.stop(at + length + 0.02);
}

function buildGraph(ctx: AudioContext) {
  const noise = pinkNoise(ctx, 4);
  const master = new GainNode(ctx, { gain: 0 });
  const limiter = new DynamicsCompressorNode(ctx, { threshold: -12, knee: 12, ratio: 6, attack: 0.01, release: 0.25 });
  master.connect(limiter).connect(ctx.destination);

  // Each layer plays the noise from its own place, so they do not sound alike.
  const source = () => {
    const s = new AudioBufferSourceNode(ctx, { buffer: noise, loop: true });
    s.start(0, Math.random() * noise.duration);
    return s;
  };

  // Rush: noise above a few kHz, its top softened, breathing in slow gusts
  // (two slow waves that never quite repeat).
  const rush = new GainNode(ctx, { gain: 0 });
  const rushFilter = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 2500, Q: 0.5 });
  const rushTop = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 9000, Q: 0.5 });
  const gust = new GainNode(ctx, { gain: 0.6 });
  for (const [frequency, amount] of [[0.11, 0.25], [0.29, 0.15]]) {
    const wave = new OscillatorNode(ctx, { frequency });
    wave.connect(new GainNode(ctx, { gain: amount })).connect(gust.gain);
    wave.start();
  }
  const rushPan = new StereoPannerNode(ctx);
  source().connect(rushFilter).connect(rushTop).connect(gust).connect(rush).connect(rushPan).connect(master);

  const swell = new GainNode(ctx, { gain: 0 });
  const swellFilter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 300, Q: 0.7 });
  const swellPan = new StereoPannerNode(ctx);
  source().connect(swellFilter).connect(swell).connect(swellPan).connect(master);

  // Flutter: high noise beaten by a wingbeat-fast wobble.
  const flutter = new GainNode(ctx, { gain: 0 });
  const beat = new GainNode(ctx, { gain: 0.5 });
  const flutterRate = new OscillatorNode(ctx, { type: 'triangle', frequency: 12 });
  const depth = new GainNode(ctx, { gain: 0.5 });
  flutterRate.connect(depth).connect(beat.gain);
  flutterRate.start();
  const flutterFilter = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 2600, Q: 0.8 });
  source().connect(flutterFilter).connect(beat).connect(flutter).connect(master);

  const hawk = new GainNode(ctx, { gain: 0 });
  const hawkFilter = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 800, Q: 1.2 });
  const hawkPan = new StereoPannerNode(ctx);
  source().connect(hawkFilter).connect(hawk).connect(hawkPan).connect(master);

  const calls = new GainNode(ctx, { gain: 1 });
  calls.connect(master);

  return { master, rush, rushFilter, rushPan, swell, swellFilter, swellPan, flutter, flutterRate, hawk, hawkFilter, hawkPan, calls };
}

// Pink noise (Paul Kellet's filter), the hiss of wind and wings.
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
  // Fade the ends into each other so the loop has no click.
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

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}
