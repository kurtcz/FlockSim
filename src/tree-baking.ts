// Bakes the lone trees' atlas (trees.ts) and the rock (rock.ts) off the page's
// thread, the trees' kinds side by side in several workers: one after another they take seconds, and the land
// stands without its trees meanwhile.

import { TREE_COARSE, TREE_FINE, TREE_KINDS, type TreePictures } from './trees';

const WORKERS = 6; // at most
const SPARE = 2; // cores left to the page and the browser, if there are more than a few
// The kinds that take longest first, so that no long one is left for the end.
const ORDER = [9, 0, 1, 4, 5, 11, 2, 8, 6, 7, 3, 10, 12, 13, 14, 15];

export interface TreeJob {
  kind: number;
  bare: boolean;
  tile: number;
}

// Each baked once for the page, when first wanted: the coarse ones by whether they are bare. (The fine one
// is the flock's own affair, and not kept: it is some 225 MB.)
const atlases: (Promise<TreePictures[]> | undefined)[] = [];

// The pictures of every kind, in the atlas's order. Call it as soon as it is
// known which will be wanted: it goes on while the shaders are compiled.
export function bakedTrees(bare: boolean): Promise<TreePictures[]> {
  return (atlases[+bare] ??= bakeAll(bare, TREE_COARSE));
}

// And in leaf, with the leaves fine.
export const bakedFine = (): Promise<TreePictures[]> => bakeAll(false, TREE_FINE);

function bakeAll(bare: boolean, tile: number): Promise<TreePictures[]> {
  return new Promise((resolve, reject) => {
    const baked: TreePictures[] = [];
    const waiting = [...ORDER];
    let left = TREE_KINDS;
    const count = Math.min(Math.max((navigator.hardwareConcurrency || 4) - SPARE, 2), WORKERS);
    for (let n = 0; n < count; n++) {
      const worker = new Worker(new URL('./trees-worker.ts', import.meta.url), { type: 'module' });
      let kind: number | undefined;
      const next = () => {
        kind = waiting.shift();
        if (kind === undefined) worker.terminate();
        else worker.postMessage({ kind, bare, tile } satisfies TreeJob);
      };
      worker.onmessage = (e: MessageEvent<TreePictures>) => {
        baked[kind!] = e.data;
        next();
        if (--left === 0) resolve(baked);
      };
      worker.onerror = (e) => {
        worker.terminate();
        reject(e);
      };
      next();
    }
  });
}

// The mountains' rock (rock.ts), its mip levels layer by layer, baked once for the page.
let rock: Promise<Uint8Array<ArrayBuffer>[][]> | undefined;
export function bakedRock(): Promise<Uint8Array<ArrayBuffer>[][]> {
  return (rock ??= new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./rock-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<Uint8Array<ArrayBuffer>[][]>) => {
      worker.terminate();
      resolve(e.data);
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(e);
    };
    worker.postMessage(null);
  }));
}
