import { describe, expect, it } from "vitest";
import { parseEvidenceMasks } from "../../src/lib/domain/evidence-redaction";

const mask = { x: "0", y: "0", width: "40", height: "20" };
describe("opaque evidence mask coordinates", () => {
  it("accepts no masks after explicit review and overlapping in-bounds masks", () => {
    expect(parseEvidenceMasks(320, 160, [])).toEqual({ ok: true, masks: [] });
    expect(parseEvidenceMasks(320, 160, [mask, mask])).toEqual({ ok: true, masks: [{ x: 0, y: 0, width: 40, height: 20 }, { x: 0, y: 0, width: 40, height: 20 }] });
  });
  it("accepts a mask exactly at the bottom-right boundary", () => {
    expect(parseEvidenceMasks(320, 160, [{ x: "319", y: "159", width: "1", height: "1" }]).ok).toBe(true);
  });
  it("rejects negative, fractional, exponent, whitespace, empty and overlong numeric input", () => {
    for (const x of ["-1", "1.5", "1e2", " 1", "", "0001", "10000", "NaN", "Infinity"]) expect(parseEvidenceMasks(320, 160, [{ ...mask, x }]).ok).toBe(false);
  });
  it.each(["x", "y", "width", "height"] as const)("rejects trailing whitespace and line terminators in %s", (field) => {
    for (const suffix of [" ", "\t", "\n", "\r", "\r\n", "\u2028", "\u2029"]) {
      expect(parseEvidenceMasks(320, 160, [{ ...mask, [field]: `1${suffix}` }]).ok, JSON.stringify({ field, suffix })).toBe(false);
    }
    expect(parseEvidenceMasks(320, 160, [{ ...mask, [field]: "1" }]).ok).toBe(true);
  });
  it("rejects zero-sized and out-of-bounds masks rather than clipping them silently", () => {
    for (const change of [{ width: "0" }, { height: "0" }, { x: "300" }, { y: "150" }, { width: "321" }]) expect(parseEvidenceMasks(320, 160, [{ ...mask, ...change }]).ok).toBe(false);
  });
  it("bounds mask count and decoded image geometry", () => {
    expect(parseEvidenceMasks(320, 160, Array.from({ length: 21 }, () => mask)).ok).toBe(false);
    for (const [width, height] of [[0, 1], [1, -1], [1.5, 2], [4097, 1], [4096, 4096], [NaN, 1], [Infinity, 1]]) expect(parseEvidenceMasks(width, height, []).ok).toBe(false);
  });
  it("accepts the exact mask-count and image-geometry limits", () => {
    expect(parseEvidenceMasks(4096, 1024, Array.from({ length: 20 }, () => mask))).toMatchObject({ ok: true });
    expect(parseEvidenceMasks(1024, 4096, []).ok).toBe(true);
    expect(parseEvidenceMasks(4096, 1025, []).ok).toBe(false);
  });
});
