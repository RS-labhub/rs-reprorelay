// Server/operator boundary only, deliberately not imported by an application route or component.
import { ConvexError } from "convex/values";
import { z } from "zod";

const actor = z.enum(["A", "B"]);
const team = z.enum(["X", "Y"]);
const role = z.enum(["owner", "admin", "developer", "viewer"]);
const identifier = z.string().min(1).max(160).regex(/^[a-zA-Z0-9_-]+$/);
const alias = z.string().min(1).max(48).regex(/^[a-zA-Z0-9-]+$/);
const permission = z.enum(["R", "D", "S", "C"]);
const callSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("teams.mine") }).strict(),
  z.object({ operation: z.literal("teams.members"), team }).strict(),
  z.object({ operation: z.literal("teams.events"), team }).strict(),
  z.object({ operation: z.literal("invitations.list"), team }).strict(),
  z.object({ operation: z.literal("teams.setMember"), team, member: actor, role }).strict(),
  z.object({ operation: z.literal("teams.removeMember"), team, member: actor }).strict(),
  z.object({ operation: z.literal("invitations.inspect"), invitation: alias }).strict(),
  z.object({ operation: z.literal("invitations.revoke"), invitation: alias }).strict(),
  z.object({ operation: z.literal("invitations.accept"), invitation: alias, review: z.object({ teamName: z.string().min(1).max(80), role: z.literal("viewer"), expiresAt: z.number().finite().positive() }).strict() }).strict(),
]);
const expected = z.enum(["success", "FORBIDDEN", "UNAUTHENTICATED", "INVITATION_UNAVAILABLE", "ALREADY_MEMBER", "LAST_OWNER"]);
const manifestSchema = z.object({
  revision: alias,
  origin: z.string().max(100),
  backendUrl: z.string().max(200),
  expiresAt: z.number().finite(),
  actors: z.object({ A: identifier, B: identifier }).strict(),
  teams: z.object({ X: identifier, Y: identifier }).strict(),
  invitations: z.record(alias, z.object({ id: identifier, team }).strict()),
  permissions: z.array(permission).min(1).max(4),
  budgets: z.object({ R: z.number().int().min(0).max(80), D: z.number().int().min(0).max(24), S: z.number().int().min(0).max(32), C: z.number().int().min(0).max(16) }).strict(),
  cases: z.array(z.object({ id: alias, actor, permission, call: callSchema, expected }).strict()).min(1).max(152),
}).strict();

export type ProbeManifest = z.infer<typeof manifestSchema>;
type ProbeCase = ProbeManifest["cases"][number];
type Actor = z.infer<typeof actor>;
type Permission = z.infer<typeof permission>;
/** Supplied only by a future trusted, verifying server auth adapter, never parsed from HTTP input. */
export interface VerifiedProbeSession { subject: string; sessionId: string; expiresAt: number; accessToken: string }
export interface ProbeDispatch { operation: ProbeCase["call"]["operation"]; args: Record<string, unknown> }
export interface ProbeCredential { backendUrl: string; accessToken: string }
export type ProbeTransport = (call: ProbeDispatch, credential: ProbeCredential, signal: AbortSignal) => Promise<unknown>;
export interface ProbeOutcome {
  caseId: string;
  correlationId: string;
  stage: "backend_success" | "backend_application_error" | "uncertain";
  code?: z.infer<typeof expected>;
  matchesExpectation: boolean;
  reconciliationRequired: boolean;
  startedAt: number;
  completedAt: number;
  summary?: Record<string, unknown>;
}
export class ProbeBoundaryError extends Error {
  constructor(readonly code: "DISABLED" | "INVALID_REQUEST" | "FORBIDDEN" | "UNAUTHENTICATED" | "RECONCILE_REQUIRED" | "SPENT" | "BUSY") { super(code); }
}
const fail = (code: ProbeBoundaryError["code"]): never => { throw new ProbeBoundaryError(code); };
const readOperations = new Set(["teams.mine", "teams.members", "teams.events", "invitations.list", "invitations.inspect"]);
const cleanupOperations = new Set(["teams.setMember", "teams.removeMember", "invitations.revoke"]);

export function isProbeLoopbackOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return url.origin === value && url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && Boolean(url.port) && !url.username && !url.password;
  } catch { return false; }
}

/** No singleton, environment activation, vendor client, auth bypass or automatic retry is installed here. */
export class AuthorizationVerification {
  private manifest: ProbeManifest | null = null;
  private secrets: Record<string, string> = {};
  private sessions = new Map<Actor, { id: string; expiresAt: number }>();
  private revoked = new Set<string>();
  private preparations = new Map<string, { nonce: string; actor: Actor; sessionId: string; expiresAt: number }>();
  private spent = new Set<string>();
  private revisions = new Set<string>();
  private counts: Record<Permission, number> = { R: 0, D: 0, S: 0, C: 0 };
  private busy = false;
  private stopped = false;
  private generation = 0;
  private readonly now: () => number;

  constructor(private readonly dependencies: { dispatch: ProbeTransport; now?: () => number }) {
    this.now = dependencies.now ?? Date.now;
  }

  /** Operator-only activation, intentionally absent from the HTTP action allowlist. */
  activate(input: unknown, invitationSecrets: Record<string, string> = {}): void {
    if (this.busy || this.manifest) fail("BUSY");
    const m = manifestSchema.parse(input);
    const backend = new URL(m.backendUrl);
    if (!isProbeLoopbackOrigin(m.origin) || backend.origin !== m.backendUrl || backend.protocol !== "https:" ||
        !/^[a-z0-9-]+\.convex\.cloud$/.test(backend.hostname) || backend.username || backend.password ||
        m.actors.A === m.actors.B || m.teams.X === m.teams.Y || m.expiresAt <= this.now() || m.expiresAt > this.now() + 600_000 ||
        this.revisions.has(m.revision) || this.revisions.size >= 20 || new Set(m.permissions).size !== m.permissions.length ||
        Object.keys(m.invitations).length > 8 || new Set(Object.values(m.invitations).map(i => i.id)).size !== Object.keys(m.invitations).length) fail("INVALID_REQUEST");
    const ids = new Set<string>();
    const totals: Record<Permission, number> = { R: 0, D: 0, S: 0, C: 0 };
    for (const c of m.cases) {
      const isRead = readOperations.has(c.call.operation);
      if (ids.has(c.id) || !m.permissions.includes(c.permission) || ++totals[c.permission] > m.budgets[c.permission] ||
          (c.permission === "R" && !isRead) || (c.permission !== "R" && isRead) ||
          (c.permission === "D" && (c.expected === "success" || c.call.operation === "teams.removeMember" || (c.call.operation === "teams.setMember" && c.call.role === "owner"))) ||
          (["S", "C"].includes(c.permission) && c.expected !== "success") || (c.permission === "C" && !cleanupOperations.has(c.call.operation))) fail("INVALID_REQUEST");
      if ("invitation" in c.call) {
        if (!Object.hasOwn(m.invitations, c.call.invitation)) fail("INVALID_REQUEST");
        if (c.call.operation !== "invitations.revoke" && !/^[a-f0-9]{64}$/.test(invitationSecrets[c.call.invitation] ?? "")) fail("INVALID_REQUEST");
      }
      ids.add(c.id);
    }
    if (Object.keys(invitationSecrets).some(key => !Object.hasOwn(m.invitations, key))) fail("INVALID_REQUEST");
    this.manifest = m;
    this.secrets = { ...invitationSecrets };
    this.sessions.clear(); this.revoked.clear(); this.preparations.clear(); this.spent.clear();
    this.counts = { R: 0, D: 0, S: 0, C: 0 }; this.stopped = false; this.generation++;
    this.revisions.add(m.revision);
  }

  deactivate(): void {
    this.manifest = null; this.secrets = {}; this.sessions.clear(); this.preparations.clear(); this.generation++;
    this.stopped = true;
    // An outstanding call may still commit; busy is released only when it actually settles.
  }

  private current(): ProbeManifest {
    if (!this.manifest) return fail("DISABLED");
    if (this.manifest.expiresAt <= this.now()) { this.deactivate(); return fail("DISABLED"); }
    return this.manifest;
  }

  assertOrigin(origin: string): void {
    if (this.current().origin !== origin) fail("FORBIDDEN");
  }

  private identity(session: VerifiedProbeSession): Actor {
    const m = this.current();
    if (!session || !session.accessToken || !session.sessionId || !session.subject || !Number.isFinite(session.expiresAt) || session.expiresAt <= this.now() + 30_000 || this.revoked.has(session.sessionId)) return fail("UNAUTHENTICATED");
    if (session.subject === m.actors.A) return "A";
    if (session.subject === m.actors.B) return "B";
    return fail("FORBIDDEN");
  }

  enroll(session: VerifiedProbeSession): { actor: Actor } {
    const name = this.identity(session);
    const existing = this.sessions.get(name);
    if ((existing && existing.id !== session.sessionId) || [...this.sessions].some(([other, s]) => other !== name && s.id === session.sessionId)) fail("FORBIDDEN");
    this.sessions.set(name, { id: session.sessionId, expiresAt: session.expiresAt });
    return { actor: name };
  }

  private bound(session: VerifiedProbeSession): Actor {
    const name = this.identity(session);
    const binding = this.sessions.get(name);
    if (binding?.id !== session.sessionId || binding.expiresAt <= this.now() + 30_000) {
      this.suspendForSessionLoss();
      return fail("UNAUTHENTICATED");
    }
    return name;
  }

  status(session: VerifiedProbeSession): { actor: Actor; stopped: boolean; busy: boolean; spentCases: string[] } {
    const name = this.bound(session);
    return { actor: name, stopped: this.stopped, busy: this.busy, spentCases: this.current().cases.filter(c => c.actor === name && this.spent.has(c.id)).map(c => c.id) };
  }

  invalidateReviews(): void { this.preparations.clear(); }

  suspendForSessionLoss(): void {
    this.invalidateReviews(); this.secrets = {}; this.stopped = true; this.generation++;
  }

  revokeSession(sessionId: string): void {
    if (![...this.sessions.values()].some(s => s.id === sessionId)) return;
    this.revoked.add(sessionId); this.suspendForSessionLoss();
  }

  /** Operator-only acknowledgment after independent current-state/audit reconciliation, not an HTTP action. */
  resumeAfterOperatorReview(): void {
    this.current();
    if (this.busy) fail("BUSY");
    this.invalidateReviews(); this.stopped = false;
    // Spent slots and counters are deliberately never reset by acknowledgment.
  }

  private available(session: VerifiedProbeSession, caseId: string): { manifest: ProbeManifest; probe: ProbeCase; actor: Actor } {
    const m = this.current(); const name = this.bound(session);
    if (this.stopped) return fail("RECONCILE_REQUIRED");
    if (this.busy) return fail("BUSY");
    if (this.sessions.size !== 2 || [...this.sessions.values()].some(s => this.revoked.has(s.id) || s.expiresAt <= this.now() + 30_000)) return fail("UNAUTHENTICATED");
    const c = m.cases.find(candidate => candidate.id === caseId);
    if (!c || c.actor !== name) return fail("FORBIDDEN");
    if (this.spent.has(c.id)) return fail("SPENT");
    if (this.counts[c.permission] >= m.budgets[c.permission]) return fail("FORBIDDEN");
    return { manifest: m, probe: c, actor: name };
  }

  prepare(session: VerifiedProbeSession, caseId: string, reviewed: boolean): { nonce: string; caseId: string; operation: string; permission: Permission; expiresAt: number } {
    const { manifest: m, probe: c, actor: name } = this.available(session, caseId);
    if (reviewed !== true) fail("INVALID_REQUEST");
    const expiresAt = Math.min(m.expiresAt, session.expiresAt - 30_000, this.now() + 600_000);
    const nonce = crypto.randomUUID();
    this.preparations.set(caseId, { nonce, actor: name, sessionId: session.sessionId, expiresAt });
    return { nonce, caseId, operation: c.call.operation, permission: c.permission, expiresAt };
  }

  private dispatchFor(c: ProbeCase, m: ProbeManifest): ProbeDispatch {
    const call = c.call;
    if (call.operation === "teams.mine") return { operation: call.operation, args: {} };
    if ("team" in call) {
      const args: Record<string, unknown> = { teamId: m.teams[call.team] };
      if ("member" in call) args.subject = m.actors[call.member];
      if ("role" in call) args.role = call.role;
      return { operation: call.operation, args };
    }
    const invitation = m.invitations[call.invitation];
    if (call.operation === "invitations.revoke") return { operation: call.operation, args: { teamId: m.teams[invitation.team], invitationId: invitation.id } };
    const token = this.secrets[call.invitation];
    if (!token) return fail("INVALID_REQUEST");
    return { operation: call.operation, args: call.operation === "invitations.inspect" ? { token } : { token, expected: { invitationId: invitation.id, teamId: m.teams[invitation.team], ...call.review }, joinReviewed: true } };
  }

  async execute(session: VerifiedProbeSession, caseId: string, nonce: string): Promise<ProbeOutcome> {
    const { manifest: m, probe: c, actor: name } = this.available(session, caseId);
    const prepared = this.preparations.get(caseId);
    if (!prepared || prepared.nonce !== nonce || prepared.actor !== name || prepared.sessionId !== session.sessionId || prepared.expiresAt <= this.now()) return fail("FORBIDDEN");
    const command = this.dispatchFor(c, m);
    this.preparations.clear(); this.spent.add(caseId); this.counts[c.permission]++; this.busy = true;
    const generation = this.generation;
    const startedAt = this.now();
    const correlationId = crypto.randomUUID();
    const controller = new AbortController();
    const uncertain = (): ProbeOutcome => ({ caseId, correlationId, stage: "uncertain", matchesExpectation: false, reconciliationRequired: true, startedAt, completedAt: this.now() });
    const stillCurrent = () => this.manifest === m && generation === this.generation && !this.revoked.has(session.sessionId) && session.expiresAt > this.now() + 30_000 && m.expiresAt > this.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Catch both synchronous transport failures and promise rejections without exposing their text.
    const call = Promise.resolve().then(() => {
      if (!stillCurrent()) throw new ProbeBoundaryError("UNAUTHENTICATED");
      return this.dependencies.dispatch(command, { backendUrl: m.backendUrl, accessToken: session.accessToken }, controller.signal);
    });
    const settled = call.then(value => {
      if (!stillCurrent()) return uncertain();
      const matchesExpectation = c.expected === "success";
      const summary = matchesExpectation ? summarize(c, m, value) : undefined;
      return { caseId, correlationId, stage: "backend_success" as const, matchesExpectation, reconciliationRequired: c.permission !== "R" || !matchesExpectation, startedAt, completedAt: this.now(), ...(summary ? { summary } : {}) };
    }, error => {
      if (!stillCurrent() || !(error instanceof ConvexError) || !expected.options.includes(error.data as z.infer<typeof expected>) || error.data === "success") return uncertain();
      const code = error.data as z.infer<typeof expected>;
      const matchesExpectation = c.expected === code;
      return { caseId, correlationId, stage: "backend_application_error" as const, code, matchesExpectation, reconciliationRequired: c.permission !== "R" || !matchesExpectation, startedAt, completedAt: this.now() };
    }).catch(() => uncertain()).finally(() => { this.busy = false; });
    try {
      const result = await Promise.race([settled, new Promise<ProbeOutcome>(resolve => { timer = setTimeout(() => { controller.abort(); resolve(uncertain()); }, 10_000); })]);
      if (result.reconciliationRequired) this.stopped = true;
      return result;
    } finally { if (timer) clearTimeout(timer); }
  }
}

const memberSchema = z.object({ teamId: identifier, subject: identifier, role });
const eventKinds = z.enum(["team.created", "membership.changed", "membership.removed", "invitation.created", "invitation.revoked", "invitation.accepted"]);
function summarize(c: ProbeCase, m: ProbeManifest, value: unknown): Record<string, unknown> {
  const findActor = (subject: string): Actor => {
    if (subject === m.actors.A) return "A";
    if (subject === m.actors.B) return "B";
    return fail("INVALID_REQUEST");
  };
  const call = c.call;
  switch (call.operation) {
    case "teams.mine": {
      const rows = z.array(z.object({ team: z.object({ _id: identifier }).nullable(), role })).max(100).parse(value);
      return { teams: rows.flatMap(row => {
        const name = (["X", "Y"] as const).find(name => m.teams[name] === row.team?._id);
        return name ? [{ team: name, role: row.role }] : [];
      }) };
    }
    case "teams.members": {
      const rows = z.array(memberSchema).max(100).parse(value);
      if (rows.some(row => row.teamId !== m.teams[call.team])) return fail("INVALID_REQUEST");
      return { count: rows.length, members: rows.map(row => ({ actor: findActor(row.subject), role: row.role })) };
    }
    case "teams.events": {
      const rows = z.array(z.object({ teamId: identifier, actor: identifier, kind: eventKinds, at: z.number().finite() })).max(99).parse(value);
      if (rows.some(row => row.teamId !== m.teams[call.team])) return fail("INVALID_REQUEST");
      return { count: rows.length, events: rows.map(row => ({ actor: findActor(row.actor), kind: row.kind, at: row.at })) };
    }
    case "invitations.list": {
      const rows = z.array(z.object({ invitationId: identifier, state: z.enum(["pending", "accepted", "revoked"]), role: z.literal("viewer"), expiresAt: z.number().finite() })).max(8).parse(value);
      return { count: rows.length, invitations: rows.map(row => {
        const entry = Object.entries(m.invitations).find(([, invite]) => invite.id === row.invitationId && invite.team === call.team);
        if (!entry) return fail("INVALID_REQUEST");
        return { invitation: entry[0], state: row.state, role: row.role, expiresAt: row.expiresAt };
      }) };
    }
    case "invitations.inspect": {
      const row = z.object({ invitationId: identifier, teamId: identifier, teamName: z.string().min(1).max(80), role: z.literal("viewer"), expiresAt: z.number().finite() }).parse(value);
      const invite = m.invitations[call.invitation];
      if (row.invitationId !== invite.id || row.teamId !== m.teams[invite.team]) return fail("INVALID_REQUEST");
      return { invitation: call.invitation, role: row.role, expiresAt: row.expiresAt };
    }
    default: return { completed: true };
  }
}
