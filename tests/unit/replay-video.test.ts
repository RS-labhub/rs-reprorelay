import { describe, expect, it } from "vitest";
import { MAX_VIDEO_BYTES, validateReplayWebm, videoRange } from "../../src/lib/domain/replay-video";
import { syntheticWebm } from "../fixtures/synthetic-webm";

describe("strict replay container boundary", () => {
  it("accepts the bounded video-only container fixture without claiming it decodes", () => {
    expect(validateReplayWebm(syntheticWebm())).toMatchObject({ width: 320, height: 180, durationMs: 1000 });
  });
  it.each([new ArrayBuffer(0), new TextEncoder().encode("video/webm").buffer, new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]).buffer, new ArrayBuffer(MAX_VIDEO_BYTES + 1)])("rejects non-WebM or over-limit input", input => {
    expect(() => validateReplayWebm(input)).toThrow();
  });
  it.each([{ audio: true }, { width: 1281 }, { duration: 90_001 }, { duration: Infinity }, { duration: 0 }, { duration: -1 }])("rejects unsupported tracks, dimensions and duration %j", options => {
    expect(() => validateReplayWebm(syntheticWebm(options))).toThrow();
  });
  it("rejects truncated, appended and misleading container content", () => {
    const bytes = syntheticWebm();
    expect(() => validateReplayWebm(bytes.slice(0, -1))).toThrow();
    const appended = new Uint8Array(bytes.byteLength + 1); appended.set(new Uint8Array(bytes));
    expect(() => validateReplayWebm(appended.buffer)).toThrow();
    const wrongType = new Uint8Array(bytes.slice(0)); const start = Buffer.from(wrongType).indexOf("webm"); wrongType[start] = 0x78;
    expect(() => validateReplayWebm(wrongType.buffer)).toThrow();
  });
});

describe("bounded single byte ranges", () => {
  it.each([[null, { start: 0, end: 99, partial: false }], ["bytes=0-9", { start: 0, end: 9, partial: true }], ["bytes=80-", { start: 80, end: 99, partial: true }], ["bytes=-10", { start: 90, end: 99, partial: true }], ["bytes=90-200", { start: 90, end: 99, partial: true }]] as const)("accepts %s", (header, expected) => {
    expect(videoRange(header, 100)).toEqual(expected);
  });
  it.each(["bytes=", "bytes=-", "bytes=-0", "bytes=10-5", "bytes=100-", "bytes=1-2,4-5", "items=0-1", "bytes=9007199254740992-", "bytes=1.5-3"])("rejects %s", header => {
    expect(() => videoRange(header, 100)).toThrow();
  });
});
