// Bakes one kind of the lone trees (trees.ts) after another, as tree-baking.ts
// asks for them, and posts each back.
import { bakeTree } from './trees';
import type { TreeJob } from './tree-baking';

self.onmessage = (e: MessageEvent<TreeJob>) => {
  const { look, more } = bakeTree(e.data.kind, e.data.bare, e.data.tile);
  (self as unknown as Worker).postMessage({ look, more }, [...look, ...more].map((level) => level.buffer));
};
