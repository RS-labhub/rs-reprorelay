import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseEvidenceMasks } from "../../src/lib/domain/evidence-redaction";
import { decodeEvidenceImage, flattenEvidenceImage, LOCAL_IMAGE_ERROR, paintEvidenceImage } from "../../src/lib/ui/evidence-image";
import { MAX_EVIDENCE_BYTES } from "../../src/lib/domain/evidence";
import { syntheticPng } from "../fixtures/evidence-png";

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

describe("evidence image resource ownership", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function bitmap(width = 1, height = 1) {
    return { width, height, close: vi.fn() } as unknown as ImageBitmap;
  }
  function exportCanvas() {
    const context = { globalCompositeOperation: "copy", globalAlpha: .25, fillStyle: "transparent", fillRect: vi.fn(), drawImage: vi.fn() };
    const canvas = { width: 0, height: 0, getContext: vi.fn(() => context), toBlob: vi.fn<(callback: BlobCallback, type?: string) => void>() };
    vi.stubGlobal("document", { createElement: vi.fn(() => canvas) });
    return { canvas, context };
  }

  it("hands a successfully decoded bitmap to its caller without closing it", async () => {
    const image = bitmap();
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue(image));
    await expect(decodeEvidenceImage(syntheticPng())).resolves.toBe(image);
    expect(image.close).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("closes a decoded bitmap whose dimensions do not match the validated PNG", async () => {
    const image = bitmap(2, 1);
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue(image));
    await expect(decodeEvidenceImage(syntheticPng())).rejects.toThrow(LOCAL_IMAGE_ERROR);
    expect(image.close).toHaveBeenCalledExactlyOnceWith();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("closes a bitmap that resolves after the decode deadline", async () => {
    const image = bitmap();
    let resolveDecode!: (value: ImageBitmap) => void;
    vi.stubGlobal("createImageBitmap", vi.fn(() => new Promise<ImageBitmap>((resolve) => { resolveDecode = resolve; })));
    const outcome = decodeEvidenceImage(syntheticPng()).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await outcome).toEqual(new Error(LOCAL_IMAGE_ERROR));
    resolveDecode(image);
    await vi.advanceTimersByTimeAsync(0);
    expect(image.close).toHaveBeenCalledExactlyOnceWith();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("sanitizes decode rejection and clears its deadline", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("Synthetic decoder detail")));
    await expect(decodeEvidenceImage(syntheticPng())).rejects.toThrow(LOCAL_IMAGE_ERROR);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("resets compositing and paints an opaque background before the image and masks", () => {
    const { canvas, context } = exportCanvas();
    const image = bitmap(2, 2);
    const paints: unknown[] = [];
    context.fillRect.mockImplementation((...coordinates: unknown[]) => { paints.push({ fill: context.fillStyle, alpha: context.globalAlpha, composite: context.globalCompositeOperation, coordinates }); });
    context.drawImage.mockImplementation(() => { paints.push("image"); });
    paintEvidenceImage(canvas as unknown as HTMLCanvasElement, image, [{ x: 1, y: 1, width: 1, height: 1 }]);
    expect(canvas.getContext).toHaveBeenCalledWith("2d", { alpha: false });
    expect(paints).toEqual([
      { fill: "#FFFFFF", alpha: 1, composite: "source-over", coordinates: [0, 0, 2, 2] },
      "image",
      { fill: "#000000", alpha: 1, composite: "source-over", coordinates: [1, 1, 1, 1] },
    ]);
  });

  it("clears the temporary canvas after a successful flattened export without closing the caller's bitmap", async () => {
    const { canvas } = exportCanvas();
    const image = bitmap();
    canvas.toBlob.mockImplementation((callback) => callback(new Blob([syntheticPng()])));
    await expect(flattenEvidenceImage(image, [])).resolves.toEqual(syntheticPng());
    expect(canvas).toMatchObject({ width: 0, height: 0 });
    expect(canvas.toBlob).toHaveBeenCalledWith(expect.any(Function), "image/png");
    expect(image.close).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["null", "oversized", "malformed", "throw"] as const)("clears the temporary canvas and timer after a %s export failure", async (failure) => {
    const { canvas } = exportCanvas();
    canvas.toBlob.mockImplementation((callback) => {
      if (failure === "throw") throw new Error("Synthetic encoder detail");
      callback(failure === "null" ? null : new Blob([failure === "oversized" ? new Uint8Array(MAX_EVIDENCE_BYTES + 1) : new Uint8Array([0])]));
    });
    const outcome = await flattenEvidenceImage(bitmap(), []).catch((error: unknown) => error);
    expect(outcome).toBeInstanceOf(Error);
    if (failure === "throw") expect(outcome).toEqual(new Error(LOCAL_IMAGE_ERROR));
    expect(canvas).toMatchObject({ width: 0, height: 0 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears the temporary canvas on export timeout and ignores a late callback", async () => {
    const { canvas } = exportCanvas();
    let completeExport!: BlobCallback;
    canvas.toBlob.mockImplementation((callback) => { completeExport = callback; });
    const outcome = flattenEvidenceImage(bitmap(), []).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await outcome).toEqual(new Error(LOCAL_IMAGE_ERROR));
    expect(canvas).toMatchObject({ width: 0, height: 0 });
    completeExport(new Blob([syntheticPng()]));
    await vi.advanceTimersByTimeAsync(0);
    expect(canvas).toMatchObject({ width: 0, height: 0 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects an invalid mask before any paint or export and still clears the temporary canvas", async () => {
    const { canvas, context } = exportCanvas();
    await expect(flattenEvidenceImage(bitmap(), [{ x: 1, y: 0, width: 1, height: 1 }])).rejects.toThrow(LOCAL_IMAGE_ERROR);
    expect(context.drawImage).not.toHaveBeenCalled();
    expect(canvas.toBlob).not.toHaveBeenCalled();
    expect(canvas).toMatchObject({ width: 0, height: 0 });
  });
});
