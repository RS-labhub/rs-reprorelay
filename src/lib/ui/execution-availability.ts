import { executionAvailabilitySchema, executionScopeSchema, type ExecutionAvailability, type ExecutionScope } from "../domain/execution-availability";
import { WorkerError } from "../domain/worker";

export async function readExecutionAvailability(scope: ExecutionScope, http: typeof fetch = fetch): Promise<ExecutionAvailability> {
  if (!executionScopeSchema.safeParse(scope).success) throw new WorkerError("INVALID_REQUEST");
  try {
    const response = await http(`/api/workspace/execution?${new URLSearchParams(scope)}`, { method: "GET", credentials: "same-origin", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error();
    const reader = response.body?.getReader();
    if (!reader) throw new Error();
    const chunks: Uint8Array[] = []; let size = 0;
    try {
      while (true) {
        const { value, done } = await reader.read(); if (done) break;
        size += value.byteLength; if (size > 4096) throw new Error(); chunks.push(value);
      }
    } finally { void reader.cancel().catch(() => {}); }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const parsed = executionAvailabilitySchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
    if (parsed.teamId !== scope.teamId || parsed.runId !== scope.runId) throw new Error();
    return parsed;
  } catch { throw new WorkerError("BACKEND_UNAVAILABLE"); }
}
