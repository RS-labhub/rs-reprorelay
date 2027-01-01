import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadAnchorRecording } from "../live/anchor-recording-download";

const roots: string[] = [];
const mp4 = Buffer.from([0, 0, 0, 20, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0, 105, 115, 111, 109]);
afterEach(async () => { for (const path of roots.splice(0)) await rm(path, { recursive: true, force: true }); });

describe("private operator recording download", () => {
  it("downloads an authenticated MP4 without forwarding credentials to storage", async () => {
    const root = await mkdtemp(join(tmpdir(), "reprorelay-recording-")); roots.push(root);
    const path = join(root, "clip.mp4");
    const http = vi.fn().mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "https://recordings.s3.amazonaws.com/private-clip" } })).mockResolvedValueOnce(new Response(mp4, { headers: { "content-type": "video/mp4" } }));
    await expect(downloadAnchorRecording("fixture", "test-only-key", path, http)).resolves.toEqual({ state: "saved", status: 200, bytes: 20 });
    expect(http.mock.calls[0][1].headers).toEqual({ "anchor-api-key": "test-only-key" });
    expect(http.mock.calls[1][1].headers).toEqual({});
    expect(http.mock.calls.every(call => call[1].method === "GET")).toBe(true);
    expect(await readFile(path)).toEqual(mp4);
  });
  it("rejects an untrusted recording redirect before contacting it", async () => {
    const http = vi.fn().mockResolvedValue(new Response(null, { status: 302, headers: { location: "https://untrusted.invalid/clip" } }));
    await expect(downloadAnchorRecording("fixture", "test-only-key", "unused.mp4", http)).rejects.toThrow("UNTRUSTED_RECORDING_DESTINATION");
    expect(http).toHaveBeenCalledTimes(1);
  });
  it("reports pending media without creating or deleting a recording", async () => {
    const http = vi.fn().mockResolvedValue(new Response(null, { status: 404 }));
    await expect(downloadAnchorRecording("fixture", "test-only-key", "unused.mp4", http)).resolves.toEqual({ state: "not_ready", status: 404, bytes: 0 });
    expect(http).toHaveBeenCalledTimes(1);
  });
  it("refuses oversized media before reading or writing it", async () => {
    const http = vi.fn().mockResolvedValue(new Response("oversized", { headers: { "content-length": String(26 * 1024 * 1024) } }));
    await expect(downloadAnchorRecording("fixture", "test-only-key", "unused.mp4", http)).rejects.toThrow("RECORDING_TOO_LARGE");
  });
});
