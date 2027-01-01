import "server-only";
import { withAuth } from "@workos-inc/authkit-nextjs";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { verifyWorkerSession } from "./worker-session";
import { handleObservationRequest } from "../factory/observation-request";
import { summarizeRecordedObservation } from "../../mastra/invoke";

export async function recordedObservationResponse(request: Request): Promise<Response> {
  return handleObservationRequest(request, {
    session: async () => verifyWorkerSession(await withAuth(), process.env.WORKOS_CLIENT_ID),
    async read(session, scope, signal) {
      const url = process.env.NEXT_PUBLIC_CONVEX_URL;
      if (!url) throw new Error();
      const client = new ConvexHttpClient(url, { auth: session.accessToken, logger: false, fetch: (input, init) => fetch(input, { ...init, cache: "no-store", redirect: "error", signal }) });
      const teamId = scope.teamId as Id<"teams">; const runId = scope.runId as Id<"runs">;
      // inspect checks the run/team and report/target/plan join in one database snapshot.
      const [detail, record, members] = await Promise.all([client.query(api.runs.inspect, { teamId, runId }), client.query(api.runs.get, { runId }), client.query(api.teams.members, { teamId })]);
      const member = members.find(member => member.subject === session.subject);
      return { view: detail.run, record, member };
    },
    summarize: summarizeRecordedObservation,
  });
}
