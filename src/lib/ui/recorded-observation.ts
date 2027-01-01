import { observationResponseSchema, observationScopeSchema, observationSnapshot, observationRecordSnapshot, observationViewSchema, bindRecordedObservation, type ObservationResponse } from "../domain/recorded-observation";
import { recordedRunInputSchema } from "../domain/workflow-contracts";

/** A response is usable only alongside the exact currently subscribed Convex view. */
export function validateObservationResponse(view: unknown, recordSource: string, output: unknown): ObservationResponse {
  const source = observationViewSchema.parse(view);
  const response = observationResponseSchema.parse(output);
  if (response.teamId !== source.teamId || response.runId !== source.runId || response.source !== observationSnapshot(source) || response.recordSource !== recordSource || observationRecordSnapshot(JSON.parse(recordSource)) !== recordSource) throw new Error();
  const input = recordedRunInputSchema.parse(source.status === "completed" ? { version: 1, status: source.status, plan: source.plan, result: { assertions: source.observation.assertions } } : { version: 1, status: source.status, plan: source.plan, failureCode: source.observation.kind });
  bindRecordedObservation(input, response.summary);
  return response;
}

export async function readRecordedObservation(scope: { teamId: string; runId: string }, signal: AbortSignal, http: typeof fetch = fetch, timeoutMs = 10_000): Promise<unknown> {
  observationScopeSchema.parse(scope);
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, timeoutMs);
  if (signal.aborted) abort();
  let rejectAbort: (() => void) | undefined;
  try {
    const read = async () => {
      if (controller.signal.aborted) throw new Error();
      const response = await http(`/api/workspace/observation?${new URLSearchParams(scope)}`, { credentials: "same-origin", cache: "no-store", redirect: "error", signal: controller.signal });
      if (!response.ok || controller.signal.aborted) throw new Error();
      const reader = response.body?.getReader(); if (!reader) throw new Error();
      const chunks: Uint8Array[] = []; let size = 0;
      const cancel = () => { void reader.cancel().catch(() => {}); };
      controller.signal.addEventListener("abort", cancel, { once: true });
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (controller.signal.aborted) throw new Error();
          if (done) break;
          size += value.byteLength; if (size > 64_000) throw new Error(); chunks.push(value);
        }
      } finally { controller.signal.removeEventListener("abort", cancel); cancel(); }
      const bytes = new Uint8Array(size); let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    };
    return await Promise.race([read(), new Promise<never>((_, reject) => {
      rejectAbort = () => reject(new Error());
      controller.signal.addEventListener("abort", rejectAbort, { once: true });
      if (controller.signal.aborted) rejectAbort();
    })]);
  } finally {
    clearTimeout(timer); signal.removeEventListener("abort", abort);
    if (rejectAbort) controller.signal.removeEventListener("abort", rejectAbort);
    controller.abort();
  }
}
