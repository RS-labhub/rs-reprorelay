export const MAX_EVIDENCE_BYTES = 512 * 1024;
export const MAX_EVIDENCE_PER_RUN = 20;
export const EVIDENCE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export const EVIDENCE_PURGE_BATCH = 20;

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value >>> 0;
});

function invalid(): never { throw new Error("INVALID_EVIDENCE_PNG"); }

export type PreparedEvidencePng = { png: ArrayBuffer; width: number; height: number; byteLength: number };

// A bounded PNG container guard, not a pixel decoder, malware scanner or visual redactor.
// Only 8-bit, noninterlaced RGB/RGBA still images are accepted; ancillary metadata is discarded.
export function prepareEvidencePng(input: ArrayBuffer): PreparedEvidencePng {
  if (!(input instanceof ArrayBuffer) || input.byteLength > MAX_EVIDENCE_BYTES || input.byteLength < 57) invalid();
  const bytes = new Uint8Array(input);
  if (!SIGNATURE.every((byte, index) => bytes[index] === byte)) invalid();
  const view = new DataView(input);
  const kept: Uint8Array[] = [bytes.subarray(0, 8)];
  let offset = 8, count = 0, width = 0, height = 0, dataBytes = 0;
  let dataStarted = false, dataEnded = false, ended = false;
  while (offset < bytes.length) {
    if (++count > 256 || offset + 12 > bytes.length || ended) invalid();
    const length = view.getUint32(offset);
    const end = offset + length + 12;
    if (end > bytes.length) invalid();
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (!/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(type)) invalid();
    let crc = 0xffffffff;
    for (let index = offset + 4; index < end - 4; index++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[index]) & 255];
    if (((crc ^ 0xffffffff) >>> 0) !== view.getUint32(end - 4)) invalid();
    if (count === 1 && type !== "IHDR") invalid();
    if (type === "IHDR") {
      if (count !== 1 || length !== 13) invalid();
      width = view.getUint32(offset + 8); height = view.getUint32(offset + 12);
      if (!width || !height || width > 4096 || height > 4096 || width * height > 4_194_304) invalid();
      if (bytes[offset + 16] !== 8 || ![2, 6].includes(bytes[offset + 17]) || bytes[offset + 18] || bytes[offset + 19] || bytes[offset + 20]) invalid();
    } else if (type === "IDAT") {
      if (dataEnded) invalid();
      dataStarted = true;
      dataBytes += length;
    } else if (type === "IEND") {
      if (length || !dataBytes || end !== bytes.length) invalid();
      ended = true;
    } else {
      if (type[0] === type[0].toUpperCase() || ["acTL", "fcTL", "fdAT"].includes(type)) invalid();
      if (dataStarted) dataEnded = true;
    }
    if (["IHDR", "IDAT", "IEND"].includes(type)) kept.push(bytes.subarray(offset, end));
    offset = end;
  }
  if (!ended) invalid();
  const clean = new Uint8Array(kept.reduce((sum, chunk) => sum + chunk.length, 0));
  offset = 0;
  for (const chunk of kept) { clean.set(chunk, offset); offset += chunk.length; }
  return { png: clean.buffer, width, height, byteLength: clean.byteLength };
}
