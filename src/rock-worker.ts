// Bakes the mountains' rock (rock.ts) off the page's thread and posts it back.
import { bakeRock } from './rock';

self.onmessage = () => {
  const layers = bakeRock();
  (self as unknown as Worker).postMessage(layers, layers.flat().map((level) => level.buffer));
};
