// Numbers as 16-bit floats, for textures of half precision.
export function halves(from: Float32Array): Uint16Array<ArrayBuffer> {
  const out = new Uint16Array(from.length);
  const bits = new Uint32Array(from.buffer, from.byteOffset, from.length);
  for (let k = 0; k < from.length; k++) {
    const b = bits[k];
    const sign = (b >>> 16) & 0x8000;
    const e = ((b >>> 23) & 0xff) - 112;
    out[k] = e <= 0 ? sign : e >= 31 ? sign | 0x7bff : sign | (((e << 10) | ((b >>> 13) & 0x3ff)) + ((b >>> 12) & 1)); // (too small: 0)
  }
  return out;
}

// And back: the number that one of them stands for.
export function whole(bits: number): number {
  const e = (bits >> 10) & 31;
  return e ? (bits & 0x8000 ? -1 : 1) * 2 ** (e - 15) * (1 + (bits & 0x3ff) / 1024) : 0;
}
