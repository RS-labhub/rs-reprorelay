import { MAX_VIDEO_BYTES, VIDEO_CHUNK_BYTES, videoRange } from "../domain/replay-video";
import { teamIdSchema } from "../domain/worker";

export const privateVideoHeaders = { "Cache-Control": "private, no-store, max-age=0", "Pragma": "no-cache", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin", "Vary": "Cookie, Authorization, Range" };
export type VideoDescriptor = { teamId: string; videoId: string; digest: string; byteLength: number; expiresAt: number };
export interface VideoDelivery {
  open(teamId: string, videoId: string): Promise<VideoDescriptor>;
  read(teamId: string, videoId: string, digest: string, offset: number, length: number): Promise<ArrayBuffer>;
}
const unavailable = () => Response.json({ error: "Private replay video unavailable. Check your access and reload the run." }, { status: 404, headers: privateVideoHeaders });

/** Same-origin authenticated transport. Every bounded portion rechecks Convex membership, state and deadline. */
export async function deliverReplayVideo(request: Request, delivery: VideoDelivery): Promise<Response> {
  try {
    const url = new URL(request.url);
    if (!["GET", "HEAD"].includes(request.method) || request.headers.has("authorization") || request.headers.get("sec-fetch-site") && !["same-origin", "none"].includes(request.headers.get("sec-fetch-site")!) || request.headers.has("origin") && request.headers.get("origin") !== url.origin) return unavailable();
    if ([...url.searchParams.keys()].some(k => !["teamId", "videoId"].includes(k)) || url.searchParams.getAll("teamId").length !== 1 || url.searchParams.getAll("videoId").length !== 1) return unavailable();
    const teamId = teamIdSchema.parse(url.searchParams.get("teamId"));
    const videoId = teamIdSchema.parse(url.searchParams.get("videoId"));
    if (request.signal.aborted) return unavailable();
    const descriptor = await delivery.open(teamId, videoId);
    if (descriptor.teamId !== teamId || descriptor.videoId !== videoId || !/^[a-f0-9]{64}$/.test(descriptor.digest) || descriptor.expiresAt <= Date.now() || descriptor.byteLength > MAX_VIDEO_BYTES) return unavailable();
    let range: ReturnType<typeof videoRange>;
    try { range = videoRange(request.headers.get("range"), descriptor.byteLength); }
    catch { return new Response(null, { status: 416, headers: { ...privateVideoHeaders, "Content-Range": `bytes */${descriptor.byteLength}` } }); }
    const headers = { ...privateVideoHeaders, "Content-Type": "video/webm", "Content-Disposition": "inline", "Accept-Ranges": "bytes", "Content-Length": String(range.end - range.start + 1), ...(range.partial ? { "Content-Range": `bytes ${range.start}-${range.end}/${descriptor.byteLength}` } : {}) };
    if (request.method === "HEAD") return new Response(null, { status: range.partial ? 206 : 200, headers });
    let offset = range.start; let cancelled = false;
    const deadline = Math.min(Date.now() + 120_000, descriptor.expiresAt);
    async function next(): Promise<Uint8Array<ArrayBuffer>> {
      if (cancelled || request.signal.aborted || Date.now() >= deadline) throw new Error("VIDEO_UNAVAILABLE");
      const length = Math.min(VIDEO_CHUNK_BYTES - offset % VIDEO_CHUNK_BYTES, range.end - offset + 1);
      const bytes = await delivery.read(teamId, videoId, descriptor.digest, offset, length);
      if (cancelled || request.signal.aborted || Date.now() >= deadline || bytes.byteLength !== length) throw new Error("VIDEO_UNAVAILABLE");
      offset += length; return new Uint8Array(bytes);
    }
    // Initial denial or missing storage produces an HTTP failure before any bytes are sent.
    const first = await next();
    const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
      start(controller) { controller.enqueue(first); if (offset > range.end) controller.close(); },
      async pull(controller) {
        try { if (offset > range.end) return; controller.enqueue(await next()); if (offset > range.end) controller.close(); }
        catch { cancelled = true; controller.error(new Error("VIDEO_UNAVAILABLE")); }
      },
      cancel() { cancelled = true; },
    }, { highWaterMark: 0 });
    return new Response(stream, { status: range.partial ? 206 : 200, headers });
  } catch { return unavailable(); }
}
