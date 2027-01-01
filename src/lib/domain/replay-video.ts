export const MAX_VIDEO_BYTES = 25 * 1024 * 1024;
export const VIDEO_CHUNK_BYTES = 512 * 1024;
export const MAX_VIDEO_CHUNKS = MAX_VIDEO_BYTES / VIDEO_CHUNK_BYTES;
export const VIDEO_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export const VIDEO_INGEST_MS = 120_000;
export const MAX_VIDEO_DURATION_MS = 90_000;
export type VideoInfo = { width: number; height: number; durationMs: number; byteLength: number };
const invalid = (): never => { throw new Error("INVALID_REPLAY_VIDEO"); };
type Element = { id: number; start: number; end: number };

/** Strict, bounded video-only WebM/VP8/VP9 container validation, not full codec decoding or provenance attestation. */
export function validateReplayWebm(input: ArrayBuffer): VideoInfo {
  const bytes = new Uint8Array(input);
  if (!bytes.length || bytes.length > MAX_VIDEO_BYTES) invalid();
  const view = new DataView(input);
  let count = 0;
  function vint(at: number, id = false): { value: number; size: number; unknown: boolean } {
    const first = bytes[at];
    if (!first) return invalid();
    let size = 1; while (size <= 8 && !(first & (1 << (8 - size)))) size++;
    if (size > (id ? 4 : 8) || at + size > bytes.length) return invalid();
    let value = BigInt(id ? first : first & ((1 << (8 - size)) - 1));
    for (let i = 1; i < size; i++) value = value * 256n + BigInt(bytes[at + i]);
    const unknown = !id && value === (1n << BigInt(size * 7)) - 1n;
    if (!unknown && value > BigInt(Number.MAX_SAFE_INTEGER)) return invalid();
    return { value: Number(value), size, unknown };
  }
  function elements(start: number, end: number): Element[] {
    const result: Element[] = [];
    while (start < end) {
      if (++count > 25_000) invalid();
      const id = vint(start, true); const size = vint(start + id.size);
      const data = start + id.size + size.size;
      const next = size.unknown && id.value === 0x18538067 ? end : data + size.value;
      if (size.unknown && id.value !== 0x18538067 || next > end || next < data) invalid();
      result.push({ id: id.value, start: data, end: next }); start = next;
    }
    if (start !== end) invalid();
    return result;
  }
  const children = (e: Element) => elements(e.start, e.end);
  const only = (es: Element[], id: number): Element => { const matches = es.filter(e => e.id === id); if (matches.length !== 1) return invalid(); return matches[0]; };
  const uint = (e: Element): number => { const n = e.end - e.start; if (!n || n > 6) return invalid(); let v = 0; for (let i = e.start; i < e.end; i++) v = v * 256 + bytes[i]; return v; };
  const text = (e: Element) => { if (e.end - e.start > 128) return invalid(); return new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(e.start, e.end)); };
  function allowed(es: Element[], ids: number[]): void {
    for (const e of es) {
      if (e.id === 0xec) { for (let i = e.start; i < e.end; i++) if (bytes[i] !== 0) invalid(); }
      else if (e.id === 0xbf) { if (e.end - e.start !== 4) invalid(); }
      else if (!ids.includes(e.id)) invalid();
    }
  }
  const top = elements(0, bytes.length);
  if (top.length !== 2 || top[0].id !== 0x1a45dfa3 || top[1].id !== 0x18538067) invalid();
  const header = children(top[0]); allowed(header, [0x4286, 0x42f7, 0x42f2, 0x42f3, 0x4282, 0x4287, 0x4285]);
  if (text(only(header, 0x4282)) !== "webm" || uint(only(header, 0x4286)) !== 1 || uint(only(header, 0x42f7)) !== 1 || uint(only(header, 0x42f2)) !== 4 || uint(only(header, 0x42f3)) !== 8 || uint(only(header, 0x4287)) > 4 || uint(only(header, 0x4285)) > 2) invalid();
  const segment = children(top[1]); allowed(segment, [0x114d9b74, 0x1549a966, 0x1654ae6b, 0x1f43b675, 0x1c53bb6b, 0x1254c367]);
  const info = children(only(segment, 0x1549a966)); allowed(info, [0x2ad7b1, 0x4489, 0x4d80, 0x5741, 0x4461]);
  const scale = uint(only(info, 0x2ad7b1));
  if (!scale || scale > 1_000_000_000) invalid();
  const duration = only(info, 0x4489);
  const ticks = duration.end - duration.start === 8 ? view.getFloat64(duration.start) : duration.end - duration.start === 4 ? view.getFloat32(duration.start) : NaN;
  const durationMs = ticks * scale / 1_000_000;
  if (!Number.isFinite(durationMs) || durationMs <= 0 || durationMs > MAX_VIDEO_DURATION_MS) invalid();
  for (const e of info) {
    if (e.id === 0x4d80 || e.id === 0x5741) { if (!/^(?:Lavf[0-9.]{1,24}|synthetic|Playwright)$/.test(text(e))) invalid(); }
    if (e.id === 0x4461 && (e.end - e.start !== 8 || view.getBigInt64(e.start) < 0 || view.getBigInt64(e.start) > 4_000_000_000_000_000_000n)) invalid();
  }
  const tracks = children(only(segment, 0x1654ae6b)); allowed(tracks, [0xae]);
  const track = children(only(tracks, 0xae));
  allowed(track, [0xd7, 0x73c5, 0x83, 0x86, 0xe0, 0x9c, 0x88, 0xb9, 0x55aa, 0x23e383, 0x22b59c, 0x258688, 0x55ee]);
  const codec = text(only(track, 0x86));
  if (uint(only(track, 0xd7)) !== 1 || uint(only(track, 0x83)) !== 1 || !["V_VP8", "V_VP9"].includes(codec)) invalid();
  for (const e of track) { if (e.id === 0x22b59c && !/^[a-z]{3}$/.test(text(e))) invalid(); if (e.id === 0x258688 && !/^VP[89]$/.test(text(e))) invalid(); }
  const video = children(only(track, 0xe0)); allowed(video, [0xb0, 0xba, 0x54b0, 0x54ba, 0x54b2, 0x9a, 0x53b8, 0x2eb524, 0x55b0]);
  const width = uint(only(video, 0xb0)); const height = uint(only(video, 0xba));
  if (!width || !height || width > 1280 || height > 720) invalid();
  for (const e of video) if ((e.id === 0x54b0 && uint(e) > 1280) || (e.id === 0x54ba && uint(e) > 720)) invalid();
  for (const e of video) if (e.id === 0x55b0) { const color = children(e); allowed(color, [0x55b1, 0x55b9, 0x55b7, 0x55b8]); for (const c of color) if (uint(c) > 255) invalid(); }
  // Current Playwright emits only encoder and duration tags. Arbitrary text, attachments and nested tags are refused.
  for (const tags of segment.filter(e => e.id === 0x1254c367)) {
    const entries = children(tags); allowed(entries, [0x7373]);
    if (entries.length > 2) invalid();
    for (const tag of entries) {
      const fields = children(tag); allowed(fields, [0x63c0, 0x67c8]);
      const targets = children(only(fields, 0x63c0)); allowed(targets, [0x63c5]);
      if (targets.length > 1 || targets.some(t => t.end - t.start !== 8)) invalid();
      const simple = fields.filter(e => e.id === 0x67c8); if (simple.length > 2) invalid();
      for (const s of simple) {
        const values = children(s); allowed(values, [0x45a3, 0x4487]);
        const name = text(only(values, 0x45a3)); const value = text(only(values, 0x4487)).replace(/\0$/, "");
        if (name === "ENCODER") { if (!/^Lav[fc][0-9.]{1,24}(?: libvpx(?:-vp9)?)?$/.test(value)) invalid(); }
        else if (name === "DURATION") { if (!/^00:[0-9]{2}:[0-9]{2}\.[0-9]{9}$/.test(value)) invalid(); }
        else invalid();
      }
    }
  }
  let frames = 0; let lastMs = -1;
  for (const cluster of segment.filter(e => e.id === 0x1f43b675)) {
    const cs = children(cluster); allowed(cs, [0xe7, 0xa3]);
    const timestamp = uint(only(cs, 0xe7));
    for (const block of cs.filter(e => e.id === 0xa3)) {
      const trackNumber = vint(block.start);
      const p = block.start + trackNumber.size;
      if (trackNumber.value !== 1 || p + 4 > block.end || (bytes[p + 2] & 0x0e) !== 0) invalid();
      const ms = (timestamp + view.getInt16(p)) * scale / 1_000_000;
      if (ms < lastMs || ms < 0 || ms > durationMs || ms > MAX_VIDEO_DURATION_MS) invalid();
      const frame = p + 3;
      let keyframe: boolean;
      if (codec === "V_VP8") {
        if (frame + 10 > block.end) invalid();
        keyframe = (bytes[frame] & 1) === 0;
        if (keyframe && (bytes[frame + 3] !== 0x9d || bytes[frame + 4] !== 1 || bytes[frame + 5] !== 0x2a || view.getUint16(frame + 6, true) !== width || view.getUint16(frame + 8, true) !== height)) invalid();
      } else {
        let bit = frame * 8;
        const read = (n: number) => { let value = 0; while (n--) { if (bit >= block.end * 8) return invalid(); value = value * 2 + ((bytes[bit >> 3] >> (7 - (bit & 7))) & 1); bit++; } return value; };
        if (read(2) !== 2) invalid();
        const profile = read(1) | read(1) << 1;
        // Current recorder output is profile zero. Reject unsupported profiles rather than guessing their layout.
        if (profile !== 0) invalid();
        const existing = read(1); keyframe = false;
        if (existing) read(3);
        else {
          keyframe = read(1) === 0; const show = read(1); const resilient = read(1);
          const dimensions = () => { if (read(16) + 1 !== width || read(16) + 1 !== height) invalid(); };
          if (keyframe) {
            if (read(24) !== 0x498342 || read(3) === 7) invalid();
            read(1); dimensions();
          } else {
            const intraOnly = !show && read(1); if (!resilient) read(2);
            if (intraOnly) { if (read(24) !== 0x498342) invalid(); read(8); dimensions(); }
            else {
              read(8); for (let i = 0; i < 3; i++) { read(3); read(1); }
              let referenceSize = false; for (let i = 0; i < 3; i++) if (read(1)) { referenceSize = true; break; }
              if (!referenceSize) dimensions();
            }
          }
          if (read(1)) dimensions();
        }
      }
      if (!frames && (!keyframe || !(bytes[p + 2] & 0x80))) invalid();
      lastMs = ms; frames++;
    }
  }
  if (!frames || durationMs - lastMs > 2000) invalid();
  // Index masters contain offsets only, never tracks, frames or embedded files.
  function index(es: Element[], depth: number): void {
    if (depth > 5) invalid();
    const masters = [0x114d9b74, 0x4dbb, 0x1c53bb6b, 0xbb, 0xb7];
    allowed(es, [...masters, 0x53ab, 0x53ac, 0xb3, 0xf7, 0xf1, 0xf0, 0xb2, 0x5378, 0xea]);
    for (const e of es) if (masters.includes(e.id)) index(children(e), depth + 1); else if (e.id !== 0xec && e.id !== 0xbf && e.end - e.start > 8) invalid();
  }
  for (const e of segment) if (e.id === 0x114d9b74 || e.id === 0x1c53bb6b) index([e], 0);
  return { width, height, durationMs, byteLength: bytes.byteLength };
}

export function videoRange(value: string | null, size: number): { start: number; end: number; partial: boolean } {
  if (!Number.isSafeInteger(size) || size <= 0) return invalid();
  if (value === null) return { start: 0, end: size - 1, partial: false };
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || !match[1] && !match[2]) return invalid();
  const a = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const b = match[1] && match[2] ? Number(match[2]) : size - 1;
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a < 0 || b < a || a >= size || !match[1] && Number(match[2]) <= 0) return invalid();
  return { start: a, end: Math.min(size - 1, b), partial: true };
}
