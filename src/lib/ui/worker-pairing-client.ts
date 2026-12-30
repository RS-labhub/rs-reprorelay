import { z } from "zod";
import { pairingContextSchema, type PairingContext } from "../domain/worker-pairing";
import { WorkerError, workerErrorCodes, workerIdSchema, teamIdSchema } from "../domain/worker";
import { comparisonSchema } from "../domain/worker-pairing";

const okSchema = z.object({ ok: z.literal(true) }).strict();
const errorSchema = z.object({ error: z.enum(workerErrorCodes) }).strict();

/** Browser-only, fixed same-origin endpoints. No capability/proof transport or automatic retries. */
async function send(action: "pairing" | "approve" | "revoke", body: Record<string, string>, http: typeof fetch): Promise<unknown> {
  try {
    const read = action === "pairing";
    const response = await http(`/api/workspace/worker/${action}${read ? `?requestId=${encodeURIComponent(body.requestId)}` : ""}`, {
      method: read ? "GET" : "POST", credentials: "same-origin", redirect: "error", cache: "no-store",
      headers: read ? {} : { "Content-Type": "application/json" },
      ...(read ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(20_000),
    });
    const reader = response.body?.getReader();
    if (!reader) throw new Error();
    const decoder = new TextDecoder();
    let size = 0;
    let text = "";
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 65_536) throw new Error();
        text += decoder.decode(value, { stream: true });
      }
      text += decoder.decode();
    } finally { void reader.cancel().catch(() => {}); }
    const value: unknown = JSON.parse(text);
    if (!response.ok) {
      const parsed = errorSchema.safeParse(value);
      throw new WorkerError(parsed.success ? parsed.data.error : read ? "BACKEND_UNAVAILABLE" : "RECONCILE_REQUIRED");
    }
    return value;
  } catch (error) {
    throw error instanceof WorkerError ? error : new WorkerError(action === "pairing" ? "BACKEND_UNAVAILABLE" : "RECONCILE_REQUIRED");
  }
}

export async function readPairing(requestId: string, http: typeof fetch = fetch): Promise<PairingContext> {
  if (!workerIdSchema.safeParse(requestId).success) throw new WorkerError("INVALID_REQUEST");
  const parsed = pairingContextSchema.safeParse(await send("pairing", { requestId }, http));
  if (!parsed.success || parsed.data.requestId !== requestId) throw new WorkerError("BACKEND_UNAVAILABLE");
  return parsed.data;
}

export async function approvePairing(input: { requestId: string; comparison: string; teamId: string }, http: typeof fetch = fetch): Promise<void> {
  if (!workerIdSchema.safeParse(input.requestId).success || !comparisonSchema.safeParse(input.comparison).success || !teamIdSchema.safeParse(input.teamId).success) throw new WorkerError("INVALID_REQUEST");
  const { requestId, comparison, teamId } = input;
  if (!okSchema.safeParse(await send("approve", { requestId, comparison, teamId }, http)).success) throw new WorkerError("RECONCILE_REQUIRED");
}

export async function revokePairing(requestId: string, http: typeof fetch = fetch): Promise<void> {
  if (!workerIdSchema.safeParse(requestId).success) throw new WorkerError("INVALID_REQUEST");
  if (!okSchema.safeParse(await send("revoke", { requestId }, http)).success) throw new WorkerError("RECONCILE_REQUIRED");
}
