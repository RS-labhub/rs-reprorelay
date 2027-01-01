import { describe, expect, it, vi } from "vitest";
import { deliverReplayVideo, type VideoDelivery } from "../../src/lib/factory/video-delivery";
import { VIDEO_CHUNK_BYTES } from "../../src/lib/domain/replay-video";

const descriptor = { teamId: "team1", videoId: "video1", digest: "a".repeat(64), byteLength: VIDEO_CHUNK_BYTES + 17, expiresAt: Date.now() + 3_600_000 };
function setup() {
  const delivery: VideoDelivery = { open: vi.fn(async () => descriptor), read: vi.fn(async (_team, _video, _digest, offset, length) => new Uint8Array(length).fill(offset % 255).buffer) };
  const request = (range?: string, extra: Record<string, string> = {}) => new Request("http://127.0.0.1/api/workspace/video?teamId=team1&videoId=video1", { headers: { ...(range ? { range } : {}), ...extra } });
  return { delivery, request };
}
describe("private video streaming", () => {
  it("streams full clips through bounded independently authorized reads, without public URLs or caching", async () => {
    const { delivery, request } = setup(); const response = await deliverReplayVideo(request(), delivery);
    expect(response.status).toBe(200); expect(response.headers.get("content-type")).toBe("video/webm");
    expect(response.headers.get("cache-control")).toContain("no-store"); expect(response.headers.has("location")).toBe(false);
    expect((await response.arrayBuffer()).byteLength).toBe(descriptor.byteLength);
    expect(delivery.read).toHaveBeenCalledTimes(2);
    expect(delivery.read).toHaveBeenLastCalledWith("team1", "video1", descriptor.digest, VIDEO_CHUNK_BYTES, 17);
  });
  it("supports exact ranges across a chunk boundary and suffix requests", async () => {
    const { delivery, request } = setup();
    const response = await deliverReplayVideo(request(`bytes=${VIDEO_CHUNK_BYTES - 3}-${VIDEO_CHUNK_BYTES + 2}`), delivery);
    expect(response.status).toBe(206); expect((await response.arrayBuffer()).byteLength).toBe(6);
    expect(response.headers.get("content-range")).toBe(`bytes ${VIDEO_CHUNK_BYTES - 3}-${VIDEO_CHUNK_BYTES + 2}/${descriptor.byteLength}`);
    expect(delivery.read).toHaveBeenCalledTimes(2);
    const suffix = await deliverReplayVideo(request("bytes=-4"), delivery);
    expect((await suffix.arrayBuffer()).byteLength).toBe(4);
  });
  it("requires authorization before range errors and never returns bytes after initial denial", async () => {
    const { delivery, request } = setup(); vi.mocked(delivery.open).mockRejectedValue(new Error("raw provider secret"));
    const response = await deliverReplayVideo(request("bytes=99999999-"), delivery);
    expect(response.status).toBe(404); expect(await response.text()).not.toContain("secret"); expect(delivery.read).not.toHaveBeenCalled();
  });
  it("ends an active stream if the next portion loses access, without retry", async () => {
    const { delivery, request } = setup(); vi.mocked(delivery.read).mockResolvedValueOnce(new ArrayBuffer(VIDEO_CHUNK_BYTES)).mockRejectedValue(new Error("revoked"));
    const response = await deliverReplayVideo(request(), delivery);
    await expect(response.arrayBuffer()).rejects.toThrow("VIDEO_UNAVAILABLE");
    expect(delivery.read).toHaveBeenCalledTimes(2);
  });
  it.each<Record<string, string>>([{ "sec-fetch-site": "cross-site" }, { origin: "https://foreign.example" }, { authorization: "Bearer forbidden" }])("rejects cross-origin and client bearer transport", async headers => {
    const { delivery, request } = setup(); expect((await deliverReplayVideo(request(undefined, headers), delivery)).status).toBe(404); expect(delivery.open).not.toHaveBeenCalled();
  });
  it("rejects multi-ranges and invalid lengths without reading; HEAD only authorizes metadata", async () => {
    const { delivery, request } = setup();
    expect((await deliverReplayVideo(request("bytes=0-1,4-5"), delivery)).status).toBe(416);
    const head = await deliverReplayVideo(new Request(request(), { method: "HEAD" }), delivery);
    expect(head.status).toBe(200); expect(await head.text()).toBe(""); expect(delivery.read).not.toHaveBeenCalled();
  });
  it("stops reading after cancellation and refuses foreign descriptor scope", async () => {
    const { delivery, request } = setup();
    const response = await deliverReplayVideo(request(), delivery); await response.body!.cancel(); expect(delivery.read).toHaveBeenCalledTimes(1);
    vi.mocked(delivery.open).mockResolvedValue({ ...descriptor, teamId: "foreign" });
    expect((await deliverReplayVideo(request(), delivery)).status).toBe(404);
  });
});
