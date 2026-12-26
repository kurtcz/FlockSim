// Works out the coast's map off the page's own thread: it takes a second or so (see coast.ts).
import { coastMap, coastPlants, coastShrubs } from './coast-map';
import { halves } from './halves';

const map = coastMap();
const all = [halves(map), halves(coastPlants(map)), coastShrubs(map)];
(self as unknown as Worker).postMessage(all, all.map((one) => one.buffer));
