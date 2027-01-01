import { observationResponseSchema, observationScopeSchema, validateObservationSource, bindRecordedObservation, type ObservationScope } from "../domain/recorded-observation";
import type { RecordedRunInput } from "../domain/workflow-contracts";

export interface ObservationSession { subject: string; sessionId: string; expiresAt: number; accessToken: string }
export interface ObservationDependencies {
  session(): Promise<ObservationSession | null>;
  read(session: ObservationSession, scope: ObservationScope, signal: AbortSignal): Promise<{ record: unknown; view: unknown; member: unknown }>;
  summarize(input: RecordedRunInput, signal: AbortSignal): Promise<unknown>;
}
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", Vary: "Cookie" };
const unavailable = (status = 503) => Response.json({ state: "unavailable" }, { status, headers });

/** Read-only and request-scoped. Aborted or late work has no path to a write, notification or browser. */
export async function handleObservationRequest(request: Request, dependencies: ObservationDependencies, timeoutMs = 8_000): Promise<Response> {
  const url = new URL(request.url);
  if (request.method !== "GET" || url.search.length > 200 || [...url.searchParams.keys()].some(key => !["teamId", "runId"].includes(key)) || ["teamId", "runId"].some(key => url.searchParams.getAll(key).length !== 1) || request.headers.get("sec-fetch-site") === "cross-site") return unavailable(400);
  const scope = observationScopeSchema.safeParse(Object.fromEntries(url.searchParams));
  if (!scope.success) return unavailable(400);
  const controller = new AbortController();
  const abort = () => controller.abort();
  request.signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, timeoutMs);
  if (request.signal.aborted) abort();
  const guard = () => { if (controller.signal.aborted) throw new Error(); };
  const process = async () => {
    guard();
    const session = await dependencies.session(); guard();
    if (!session || session.expiresAt <= Date.now()) return unavailable(401);
    const source = validateObservationSource(scope.data, session.subject, await dependencies.read(session, scope.data, controller.signal)); guard();
    // Keep an independent frozen copy so a workflow cannot rewrite its own comparison baseline.
    const input = structuredClone(source.input);
    const output = await dependencies.summarize(structuredClone(input), controller.signal); guard();
    const summary = bindRecordedObservation(input, output);
    const currentSession = await dependencies.session(); guard();
    if (!currentSession || currentSession.subject !== session.subject || currentSession.sessionId !== session.sessionId || currentSession.expiresAt <= Date.now()) throw new Error();
    const current = validateObservationSource(scope.data, session.subject, await dependencies.read(currentSession, scope.data, controller.signal)); guard();
    if (current.snapshot !== source.snapshot) throw new Error();
    return Response.json(observationResponseSchema.parse({ state: "ready", ...scope.data, membershipId: source.member._id, source: source.source, recordSource: source.recordSource, summary }), { headers });
  };
  let rejectAbort: (() => void) | undefined;
  try {
    return await Promise.race([process(), new Promise<never>((_, reject) => {
      rejectAbort = () => reject(new Error());
      controller.signal.addEventListener("abort", rejectAbort, { once: true });
      if (controller.signal.aborted) rejectAbort();
    })]);
  } catch { return unavailable(); }
  finally {
    clearTimeout(timer); request.signal.removeEventListener("abort", abort);
    if (rejectAbort) controller.signal.removeEventListener("abort", rejectAbort);
    controller.abort();
  }
}
