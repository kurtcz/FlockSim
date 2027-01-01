// The bar of a loading screen shown later than the page's own (see waiting.ts,
// and showWait in falcon3d.ts): it goes at an even pace for as long as the
// landscape chosen is expected to take.
import { LATE, SWEEP, kept } from './loader';
import { painted } from './painted';

const KEY = 'flocksim-wait-times';
const USUAL = 5; // seconds, of a landscape not in the table
const START = 0.03; // how far the bar is at first, 0 to 1
const READY = 0.94; // and when the land should be ready
const LAST = 0.98; // and at most before it is
const BRIEF = 0.6; // seconds: a wait expected to be shorter shows nothing at first, as it may be over before it is noticed
const PICTURE = 500; // ms its picture is waited for at most

export class WaitBar {
  private readonly been = new Set<string>(); // the landscapes shown since the page was opened
  private name = '';
  private takes = USUAL; // seconds expected
  private from = 0; // ms, as performance.now
  private seen = true; // the page has not been out of sight since
  private moving: Animation | undefined;

  // `usual`: seconds each landscape takes, by name, with ' first' after it for
  // the first time on this page, when shaders of its own may have to be compiled: until this browser has shown how long that
  // takes here, kept as `kind` has it.
  constructor(private readonly screen: HTMLElement, private readonly fill: HTMLElement, private readonly kind: string, private readonly usual: Record<string, number>) {
    document.addEventListener('visibilitychange', () => (this.seen = false));
  }

  // `land` is there without having been waited for here.
  shown(land: string): void {
    this.been.add(land);
  }

  // To be called as the screen is shown. Resolves once it has been drawn: only
  // then may the land be made and the sky compiled, for both hold up the page.
  // The bar, an animation the browser has by then, runs on meanwhile.
  start(land: string): Promise<void> {
    const first = !this.been.has(land);
    this.been.add(land);
    this.name = first ? `${land} first` : land;
    this.from = performance.now();
    this.seen = !document.hidden;
    const takes = this.takes = kept(KEY)[`${this.kind} ${this.name}`] ?? this.usual[this.name] ?? USUAL;
    this.screen.classList.toggle('brief', !first && takes < BRIEF);
    const far = (x: number) => `scaleX(${x.toFixed(4)})`;
    const lasts = LATE[LATE.length - 1];
    this.moving?.cancel();
    this.moving = this.fill.animate(
      [{ transform: far(START), offset: 0 }, ...LATE.map((late) => ({ transform: far(LAST - (LAST - READY) / late), offset: late / lasts }))],
      { duration: takes * lasts * 1000, fill: 'both' },
    );
    this.moving.startTime = this.from; // by the clock, however late the browser gets to it
    return this.backdrop().then(painted);
  }

  // Once the picture behind it, if any, has loaded, or is not worth waiting for longer.
  private async backdrop(): Promise<void> {
    const url = /url\("(.+?)"\)/.exec(getComputedStyle(this.screen).backgroundImage)?.[1];
    if (!url) return;
    const picture = new Image();
    picture.src = url;
    await Promise.race([picture.decode().catch(() => {}), new Promise((done) => window.setTimeout(done, PICTURE))]);
  }

  // How far the bar is after so many times as long as expected: by the clock, for
  // the page's style lags behind when it has been held up.
  private at(late: number): number {
    const stops = [[0, START], ...LATE.map((l) => [l, LAST - (LAST - READY) / l])];
    const k = stops.findIndex(([l]) => l > late);
    if (k < 0) return LAST;
    const [[a, from], [b, to]] = [stops[k - 1], stops[k]];
    return from + ((to - from) * (late - a)) / (b - a);
  }

  // The land is there, or else `gaveUp`: fills what is left of the bar. Returns
  // the ms that takes, for the screen to stay.
  finish(gaveUp: boolean): number {
    const took = (performance.now() - this.from) / 1000;
    if (this.seen && !gaveUp) {
      try {
        localStorage.setItem(KEY, JSON.stringify({ ...kept(KEY), [`${this.kind} ${this.name}`]: Number(Math.max(took, 0.1).toFixed(1)) }));
      } catch {
        // Storage blocked: the usual times, then.
      }
    }
    if (took < BRIEF) return 0;
    const at = this.at(took / this.takes);
    const ms = Math.min(Math.max(1 - at, 0.05) * SWEEP, took * 0.3) * 1000; // (a short wait is not made much longer by it)
    this.moving?.cancel();
    this.moving = this.fill.animate([{ transform: `scaleX(${at})` }, { transform: 'none' }], { duration: ms, fill: 'both' });
    return ms;
  }
}
