// Bakes the lone trees' atlas (trees.ts) off the page's thread, and posts it
// back: in leaf, or bare for winter, as the worker's name says.
import { bakeTrees } from './trees';

const atlas = bakeTrees(self.name === 'bare');
(self as unknown as Worker).postMessage(atlas, [...atlas.look, ...atlas.more].map((level) => level.buffer));
