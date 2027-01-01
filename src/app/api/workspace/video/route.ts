import { ConvexHttpClient } from "convex/browser";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { deliverReplayVideo, privateVideoHeaders } from "@/lib/factory/video-delivery";
import { currentWorkerSession } from "@/lib/integrations/worker-server";
import { REPORT_BUDGET_MS } from "@/lib/domain/worker";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  try {
  const session = await currentWorkerSession();
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!session || !url) return Response.json({ error: "Sign in to view private replay video." }, { status: 401, headers: privateVideoHeaders });
  const client = new ConvexHttpClient(url, { auth: session.accessToken, logger: false, fetch: (input, init) => fetch(input, { ...init, redirect: "error", signal: AbortSignal.any([request.signal, AbortSignal.timeout(REPORT_BUDGET_MS)]) }) });
  return await deliverReplayVideo(request, {
    open: (teamId, videoId) => client.mutation(api.replayVideos.open, { teamId: teamId as Id<"teams">, videoId: videoId as Id<"replayVideos"> }),
    read: (teamId, videoId, digest, offset, length) => client.mutation(api.replayVideos.readRange, { teamId: teamId as Id<"teams">, videoId: videoId as Id<"replayVideos">, digest, offset, length }),
  });
  } catch { return Response.json({ error: "Private replay video access could not be confirmed. Reload this run." }, { status: 503, headers: privateVideoHeaders }); }
}
export const HEAD = GET;
