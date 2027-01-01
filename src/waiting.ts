// The page's loading screen again, for a landscape chosen later on: over the
// view until all of it is in place, so that it comes at once. (Falcon 3D has
// its own, see showWait there.) The panel stays on top, to choose another.
import type { Flock } from './flock';
import { LAND_WAIT } from './loader';

export class LandWait {
  private readonly screen = document.createElement('div');
  private readonly title = document.createElement('div');
  private land: number; // the landscape waited for, or shown
  private since = 0;
  private waiting = false;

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
    document.querySelector('#view')!.after(this.screen); // (so under the panel)
  }

  // Call after each frame, once the page's first loading screen is gone.
  look(flock: Flock, land: number, name: string): void {
    const now = performance.now();
    // (A sky not compiled yet: also of the same land, on coming to it from 2D.)
    if (land !== this.land || (flock.awaitsSky && !this.waiting)) {
      this.land = land;
      this.since = now;
      this.waiting = true;
    }
    if (!this.waiting && this.screen.hidden) return;
    if (flock.awaitsSky) this.since = now; // (compiling takes as long as it takes)
    this.waiting = this.waiting && flock.awaitsLand && now - this.since < LAND_WAIT;
    flock.unseen = this.waiting;
    this.title.textContent = name;
    this.screen.hidden = !this.waiting;
  }
}
