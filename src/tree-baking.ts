// Bakes the lone trees' atlas (trees.ts) off the page's thread, its kinds side
// by side in several workers: one after another they take seconds, and the land
// stands without its trees meanwhile.

import { TREE_KINDS, type TreePictures } from './trees';

const WORKERS = 6; // at most
const SPARE = 2; // cores left to the page and the browser, if there are more than a few
// The kinds that take longest first, so that no long one is left for the end.
const ORDER = [9, 0, 1, 4, 5, 2, 8, 6, 7, 3, 10];

export interface TreeJob {
  kind: number;
  bare: boolean;
}

// In leaf ([0]) and bare ([1]), each baked once for the page, when first wanted.
const atlases: (Promise<TreePictures[]> | undefined)[] = [];

// The pictures of every kind, in the atlas's order. Call it as soon as it is
// known which will be wanted: it goes on while the shaders are compiled.
export function bakedTrees(bare: boolean): Promise<TreePictures[]> {
  return (atlases[+bare] ??= new Promise((resolve, reject) => {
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
        else worker.postMessage({ kind, bare } satisfies TreeJob);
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
  }));
}
