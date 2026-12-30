import { deflateSync } from "node:zlib";

// Tiny, entirely synthetic raster files. Never load real artifact files in tests.
export function pngChunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const chunk = new Uint8Array(data.length + 12);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  chunk.set(new TextEncoder().encode(type), 4);
  chunk.set(data, 8);
  let crc = 0xffffffff;
  for (const byte of chunk.subarray(4, -4)) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  view.setUint32(chunk.length - 4, (crc ^ 0xffffffff) >>> 0);
  return chunk;
}

export function syntheticPng(options: { width?: number; height?: number; ancillary?: boolean; color?: number; pixel?: [number, number, number] } = {}): ArrayBuffer {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, options.width ?? 1);
  view.setUint32(4, options.height ?? 1);
  header.set([8, options.color ?? 2, 0, 0, 0], 8);
  const chunks = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header),
    ...(options.ancillary ? [pngChunk("tEXt", new TextEncoder().encode("Synthetic metadata\0DO_NOT_PUBLISH"))] : []),
    pngChunk("IDAT", deflateSync(new Uint8Array([0, ...(options.pixel ?? [0, 0, 0]), ...(options.color === 6 ? [255] : [])]))),
    pngChunk("IEND", new Uint8Array()),
  ];
  const output = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.length; }
  return output.buffer;
}
