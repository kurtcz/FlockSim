// Works out the coast's map off the page's own thread: it takes a second or so (see coast.ts).
import { coastMap } from './coast-map';
import { halves } from './halves';

const map = halves(coastMap());
(self as unknown as Worker).postMessage(map, [map.buffer]);
