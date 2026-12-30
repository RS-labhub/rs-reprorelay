import { describe, expect, it } from "vitest";
import { MAX_EVIDENCE_BYTES, prepareEvidencePng } from "../../src/lib/domain/evidence";
import { can } from "../../src/lib/domain/permissions";
import { pngChunk, syntheticPng } from "../fixtures/evidence-png";

function appendBeforeEnd(png: ArrayBuffer, chunk: Uint8Array): ArrayBuffer {
  const bytes = new Uint8Array(png);
  const result = new Uint8Array(bytes.length + chunk.length);
  result.set(bytes.subarray(0, -12));
  result.set(chunk, bytes.length - 12);
  result.set(bytes.subarray(-12), bytes.length - 12 + chunk.length);
  return result.buffer;
}

describe("bounded evidence PNG containers", () => {
  it("preserves a tiny synthetic RGB still image and strips ancillary metadata", () => {
    const clean = prepareEvidencePng(syntheticPng({ ancillary: true }));
    expect(clean).toMatchObject({ width: 1, height: 1, byteLength: syntheticPng().byteLength });
    expect(new Uint8Array(clean.png)).toEqual(new Uint8Array(syntheticPng()));
    expect(new TextDecoder().decode(clean.png)).not.toContain("DO_NOT_PUBLISH");
  });
  it("rejects empty, oversized, disguised, truncated and checksum-corrupted files", () => {
    const badCrc = new Uint8Array(syntheticPng()); badCrc[30] ^= 1;
    const badLength = new Uint8Array(syntheticPng()); new DataView(badLength.buffer).setUint32(8, 0xffffffff);
    const trailing = new Uint8Array(syntheticPng().byteLength + 1); trailing.set(new Uint8Array(syntheticPng()));
    for (const input of [new ArrayBuffer(0), new ArrayBuffer(MAX_EVIDENCE_BYTES + 1), new TextEncoder().encode("<svg onload='not-executed' />").buffer, syntheticPng().slice(0, -1), badCrc.buffer, badLength.buffer, trailing.buffer]) {
      expect(() => prepareEvidencePng(input)).toThrow("INVALID_EVIDENCE_PNG");
    }
  });
  it("bounds dimensions and rejects palette/grayscale images instead of silently relaxing the format", () => {
    for (const options of [{ width: 0 }, { height: 0 }, { width: 4097 }, { width: 4096, height: 4096 }, { color: 3 }, { color: 4 }]) {
      expect(() => prepareEvidencePng(syntheticPng(options))).toThrow("INVALID_EVIDENCE_PNG");
    }
  });
  it("rejects animation and unknown critical chunks", () => {
    for (const type of ["acTL", "fcTL", "fdAT", "TEST", "IHDR"]) {
      expect(() => prepareEvidencePng(appendBeforeEnd(syntheticPng(), pngChunk(type, new Uint8Array())))).toThrow("INVALID_EVIDENCE_PNG");
    }
  });
  it("rejects fragmented IDAT runs and excessive ancillary chunk counts", () => {
    let fragmented = appendBeforeEnd(syntheticPng(), pngChunk("tEXt", new Uint8Array()));
    fragmented = appendBeforeEnd(fragmented, pngChunk("IDAT", new Uint8Array([1])));
    expect(() => prepareEvidencePng(fragmented)).toThrow("INVALID_EVIDENCE_PNG");
    let excessive = syntheticPng();
    for (let i = 0; i < 256; i++) excessive = appendBeforeEnd(excessive, pngChunk("tEXt", new Uint8Array()));
    expect(() => prepareEvidencePng(excessive)).toThrow("INVALID_EVIDENCE_PNG");
  });
  it("uses the standard IEND checksum and rejects a fragmented run even after an empty first IDAT", () => {
    expect([...pngChunk("IEND", new Uint8Array())]).toEqual([0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]);
    const original = new Uint8Array(syntheticPng());
    const extra = [pngChunk("IDAT", new Uint8Array()), pngChunk("tEXt", new Uint8Array())];
    const fragmented = new Uint8Array(original.length + extra.reduce((sum, chunk) => sum + chunk.length, 0));
    fragmented.set(original.subarray(0, 33));
    let offset = 33;
    for (const chunk of extra) { fragmented.set(chunk, offset); offset += chunk.length; }
    fragmented.set(original.subarray(33), offset);
    expect(() => prepareEvidencePng(fragmented.buffer)).toThrow("INVALID_EVIDENCE_PNG");
  });
  it("grants evidence write to developers+, review to admins+, and neither to viewers", () => {
    for (const role of ["owner", "admin", "developer", "viewer"] as const) {
      expect(can(role, "evidence:write")).toBe(role !== "viewer");
      expect(can(role, "evidence:review")).toBe(role === "owner" || role === "admin");
    }
  });
});
