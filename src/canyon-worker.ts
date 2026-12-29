// Works out the canyon's map off the page's own thread: it takes a few seconds (see canyon.ts). The
// longest part, the lie of the land, is shared out among workers of its own.
import { CANYON_SIDE, TILE, canyonMap, canyonPlants, canyonRows } from './canyon-map';
import { halves } from './halves';

const SHARES = Math.min(Math.max((navigator.hardwareConcurrency || 4) - 2, 1), 6);

const LOST = 3000; // milliseconds after its own share by which the others' must have come
const helpers = new Set<Worker>(); // held here, or Firefox now and then clears one away at work, and its share never comes
const late: (() => void)[] = [];

const shareOf = (n: number) => Math.round((n * CANYON_SIDE) / TILE / SHARES) * TILE;
const rows = (n: number) => new Promise<Float32Array<ArrayBuffer>>((done) => {
  const [first, end] = [shareOf(n), shareOf(n + 1)];
  let here = false;
  const itself = () => {
    if (!here) done(canyonRows(first, end));
    here = true;
  };
  if (n === 0) {
    setTimeout(() => { // (once the others are off)
      itself();
      setTimeout(() => late.forEach((one) => one()), LOST);
    });
    return;
  }
  try {
    const worker = new Worker(new URL('./canyon-rows-worker.ts', import.meta.url), { type: 'module' });
    helpers.add(worker);
    late.push(itself);
    worker.onmessage = ({ data }: MessageEvent<Float32Array<ArrayBuffer>>) => {
      worker.terminate();
      helpers.delete(worker);
      here = true;
      done(data);
    };
    worker.onerror = itself;
    worker.postMessage([first, end]);
  } catch {
    itself(); // (no workers within workers)
  }
});

Promise.all(Array.from({ length: SHARES }, (_, n) => rows(n))).then((parts) => {
  const { map, coarse, clear, belt } = canyonMap(parts);
  const all = [halves(map), halves(coarse), halves(canyonPlants(map, clear, belt)), clear, belt];
  (self as unknown as Worker).postMessage(all, all.map((one) => one.buffer));
});
