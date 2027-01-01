import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Role } from "../domain/permissions";
import type { PairingContext } from "../domain/worker-pairing";
import { sessionUpdateSchema, type SessionUpdate } from "../domain/session-recovery";
import { buildPlan, validateResult, type RunResult } from "../domain/plan";
import { dispatchPolicySchema, executionStageSchema, type DispatchPolicy, type ExecutionStage } from "../domain/dispatch";
import { bounded, CAPABILITY_TTL_MS, MIN_WORKER_LIFETIME_MS, PAIRING_TTL_MS, REPORT_BUDGET_MS, teamIdSchema, TOKEN_SAFETY_MS, WorkerError, workerFailureSchema, workerRunSchema, workerSecretSchema, type WorkerFailure, type WorkerRun } from "../domain/worker";

export interface WorkerTeam { id: string; name: string; role: Role }
export interface WorkerSession { subject: string; sessionId: string; accessToken: string; expiresAt: number }
export interface WorkerBackend {
  teams(token: string): Promise<WorkerTeam[]>;
  claim(token: string, teamId: string, runId?: string, workerId?: string, recordingSupported?: boolean): Promise<WorkerRun | null>;
  complete(token: string, runId: string, result: RunResult, workerId?: string): Promise<void>;
  fail(token: string, runId: string, code: WorkerFailure, workerId?: string): Promise<void>;
  video?: {
    begin(token: string, teamId: string, runId: string): Promise<string>;
    append(token: string, teamId: string, videoId: string, index: number, bytes: ArrayBuffer): Promise<void>;
    finish(token: string, teamId: string, videoId: string): Promise<void>;
  };
  session?(token: string, runId: string, update: SessionUpdate, workerId?: string): Promise<void>;
  dispatch?: {
    register(token: string, teamId: string, policy: DispatchPolicy, expiresAt: number): Promise<string>;
    heartbeat(token: string, workerId: string): Promise<void>;
    progress(token: string, workerId: string, runId: string, stage: ExecutionStage): Promise<void>;
    stop(token: string, workerId: string): Promise<void>;
  };
}
type PairState = "pending" | "approving" | "approved" | "redeemed";
interface Pair {
  requestId: string; comparison: string; expiresAt: number; proof: Buffer; state: PairState;
  runId?: string;
  dispatch?: DispatchPolicy;
  sessionId?: string; credential?: WorkerSession; teamId?: string; grantKey?: string; accessExpiresAt?: number;
}
interface Grant {
  session: WorkerSession; teamId: string; expiresAt: number; runId?: string;
  video?: { id?: string; index: number; state: "starting" | "uploading" | "busy" | "finished" | "uncertain" };
  dispatch?: DispatchPolicy; workerId?: string; claims?: number;
  sessionPhase?: "creating" | "active" | "closed" | "uncertain"; sessionBusy?: boolean;
  state: "ready" | "claiming" | "claimed" | "reporting" | "uncertain"; run?: WorkerRun;
}
export type Redemption = { status: "pending" } | { status: "approved"; capability: string; teamId: string; expiresAt: number; runId?: string; dispatch?: DispatchPolicy };
const digest = (secret: string): Buffer => createHash("sha256").update(secret).digest();

/** Server-only, per-process state. No public serializer, token files, refresh tokens, or admin credentials. */
export class WorkerBroker {
  #pairs = new Map<string, Pair>();
  #grants = new Map<string, Grant>();
  #revokedSessions = new Map<string, number>();
  #blockedUntil = 0;
  #creations: number[] = [];
  constructor(private readonly backend: WorkerBackend, private readonly now: () => number = Date.now) {}
  toJSON(): Record<string, never> { return {}; }
  clear(): void { this.#pairs.clear(); this.#grants.clear(); this.#revokedSessions.clear(); this.#blockedUntil = 0; this.#creations = []; }

  #prune(): void {
    const now = this.now();
    for (const [id, pair] of this.#pairs) if (pair.expiresAt <= now) this.#pairs.delete(id);
    for (const [key, grant] of this.#grants) if (grant.expiresAt <= now) this.#grants.delete(key);
    for (const [id, expiry] of this.#revokedSessions) if (expiry <= now) this.#revokedSessions.delete(id);
    this.#creations = this.#creations.filter((time) => time > now - 60_000);
  }
  #sessionAllowed(session: WorkerSession): void {
    this.#prune();
    if (this.#blockedUntil > this.now() || this.#revokedSessions.has(session.sessionId)) throw new WorkerError("FORBIDDEN");
  }
  #pair(id: string): Pair {
    this.#prune();
    const pair = this.#pairs.get(id);
    if (!pair) throw new WorkerError("PAIRING_UNAVAILABLE");
    return pair;
  }
  #proof(pair: Pair, proof: string): void {
    if (!workerSecretSchema.safeParse(proof).success || !timingSafeEqual(pair.proof, digest(proof))) throw new WorkerError("INVALID_CREDENTIAL");
  }
  #grant(secret: string): { key: string; grant: Grant } {
    this.#prune();
    if (!workerSecretSchema.safeParse(secret).success) throw new WorkerError("INVALID_CREDENTIAL");
    const key = digest(secret).toString("hex");
    const grant = this.#grants.get(key);
    if (!grant) throw new WorkerError("INVALID_CREDENTIAL");
    this.#sessionAllowed(grant.session);
    if (this.#grants.get(key) !== grant || grant.expiresAt <= this.now()) throw new WorkerError("INVALID_CREDENTIAL");
    return { key, grant };
  }
  #close(key: string): void {
    this.#grants.delete(key);
    for (const [id, pair] of this.#pairs) if (pair.grantKey === key) this.#pairs.delete(id);
  }

  create(proof: string, runId?: string, dispatch?: DispatchPolicy): { requestId: string; comparison: string; expiresAt: number; runId?: string; dispatch?: DispatchPolicy } {
    this.#prune();
    if (runId !== undefined && !teamIdSchema.safeParse(runId).success) throw new WorkerError("INVALID_REQUEST");
    if (dispatch !== undefined && (!dispatchPolicySchema.safeParse(dispatch).success || runId !== undefined)) throw new WorkerError("INVALID_REQUEST");
    if (!workerSecretSchema.safeParse(proof).success) throw new WorkerError("INVALID_CREDENTIAL");
    if (this.#blockedUntil > this.now() || this.#creations.length >= 10 || this.#pairs.size >= 32 || this.#grants.size >= 32) throw new WorkerError("RATE_LIMITED");
    this.#creations.push(this.now());
    const requestId = randomBytes(16).toString("base64url");
    const comparison = randomBytes(4).toString("hex").toUpperCase().match(/.{4}/g)!.join("-");
    const expiresAt = this.now() + PAIRING_TTL_MS;
    const scope = { ...(runId === undefined ? {} : { runId }), ...(dispatch ? { dispatch: dispatchPolicySchema.parse(dispatch) } : {}) };
    this.#pairs.set(requestId, { requestId, comparison, expiresAt, proof: digest(proof), state: "pending", ...scope });
    return { requestId, comparison, expiresAt, ...scope };
  }

  async context(id: string, session: WorkerSession): Promise<Omit<PairingContext, "executionEnabled">> {
    this.#sessionAllowed(session);
    const pair = this.#pair(id);
    if (pair.sessionId && pair.sessionId !== session.sessionId) throw new WorkerError("FORBIDDEN");
    let teams: WorkerTeam[];
    try { teams = await bounded(this.backend.teams(session.accessToken), REPORT_BUDGET_MS, "BACKEND_UNAVAILABLE"); }
    catch { throw new WorkerError("BACKEND_UNAVAILABLE"); }
    if (this.#pair(id) !== pair || (pair.sessionId && pair.sessionId !== session.sessionId)) throw new WorkerError("PAIRING_UNAVAILABLE");
    this.#sessionAllowed(session);
    return { requestId: id, comparison: pair.comparison, expiresAt: pair.expiresAt, state: pair.state, teams, teamId: pair.teamId ?? null, accessExpiresAt: pair.accessExpiresAt ?? null, ...(pair.runId === undefined ? {} : { runId: pair.runId }), ...(pair.dispatch ? { dispatch: { ...pair.dispatch } } : {}) };
  }

  async approve(id: string, comparison: string, teamId: string, session: WorkerSession): Promise<void> {
    this.#sessionAllowed(session);
    const pair = this.#pair(id);
    if (pair.state !== "pending") throw new WorkerError("INVALID_STATE");
    if (comparison !== pair.comparison) throw new WorkerError("INVALID_REQUEST");
    const expiresAt = Math.min(this.now() + CAPABILITY_TTL_MS, session.expiresAt - TOKEN_SAFETY_MS);
    if (!Number.isFinite(expiresAt) || expiresAt - this.now() < MIN_WORKER_LIFETIME_MS) throw new WorkerError("REAUTH_REQUIRED");
    // Reserve before any await. Sign-out/cancel can remove this in-flight request.
    pair.state = "approving";
    pair.sessionId = session.sessionId;
    try {
      const teams = await bounded(this.backend.teams(session.accessToken), REPORT_BUDGET_MS, "BACKEND_UNAVAILABLE");
      if (!teams.some((team) => team.id === teamId && ["developer", "admin", "owner"].includes(team.role))) throw new WorkerError("FORBIDDEN");
      if (this.#pair(id) !== pair || pair.state !== "approving") throw new WorkerError("PAIRING_UNAVAILABLE");
      this.#sessionAllowed(session);
      if (expiresAt - this.now() < MIN_WORKER_LIFETIME_MS) throw new WorkerError("REAUTH_REQUIRED");
      pair.credential = session;
      pair.teamId = teamId;
      pair.accessExpiresAt = expiresAt;
      pair.state = "approved";
    } catch (error) {
      if (this.#pairs.get(id) === pair) { pair.state = "pending"; pair.sessionId = undefined; }
      throw error instanceof WorkerError ? error : new WorkerError("BACKEND_UNAVAILABLE");
    }
  }

  redeem(id: string, proof: string): Redemption {
    const pair = this.#pair(id);
    this.#proof(pair, proof);
    if (pair.state === "pending" || pair.state === "approving") return { status: "pending" };
    if (pair.state !== "approved" || !pair.credential || !pair.teamId || !pair.accessExpiresAt) throw new WorkerError("PAIRING_UNAVAILABLE");
    const session = pair.credential;
    this.#sessionAllowed(session);
    const expiresAt = Math.min(pair.accessExpiresAt, session.expiresAt - TOKEN_SAFETY_MS);
    if (expiresAt - this.now() < MIN_WORKER_LIFETIME_MS) { this.#pairs.delete(id); throw new WorkerError("REAUTH_REQUIRED"); }
    const capability = randomBytes(32).toString("base64url");
    const key = digest(capability).toString("hex");
    const scope = { ...(pair.runId === undefined ? {} : { runId: pair.runId }), ...(pair.dispatch ? { dispatch: { ...pair.dispatch } } : {}) };
    this.#grants.set(key, { session, teamId: pair.teamId, expiresAt, state: "ready", ...scope });
    pair.state = "redeemed";
    pair.credential = undefined;
    pair.grantKey = key;
    pair.expiresAt = expiresAt;
    return { status: "approved", capability, teamId: pair.teamId, expiresAt, ...scope };
  }

  cancel(id: string, proof: string): void {
    const pair = this.#pair(id);
    this.#proof(pair, proof);
    if (pair.grantKey) this.#close(pair.grantKey);
    this.#pairs.delete(id);
  }
  revoke(secret: string): void { this.#close(this.#grant(secret).key); }
  revokeForSession(id: string, sessionId: string): void {
    const pair = this.#pair(id);
    if (pair.sessionId !== sessionId) throw new WorkerError("FORBIDDEN");
    if (pair.grantKey) this.#close(pair.grantKey);
    this.#pairs.delete(id);
  }
  revokeSession(sessionId: string): void {
    this.#prune();
    // Tombstones also stop a request that passed AuthKit just before sign-out but has not begun approval yet.
    // Keep the entire pairing + capability window without retaining tokens or allocating unbounded session state.
    const until = this.now() + PAIRING_TTL_MS + CAPABILITY_TTL_MS;
    if (this.#revokedSessions.size >= 256 && !this.#revokedSessions.has(sessionId)) {
      this.#pairs.clear();
      this.#grants.clear();
      this.#blockedUntil = until;
    } else this.#revokedSessions.set(sessionId, until);
    for (const [id, pair] of this.#pairs) if (pair.sessionId === sessionId) this.#pairs.delete(id);
    for (const [key, grant] of this.#grants) if (grant.session.sessionId === sessionId) this.#grants.delete(key);
  }

  async claim(secret: string, recordingSupported = false): Promise<WorkerRun | null> {
    const { key, grant } = this.#grant(secret);
    if (grant.state !== "ready") throw new WorkerError("INVALID_STATE");
    if (recordingSupported && (grant.dispatch || !grant.runId || !this.backend.video)) throw new WorkerError("INVALID_REQUEST");
    if (recordingSupported && grant.expiresAt - this.now() < MIN_WORKER_LIFETIME_MS + 60_000) throw new WorkerError("REAUTH_REQUIRED");
    if (grant.dispatch && (!grant.workerId || (grant.claims ?? 0) >= grant.dispatch.maxRuns)) throw new WorkerError("INVALID_STATE");
    if (grant.expiresAt - this.now() < MIN_WORKER_LIFETIME_MS) throw new WorkerError("REAUTH_REQUIRED");
    grant.state = "claiming";
    try {
      const claim = recordingSupported ? this.backend.claim(grant.session.accessToken, grant.teamId, grant.runId, undefined, true) : grant.workerId ? this.backend.claim(grant.session.accessToken, grant.teamId, undefined, grant.workerId) : grant.runId === undefined ? this.backend.claim(grant.session.accessToken, grant.teamId) : this.backend.claim(grant.session.accessToken, grant.teamId, grant.runId);
      const value = await bounded(claim, REPORT_BUDGET_MS, "RECONCILE_REQUIRED");
      if (this.#grants.get(key) !== grant || grant.expiresAt <= this.now() || grant.state !== "claiming") throw new WorkerError("RECONCILE_REQUIRED");
      if (!value) { if (grant.dispatch) grant.state = "ready"; else this.#close(key); return null; }
      const run = workerRunSchema.parse(value);
      if (run.recordVideo && !recordingSupported) throw new WorkerError("RECONCILE_REQUIRED");
      if (grant.runId !== undefined && run.id !== grant.runId) throw new WorkerError("RECONCILE_REQUIRED");
      run.plan = buildPlan(run.plan);
      if (Math.min(run.leaseUntil, grant.expiresAt) - this.now() < MIN_WORKER_LIFETIME_MS - REPORT_BUDGET_MS + (run.recordVideo ? 60_000 : 0)) throw new WorkerError("RECONCILE_REQUIRED");
      grant.run = run;
      grant.sessionPhase = undefined;
      grant.claims = (grant.claims ?? 0) + 1;
      grant.state = "claimed";
      return run;
    } catch {
      // A claim may have succeeded remotely. Never issue another claim or browser operation.
      grant.state = "uncertain";
      throw new WorkerError("RECONCILE_REQUIRED");
    }
  }

  async complete(secret: string, input: RunResult): Promise<void> {
    const { key, grant } = this.#grant(secret);
    if (grant.state !== "claimed" || !grant.run) throw new WorkerError("INVALID_STATE");
    if (grant.sessionBusy || (grant.sessionPhase && grant.sessionPhase !== "closed")) throw new WorkerError("RECONCILE_REQUIRED");
    let result: RunResult;
    try { result = validateResult(grant.run.plan, input); } catch { throw new WorkerError("INVALID_REQUEST"); }
    if (grant.run.leaseUntil <= this.now()) throw new WorkerError("RECONCILE_REQUIRED");
    if (grant.dispatch) grant.state = "reporting"; else this.#close(key);
    try {
      await bounded(grant.workerId ? this.backend.complete(grant.session.accessToken, grant.run.id, result, grant.workerId) : this.backend.complete(grant.session.accessToken, grant.run.id, result), REPORT_BUDGET_MS, "RECONCILE_REQUIRED");
      if (grant.dispatch) {
        if (this.#grants.get(key) !== grant || grant.expiresAt <= this.now() || grant.state !== "reporting") throw new WorkerError("RECONCILE_REQUIRED");
        grant.run = undefined; grant.sessionPhase = undefined; grant.state = "ready";
      }
    }
    catch { grant.state = "uncertain"; throw new WorkerError("RECONCILE_REQUIRED"); }
  }

  async fail(secret: string, code: WorkerFailure): Promise<void> {
    const { key, grant } = this.#grant(secret);
    if (grant.state !== "claimed" || !grant.run) throw new WorkerError("INVALID_STATE");
    if (!workerFailureSchema.safeParse(code).success) throw new WorkerError("INVALID_REQUEST");
    if (grant.run.leaseUntil <= this.now()) throw new WorkerError("RECONCILE_REQUIRED");
    this.#close(key);
    try { await bounded(grant.workerId ? this.backend.fail(grant.session.accessToken, grant.run.id, code, grant.workerId) : this.backend.fail(grant.session.accessToken, grant.run.id, code), REPORT_BUDGET_MS, "RECONCILE_REQUIRED"); }
    catch { throw new WorkerError("RECONCILE_REQUIRED"); }
  }

  async session(secret: string, input: SessionUpdate): Promise<void> {
    const { grant } = this.#grant(secret);
    const parsed = sessionUpdateSchema.safeParse(input);
    if (!parsed.success) throw new WorkerError("INVALID_REQUEST");
    const update = parsed.data;
    if (grant.state !== "claimed" || !grant.run || !this.backend.session || grant.sessionBusy) throw new WorkerError("INVALID_STATE");
    if (update.phase === "creating" && (grant.sessionPhase || grant.run.leaseUntil <= this.now())) throw new WorkerError("INVALID_STATE");
    if (update.phase === "created" && grant.sessionPhase !== "creating") throw new WorkerError("INVALID_STATE");
    if (update.phase === "closed" && (!grant.sessionPhase || grant.sessionPhase === "closed")) throw new WorkerError("INVALID_STATE");
    grant.sessionBusy = true;
    grant.sessionPhase = "uncertain";
    try {
      await bounded(this.backend.session(grant.session.accessToken, grant.run.id, update, grant.workerId), REPORT_BUDGET_MS, "RECONCILE_REQUIRED");
      this.#grant(secret);
      grant.sessionPhase = update.phase === "created" ? "active" : update.phase;
    } catch { throw new WorkerError("RECONCILE_REQUIRED"); }
    finally { grant.sessionBusy = false; }
  }

  async videoOperation(secret: string, operation: "begin" | "append" | "finish", bytes?: ArrayBuffer): Promise<void> {
    const { grant } = this.#grant(secret);
    if (grant.state !== "claimed" || !grant.run?.recordVideo || !grant.runId || grant.dispatch || !this.backend.video || grant.run.leaseUntil <= this.now()) throw new WorkerError("INVALID_STATE");
    if (grant.sessionBusy || grant.sessionPhase && grant.sessionPhase !== "closed") throw new WorkerError("INVALID_STATE");
    const backend = this.backend.video;
    if (operation === "begin") {
      if (grant.video) throw new WorkerError("INVALID_STATE");
      grant.video = { index: 0, state: "starting" };
    } else if (!grant.video?.id || grant.video.state !== "uploading") throw new WorkerError("INVALID_STATE");
    const video = grant.video!;
    video.state = "busy";
    try {
      if (operation === "begin") {
        const id = await bounded(backend.begin(grant.session.accessToken, grant.teamId, grant.run.id), REPORT_BUDGET_MS, "RECONCILE_REQUIRED");
        if (!teamIdSchema.safeParse(id).success) throw new WorkerError("RECONCILE_REQUIRED");
        video.id = id;
      } else if (operation === "append") {
        if (!bytes || !bytes.byteLength || bytes.byteLength > 512 * 1024 || video.index >= 50) throw new WorkerError("INVALID_REQUEST");
        await bounded(backend.append(grant.session.accessToken, grant.teamId, video.id!, video.index, bytes), REPORT_BUDGET_MS, "RECONCILE_REQUIRED");
        video.index++;
      } else await bounded(backend.finish(grant.session.accessToken, grant.teamId, video.id!), REPORT_BUDGET_MS, "RECONCILE_REQUIRED");
      this.#grant(secret);
      video.state = operation === "finish" ? "finished" : "uploading";
    } catch { video.state = "uncertain"; throw new WorkerError("RECONCILE_REQUIRED"); }
  }

  async startDispatch(secret: string): Promise<void> {
    const { grant } = this.#grant(secret);
    if (!grant.dispatch || !this.backend.dispatch || grant.state !== "ready" || grant.workerId) throw new WorkerError("INVALID_STATE");
    grant.state = "uncertain";
    try {
      const workerId = await bounded(this.backend.dispatch.register(grant.session.accessToken, grant.teamId, grant.dispatch, grant.expiresAt), REPORT_BUDGET_MS, "RECONCILE_REQUIRED");
      if (!teamIdSchema.safeParse(workerId).success) throw new WorkerError("RECONCILE_REQUIRED");
      this.#grant(secret);
      grant.workerId = workerId; grant.claims = 0; grant.state = "ready";
    } catch { throw new WorkerError("RECONCILE_REQUIRED"); }
  }

  async heartbeat(secret: string): Promise<void> {
    const { grant } = this.#grant(secret);
    if (!grant.workerId || !this.backend.dispatch || !["ready", "claimed", "claiming", "reporting"].includes(grant.state)) throw new WorkerError("INVALID_STATE");
    try { await bounded(this.backend.dispatch.heartbeat(grant.session.accessToken, grant.workerId), REPORT_BUDGET_MS, "RECONCILE_REQUIRED"); }
    catch { grant.state = "uncertain"; throw new WorkerError("RECONCILE_REQUIRED"); }
  }

  async progress(secret: string, stage: ExecutionStage): Promise<void> {
    const { grant } = this.#grant(secret);
    if (!grant.workerId || !grant.run || !this.backend.dispatch || grant.state !== "claimed" || !executionStageSchema.safeParse(stage).success || stage === "claimed") throw new WorkerError("INVALID_STATE");
    try { await bounded(this.backend.dispatch.progress(grant.session.accessToken, grant.workerId, grant.run.id, stage), REPORT_BUDGET_MS, "RECONCILE_REQUIRED"); }
    catch { grant.state = "uncertain"; throw new WorkerError("RECONCILE_REQUIRED"); }
  }

  async stopDispatch(secret: string): Promise<void> {
    const { grant } = this.#grant(secret);
    if (!grant.workerId || !this.backend.dispatch) throw new WorkerError("INVALID_STATE");
    grant.state = "uncertain";
    try { await bounded(this.backend.dispatch.stop(grant.session.accessToken, grant.workerId), REPORT_BUDGET_MS, "RECONCILE_REQUIRED"); }
    catch { throw new WorkerError("RECONCILE_REQUIRED"); }
  }
}
