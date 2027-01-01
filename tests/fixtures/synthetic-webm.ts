// Structurally valid video-only EBML for boundary tests, not a decodable video or playback evidence.
export function syntheticWebm(options: { audio?: boolean; width?: number; duration?: number } = {}): ArrayBuffer {
  const hex = (n: number): number[] => { const s = n.toString(16).padStart(Math.ceil(n.toString(16).length / 2) * 2, "0"); return s.match(/../g)!.map(x => parseInt(x, 16)); };
  const element = (id: number, data: number[]): number[] => [...hex(id), ...(data.length < 127 ? [0x80 | data.length] : [0x40 | data.length >> 8, data.length & 255]), ...data];
  const uint = (id: number, n: number) => element(id, hex(n));
  const text = (id: number, s: string) => element(id, [...new TextEncoder().encode(s)]);
  const float = new ArrayBuffer(8); new DataView(float).setFloat64(0, options.duration ?? 1000);
  const header = element(0x1a45dfa3, [...uint(0x4286, 1), ...uint(0x42f7, 1), ...uint(0x42f2, 4), ...uint(0x42f3, 8), ...text(0x4282, "webm"), ...uint(0x4287, 4), ...uint(0x4285, 2)]);
  const info = element(0x1549a966, [...uint(0x2ad7b1, 1000000), ...element(0x4489, [...new Uint8Array(float)]), ...text(0x4d80, "synthetic"), ...text(0x5741, "synthetic")]);
  const video = element(0xe0, [...uint(0xb0, options.width ?? 320), ...uint(0xba, 180)]);
  const tracks = element(0x1654ae6b, element(0xae, [...uint(0xd7, 1), ...uint(0x73c5, 1), ...uint(0x83, options.audio ? 2 : 1), ...text(0x86, "V_VP8"), ...video]));
  const cluster = element(0x1f43b675, [...uint(0xe7, 0), ...element(0xa3, [0x81, 0, 0, 0x80, 0x10, 0, 0, 0x9d, 1, 0x2a, 0x40, 1, 0xb4, 0])]);
  return Uint8Array.from([...header, ...element(0x18538067, [...info, ...tracks, ...cluster])]).buffer;
}

export function paddedSyntheticWebm(totalBytes: number): ArrayBuffer {
  const original = new Uint8Array(syntheticWebm());
  const segment = Buffer.from(original).indexOf(Buffer.from([0x18, 0x53, 0x80, 0x67]));
  let lengthBytes = 1; while (!(original[segment + 4] & 1 << (8 - lengthBytes))) lengthBytes++;
  const payloadStart = segment + 4 + lengthBytes;
  const padding = totalBytes - original.length - (9 - lengthBytes);
  if (padding < 0 || totalBytes >= 1 << 28) throw new Error("Invalid synthetic size");
  const size = (n: number) => [0x10 | n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255];
  const bytes = new Uint8Array(totalBytes);
  bytes.set(original.subarray(0, segment + 4)); bytes.set(size(totalBytes - segment - 8), segment + 4);
  bytes.set(original.subarray(payloadStart), segment + 8);
  const start = segment + 8 + original.length - payloadStart;
  bytes.set([0xec, ...size(padding)], start);
  return bytes.buffer;
}
