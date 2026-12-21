// Bakes the lone trees' atlas (trees.ts) off the page's thread, and posts it back.
import { bakeTrees } from './trees';

const atlas = bakeTrees();
(self as unknown as Worker).postMessage(atlas, [...atlas.look, ...atlas.more].map((level) => level.buffer));
