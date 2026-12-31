// Works out the marsh's map and the pictures of its reeds off the page's own thread: a few seconds (see marsh.ts).
import { halves } from './halves';
import { marshMap, marshPlants } from './marsh-map';
import { bakedCrowns, bakedReeds } from './reed-baking';

export interface MarshData {
  map: Float32Array;
  plants: Float32Array;
  mapBits: Uint16Array<ArrayBuffer>;
  plantBits: Uint16Array<ArrayBuffer>;
  reeds: Uint8Array<ArrayBuffer>[]; // each level of detail, all layers
  crowns: Uint8Array<ArrayBuffer>[];
}

const map = marshMap();
const plants = marshPlants(map);
const data: MarshData = { map, plants, mapBits: halves(map), plantBits: halves(plants), reeds: bakedReeds(), crowns: bakedCrowns() };
(self as unknown as Worker).postMessage(data, [map, plants, data.mapBits, data.plantBits, ...data.reeds, ...data.crowns].map((one) => one.buffer as ArrayBuffer));
