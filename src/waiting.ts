// The page's loading screen again, for a landscape chosen later on: over the
// view until all of it is in place, so that it comes at once. (Falcon 3D has
// its own, see showWait there.) The panel stays on top, to choose another.
import { LANDSCAPES, type Flock } from './flock';
import { LAND_WAIT } from './loader';
import { WaitBar } from './wait-bar';

// Seconds each takes (see WaitBar).
const TAKES: Record<string, number> = {
  'Hills first': 5.3, 'Sea first': 3, 'Mountains first': 3.6, 'City first': 3, 'None first': 1, 'Coast first': 5.4, 'Canyon first': 5.4, 'Marsh first': 4.5,
  Hills: 0.6, Sea: 0.4, Mountains: 0.7, City: 0.4, None: 0.4, Coast: 0.4, Canyon: 0.5, Marsh: 0.5,
};

export class LandWait {
  private readonly screen = document.createElement('div');
  private readonly title = document.createElement('div');
  private readonly bar: WaitBar;
  private stop: (() => void) | null = null; // ends the flock flying above the name
  private land: number; // the landscape waited for, or shown
  private since = 0;
  private waiting = false;
  private drawn = true; // the screen has been, so that the land may be made
  private full = 0; // when the bar will have filled, the land being there: ms, as performance.now

  constructor(land: number) {
    this.land = land;
    this.screen.className = 'land-wait';
    this.screen.hidden = true;
    this.screen.setAttribute('role', 'status');
    this.title.className = 'loader-title';
    const bar = document.createElement('div');
    bar.className = 'loader-bar';
    const fill = document.createElement('div');
    fill.className = 'loader-fill';
    bar.append(fill);
    const doing = document.createElement('div');
    doing.className = 'loader-status';
    doing.textContent = 'Shaping the land…';
    this.screen.append(this.title, bar, doing);
    this.bar = new WaitBar(this.screen, fill, 'flock', TAKES);
    if (land >= 0) this.bar.shown(LANDSCAPES[land]);
    document.querySelector('#view')!.after(this.screen); // (so under the panel)
  }

  // Before each frame of the flock, with the landscape to show (-1: none to wait
  // for). False while that frame is to be left out, until the screen is drawn.
  look(flock: Flock, land: number, name: string): boolean {
    const now = performance.now();
    // (A sky not compiled yet: also of the same land, on coming to it from 2D.)
    if (land !== this.land || (flock.awaitsSky && !this.waiting)) {
      this.land = land;
      this.since = now;
      this.full = 0;
      this.waiting = flock.awaitsLand;
      if (this.waiting) {
        this.title.textContent = name;
        this.show(true);
        this.drawn = false;
        void this.bar.start(name).then(() => {
          if (this.since === now) this.drawn = true;
        });
      }
    }
    if (!this.waiting) {
      this.show(false);
      flock.unseen = false;
      return true;
    }
    if (!this.drawn) return false;
    if (flock.awaitsSky) this.since = now; // (compiling takes as long as it takes)
    if (!this.full && (!flock.awaitsLand || now - this.since > LAND_WAIT)) this.full = now + this.bar.finish(flock.awaitsLand);
    if (this.full && now >= this.full) {
      this.waiting = false;
      this.show(false);
    }
    flock.unseen = this.waiting;
    return true;
  }

  // The screen, with the flock of the page's own loading screen flying on it.
  private show(shown: boolean): void {
    if (this.screen.hidden !== shown) return;
    this.screen.hidden = !shown;
    this.stop?.();
    this.stop = null;
    const fly = (window as { loaderFlock?: (canvas: HTMLCanvasElement) => () => void }).loaderFlock;
    if (!shown || !fly) return;
    const canvas = document.createElement('canvas'); // a new one each time: a worker keeps the one it drew
    canvas.className = 'loader-flock';
    canvas.width = 640;
    canvas.height = 360;
    canvas.setAttribute('aria-hidden', 'true');
    this.screen.prepend(canvas);
    const end = fly(canvas);
    this.stop = () => {
      end();
      canvas.remove();
    };
  }
}
