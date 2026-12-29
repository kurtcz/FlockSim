// One share of the canyon's map (see canyon-worker.ts).
import { canyonRows } from './canyon-map';

self.onmessage = ({ data: [first, end] }: MessageEvent<[number, number]>) => {
  const rows = canyonRows(first, end);
  (self as unknown as Worker).postMessage(rows, [rows.buffer]);
};
