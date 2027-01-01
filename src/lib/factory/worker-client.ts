import { randomBytes } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { z } from "zod";
import type { RunResult } from "../domain/plan";
import { validateReplayWebm, VIDEO_CHUNK_BYTES } from "../domain/replay-video";
import { sessionUpdateSchema, type SessionUpdate } from "../domain/session-recovery";
import { dispatchPolicySchema, type DispatchPolicy, type ExecutionStage } from "../domain/dispatch";
import { CAPABILITY_TTL_MS, localWorkerOrigin, MIN_WORKER_LIFETIME_MS, PAIRING_TTL_MS, REPORT_BUDGET_MS, teamIdSchema, WorkerError, workerErrorCodes, workerIdSchema, workerRunSchema, workerSecretSchema, type WorkerFailure, type WorkerRun } from "../domain/worker";

const pairSchema = z.object({ requestId: workerIdSchema, comparison: z.string().regex(/^[A-F0-9]{4}-[A-F0-9]{4}$/), expiresAt: z.number().finite(), runId: teamIdSchema.optional(), dispatch: dispatchPolicySchema.optional() }).strict();
const redemptionSchema = z.discriminatedUnion("status", [z.object({ status: z.literal("pending") }).strict(), z.object({ status: z.literal("approved"), capability: workerSecretSchema, teamId: teamIdSchema, expiresAt: z.number().finite(), runId: teamIdSchema.optional(), dispatch: dispatchPolicySchema.optional() }).strict()]);
const acknowledgmentSchema = z.object({ ok: z.literal(true) }).strict();
export interface PairingNotice { comparison: string; approvalUrl: string; expiresAt: number; runId?: string; dispatch?: DispatchPolicy }

/** Node/CLI only. Proofs never enter URLs, stdout, environment variables, files, or child-process arguments. */
export class LocalWorkerClient {
  #origin: string;
  #capability?: string;
  #expiresAt = 0;
  #attemptedPair = false;
  #runId?: string;
  #dispatch?: DispatchPolicy;
  constructor(origin: string | undefined, private readonly http: typeof fetch = fetch, private readonly recordingEnabled = false) { this.#origin = localWorkerOrigin(origin); }
  toJSON(): Record<string, never> { return {}; }

  async #post(action: string, secret: string, body: unknown, signal?: AbortSignal): Promise<{ status: number; value: unknown }> {
    let response: Response;
    try {
      response = await this.http(`${this.#origin}/api/worker/${action}`, {
        method: "POST", redirect: "error", credentials: "omit", cache: "no-store",
        headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
        signal: AbortSignal.any([AbortSignal.timeout(REPORT_BUDGET_MS + 2000), ...(signal ? [signal] : [])]),
      });
    } catch { throw new WorkerError("RECONCILE_REQUIRED"); }
    let value: unknown;
    try {
      // Successful broker responses contain only bounded plans and pairing metadata.
      const reader = response.body?.getReader();
      if (!reader) throw new Error();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const { value: chunk, done } = await reader.read();
          if (done) break;
          size += chunk.byteLength;
          if (size > 65_536) throw new Error();
          chunks.push(chunk);
        }
        value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } finally { void reader.cancel().catch(() => {}); }
    } catch { throw new WorkerError(response.ok ? "INVALID_REQUEST" : "BACKEND_UNAVAILABLE"); }
    if (!response.ok) {
      const parsed = z.object({ error: z.enum(workerErrorCodes) }).safeParse(value);
      throw new WorkerError(parsed.success ? parsed.data.error : "BACKEND_UNAVAILABLE");
    }
    return { status: response.status, value };
  }

  async pair(notify: (notice: PairingNotice) => void, signal?: AbortSignal, runId?: string, dispatch?: DispatchPolicy): Promise<{ teamId: string; expiresAt: number; runId?: string; dispatch?: DispatchPolicy }> {
    if (this.#attemptedPair) throw new WorkerError("INVALID_STATE");
    if (this.recordingEnabled && (!runId || dispatch)) throw new WorkerError("INVALID_REQUEST");
    if (runId !== undefined && !teamIdSchema.safeParse(runId).success) throw new WorkerError("INVALID_REQUEST");
    if (dispatch !== undefined && (!dispatchPolicySchema.safeParse(dispatch).success || runId !== undefined)) throw new WorkerError("INVALID_REQUEST");
    this.#attemptedPair = true;
    this.#runId = runId;
    this.#dispatch = dispatch ? dispatchPolicySchema.parse(dispatch) : undefined;
    const proof = randomBytes(32).toString("base64url");
    let requestId: string | undefined;
    try {
      const scope = { ...(runId === undefined ? {} : { runId }), ...(this.#dispatch ? { dispatch: this.#dispatch } : {}) };
      const created = await this.#post("pair", proof, scope, signal);
      const parsed = pairSchema.safeParse(created.value);
      if (!parsed.success || parsed.data.runId !== runId || parsed.data.dispatch?.maxRuns !== this.#dispatch?.maxRuns || parsed.data.expiresAt <= Date.now() || parsed.data.expiresAt > Date.now() + PAIRING_TTL_MS + 1000) throw new WorkerError("INVALID_REQUEST");
      const pair = parsed.data;
      requestId = pair.requestId;
      notify({ comparison: pair.comparison, expiresAt: pair.expiresAt, approvalUrl: `${this.#origin}/app?workerRequestId=${pair.requestId}`, ...scope });
      const deadline = AbortSignal.any([AbortSignal.timeout(Math.max(1, pair.expiresAt - Date.now())), ...(signal ? [signal] : [])]);
      while (!deadline.aborted) {
        const response = await this.#post("redeem", proof, { requestId }, deadline);
        const redeemed = redemptionSchema.safeParse(response.value);
        if (!redeemed.success || (redeemed.data.status === "approved" && (redeemed.data.runId !== runId || redeemed.data.dispatch?.maxRuns !== this.#dispatch?.maxRuns))) throw new WorkerError("INVALID_REQUEST");
        if (redeemed.data.status === "approved") {
          const { capability, expiresAt, teamId } = redeemed.data;
          if (response.status !== 200 || expiresAt - Date.now() < MIN_WORKER_LIFETIME_MS || expiresAt > Date.now() + CAPABILITY_TTL_MS + 1000) throw new WorkerError("REAUTH_REQUIRED");
          this.#capability = capability;
          this.#expiresAt = expiresAt;
          return { teamId, expiresAt, ...scope };
        }
        if (response.status !== 202) throw new WorkerError("INVALID_REQUEST");
        // Only explicit pending responses are polled, never network errors or claims.
        await wait(1000, undefined, { signal: deadline });
      }
      throw new WorkerError("PAIRING_UNAVAILABLE");
    } catch (error) {
      if (requestId) { try { await this.#post("cancel", proof, { requestId }); } catch { /* TTL is the backstop. No retries. */ } }
      throw error instanceof WorkerError ? error : new WorkerError("PAIRING_UNAVAILABLE");
    }
  }

  #credential(): string {
    if (!this.#capability || this.#expiresAt <= Date.now()) throw new WorkerError("INVALID_CREDENTIAL");
    return this.#capability;
  }
  async #acknowledge(action: string, body: unknown): Promise<void> {
    const { status, value } = await this.#post(action, this.#credential(), body);
    if (status !== 200 || !acknowledgmentSchema.safeParse(value).success) throw new WorkerError("RECONCILE_REQUIRED");
  }
  async claim(): Promise<WorkerRun | null> {
    if (this.#expiresAt - Date.now() < MIN_WORKER_LIFETIME_MS) throw new WorkerError("REAUTH_REQUIRED");
    const { value } = await this.#post("claim", this.#credential(), this.recordingEnabled ? { recordVideo: true } : {});
    const parsed = z.object({ run: workerRunSchema.nullable() }).strict().safeParse(value);
    if (!parsed.success || (parsed.data.run && this.#runId !== undefined && parsed.data.run.id !== this.#runId)) throw new WorkerError("RECONCILE_REQUIRED");
    return parsed.data.run;
  }
  async uploadVideo(bytes: ArrayBuffer): Promise<void> {
    if (!this.recordingEnabled || !this.#runId) throw new WorkerError("DISABLED");
    const signal = AbortSignal.timeout(60_000);
    validateReplayWebm(bytes);
    await this.#post("video-begin", this.#credential(), {}, signal);
    for (let offset = 0; offset < bytes.byteLength; offset += VIDEO_CHUNK_BYTES) {
      signal.throwIfAborted();
      // A lost reply stops the sequence. No duplicate chunk, new upload or replay is attempted.
      let response: Response;
      try {
        response = await this.http(`${this.#origin}/api/worker/video-chunk`, { method: "POST", redirect: "error", credentials: "omit", cache: "no-store", headers: { Authorization: `Bearer ${this.#credential()}`, "Content-Type": "application/octet-stream" }, body: bytes.slice(offset, offset + VIDEO_CHUNK_BYTES), signal: AbortSignal.any([signal, AbortSignal.timeout(REPORT_BUDGET_MS + 2000)]) });
        if (!response.ok || response.headers.get("content-type")?.split(";")[0] !== "application/json") throw new Error();
        await response.body?.cancel();
      } catch { throw new WorkerError("RECONCILE_REQUIRED"); }
    }
    await this.#post("video-finish", this.#credential(), {}, signal);
  }
  async complete(result: RunResult): Promise<void> { await this.#acknowledge("complete", { result }); }
  async fail(failureCode: WorkerFailure): Promise<void> { await this.#acknowledge("fail", { failureCode }); }
  async session(update: SessionUpdate): Promise<void> { await this.#acknowledge("session", { update: sessionUpdateSchema.parse(update) }); }
  async startDispatch(): Promise<void> { await this.#acknowledge("dispatch", {}); }
  async heartbeat(): Promise<void> { await this.#acknowledge("heartbeat", {}); }
  async progress(stage: ExecutionStage): Promise<void> {
    try { await this.#acknowledge("progress", { stage }); }
    catch { throw new WorkerError("RECONCILE_REQUIRED"); }
  }
  async revoke(): Promise<void> {
    const capability = this.#capability;
    this.#capability = undefined;
    if (capability) {
      if (this.#dispatch) { try { await this.#post("stop", capability, {}); } catch { /* Stale heartbeat is the availability backstop, never a run release. */ } }
      try { await this.#post("revoke", capability, {}); } catch { /* Closed/expired grants require no retry. */ }
    }
  }
}
