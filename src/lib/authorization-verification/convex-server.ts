import "server-only";
import { ConvexHttpClient } from "convex/browser";
import type { FunctionArgs } from "convex/server";
import { ConvexError } from "convex/values";
import { z } from "zod";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import type { ProbeTransport } from "./boundary";

const identifier = z.string().min(1).max(160).regex(/^[A-Za-z0-9_-]+$/);
const teamId = identifier.transform(value => value as Id<"teams">);
const invitationId = identifier.transform(value => value as Id<"invitations">);
const subject = identifier.regex(/^user_[A-Za-z0-9]+$/);
const role = z.enum(["owner", "admin", "developer", "viewer"]);
const token = z.string().regex(/^[a-f0-9]{64}$/);
const teamArgs = z.object({ teamId }).strict();
const dispatchSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("teams.mine"), args: z.object({}).strict() }).strict(),
  z.object({ operation: z.literal("teams.members"), args: teamArgs }).strict(),
  z.object({ operation: z.literal("teams.events"), args: teamArgs }).strict(),
  z.object({ operation: z.literal("invitations.list"), args: teamArgs }).strict(),
  z.object({ operation: z.literal("teams.setMember"), args: z.object({ teamId, subject, role }).strict() }).strict(),
  z.object({ operation: z.literal("teams.removeMember"), args: z.object({ teamId, subject }).strict() }).strict(),
  z.object({ operation: z.literal("invitations.inspect"), args: z.object({ token }).strict() }).strict(),
  z.object({ operation: z.literal("invitations.revoke"), args: z.object({ teamId, invitationId }).strict() }).strict(),
  z.object({ operation: z.literal("invitations.accept"), args: z.object({ token, joinReviewed: z.literal(true), expected: z.object({ invitationId, teamId, teamName: z.string().min(1).max(80), role: z.literal("viewer"), expiresAt: z.number().finite().positive() }).strict() }).strict() }).strict(),
]);
const backendCode = z.enum(["FORBIDDEN", "UNAUTHENTICATED", "INVITATION_UNAVAILABLE", "ALREADY_MEMBER", "LAST_OWNER"]);
const envelope = z.discriminatedUnion("status", [
  z.object({ status: z.literal("success"), value: z.unknown().refine(value => value !== undefined) }),
  z.object({ status: z.literal("error"), errorData: backendCode }),
]);
class ProbeTransportError extends Error {
  constructor(code: "LOCAL_REFUSED" | "TRANSPORT_UNAVAILABLE" | "INVALID_RESPONSE") { super(code); }
}

/** Fixed trusted configuration only, not runtime activation or a callable application endpoint. */
export function createProbeConvexTransport(approvedBackendUrl: string, dependencies: { fetch?: typeof globalThis.fetch } = {}): ProbeTransport {
  try {
    const url = new URL(approvedBackendUrl);
    if (url.origin !== approvedBackendUrl || url.protocol !== "https:" || !/^[a-z0-9-]+\.convex\.cloud$/.test(url.hostname) || url.username || url.password || url.port) throw new Error();
  } catch { throw new ProbeTransportError("LOCAL_REFUSED"); }
  return async (input, credential, signal): Promise<unknown> => {
    const parsed = dispatchSchema.safeParse(input);
    if (!parsed.success || credential.backendUrl !== approvedBackendUrl || typeof credential.accessToken !== "string" ||
        !credential.accessToken || credential.accessToken.length > 16_384 || /\s/.test(credential.accessToken) || signal.aborted) throw new ProbeTransportError("LOCAL_REFUSED");
    const call = parsed.data;
    const kind = ["teams.mine", "teams.members", "teams.events", "invitations.list"].includes(call.operation) ? "query" : "mutation";
    const endpoint = `${approvedBackendUrl}/api/${kind}`;
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, 8000);
    let attempted = false;
    let applicationCode: z.infer<typeof backendCode> | undefined;
    const boundedFetch: typeof globalThis.fetch = async (url, init) => {
      if (attempted || controller.signal.aborted || url !== endpoint || init?.method !== "POST" ||
          new Headers(init.headers).get("authorization") !== `Bearer ${credential.accessToken}`) throw new ProbeTransportError("LOCAL_REFUSED");
      attempted = true;
      const response = await (dependencies.fetch ?? globalThis.fetch)(endpoint, {
        ...init, redirect: "error", credentials: "omit", cache: "no-store", signal: controller.signal,
      });
      // Do not race this fetch with a rejecting deadline: an ignored abort must keep the boundary busy until settlement.
      if (controller.signal.aborted || response.redirected || (response.url && response.url !== endpoint) ||
          ![200, 560].includes(response.status) || response.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
        void response.body?.cancel().catch(() => {}); throw new ProbeTransportError("TRANSPORT_UNAVAILABLE");
      }
      const reader = response.body?.getReader();
      if (!reader) throw new ProbeTransportError("INVALID_RESPONSE");
      const cancel = () => { void reader.cancel().catch(() => {}); };
      controller.signal.addEventListener("abort", cancel, { once: true });
      try {
        const chunks: Uint8Array[] = []; let bytes = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (controller.signal.aborted) throw new ProbeTransportError("TRANSPORT_UNAVAILABLE");
          if (done) break;
          bytes += value.byteLength;
          if (bytes > 262_144) throw new ProbeTransportError("INVALID_RESPONSE");
          chunks.push(value);
        }
        const result = envelope.safeParse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        if (!result.success || (response.status === 560 && result.data.status !== "error")) throw new ProbeTransportError("INVALID_RESPONSE");
        if (result.data.status === "error") {
          applicationCode = result.data.errorData;
          // Keep only structured data, never provider error text, stack traces or SDK log lines.
          return Response.json({ status: "error", errorMessage: "BACKEND_APPLICATION_ERROR", errorData: applicationCode }, { status: response.status });
        }
        return Response.json(result.data, { status: 200 });
      } finally { controller.signal.removeEventListener("abort", cancel); cancel(); }
    };
    let client: ConvexHttpClient | undefined;
    try {
      client = new ConvexHttpClient(approvedBackendUrl, { auth: credential.accessToken, logger: false, fetch: boundedFetch });
      // Generated public references only, no dynamic function lookup, admin auth, owner substitution or role preflight.
      switch (call.operation) {
        case "teams.mine": return await client.query(api.teams.mine, call.args satisfies FunctionArgs<typeof api.teams.mine>);
        case "teams.members": return await client.query(api.teams.members, call.args satisfies FunctionArgs<typeof api.teams.members>);
        case "teams.events": return await client.query(api.teams.events, call.args satisfies FunctionArgs<typeof api.teams.events>);
        case "invitations.list": return await client.query(api.invitations.list, call.args satisfies FunctionArgs<typeof api.invitations.list>);
        case "teams.setMember": return await client.mutation(api.teams.setMember, call.args satisfies FunctionArgs<typeof api.teams.setMember>, { skipQueue: true });
        case "teams.removeMember": return await client.mutation(api.teams.removeMember, call.args satisfies FunctionArgs<typeof api.teams.removeMember>, { skipQueue: true });
        case "invitations.inspect": return await client.mutation(api.invitations.inspect, call.args satisfies FunctionArgs<typeof api.invitations.inspect>, { skipQueue: true });
        case "invitations.revoke": return await client.mutation(api.invitations.revoke, call.args satisfies FunctionArgs<typeof api.invitations.revoke>, { skipQueue: true });
        case "invitations.accept": return await client.mutation(api.invitations.accept, call.args satisfies FunctionArgs<typeof api.invitations.accept>, { skipQueue: true });
      }
    } catch (error) {
      if (!controller.signal.aborted && applicationCode && error instanceof ConvexError && error.data === applicationCode) throw new ConvexError(applicationCode);
      if (error instanceof ProbeTransportError) throw error;
      throw new ProbeTransportError("TRANSPORT_UNAVAILABLE");
    } finally { clearTimeout(timer); signal.removeEventListener("abort", abort); controller.abort(); client?.clearAuth(); }
  };
}
