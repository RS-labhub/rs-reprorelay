import { createHash } from "node:crypto";
import { constants, type BigIntStats } from "node:fs";
import { lstat, mkdir, open, realpath } from "node:fs/promises";
import { basename, isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { prepareEvidencePng, MAX_EVIDENCE_BYTES } from "../domain/evidence";
import { buildPlan, validateResult, type ReproductionPlan, type RunResult } from "../domain/plan";
import { ArtifactError, artifactSelectionSchema, artifactStepSchema, captureEntrySchema, captureHeaderSchema, handoffJournalSchema, handoffStatusSchema, type HandoffStatus } from "../domain/worker-artifact";
import { bounded, REPORT_BUDGET_MS, teamIdSchema } from "../domain/worker";

const digest = (bytes: ArrayBuffer | string): string => createHash("sha256").update(typeof bytes === "string" ? bytes : new Uint8Array(bytes)).digest("hex");
const invalid = (): never => { throw new ArtifactError("INVALID_ARTIFACT"); };
const reconcile = (): never => { throw new ArtifactError("RECONCILE_REQUIRED"); };
const workerArtifactRoot = resolve("artifacts");
function runName(value: string): string {
  if (!teamIdSchema.safeParse(value).success || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(value)) invalid();
  return value;
}
export function workerArtifactDirectory(runId: string): string { return join(workerArtifactRoot, runName(runId)); }
export function workerArtifactsRoot(): string { return workerArtifactRoot; }

/** The production browser path cannot nominate a different root or arbitrary local file. */
export async function createWorkerCapture(outputDir: string, plan: ReproductionPlan): Promise<ArtifactCapture> {
  try {
    const runId = runName(basename(outputDir));
    if (resolve(outputDir) !== workerArtifactDirectory(runId)) invalid();
    try { await mkdir(workerArtifactRoot, { mode: 0o700 }); }
    catch (error) { if (!(error && typeof error === "object" && "code" in error && error.code === "EEXIST")) throw error; }
    return await ArtifactCapture.create(workerArtifactRoot, runId, plan);
  } catch { return invalid(); }
}
function owned(stat: BigIntStats): void {
  if (typeof process.getuid === "function" && (stat.uid !== BigInt(process.getuid()) || (stat.mode & 0o022n) !== 0n)) invalid();
}
function same(a: BigIntStats, b: BigIntStats): boolean { return a.dev === b.dev && a.ino === b.ino && a.ino !== 0n; }

// Reject redirection in every existing path component, including Windows junctions.
// This is not an ACL verifier or protection from a malicious same-account process.
async function directory(path: string): Promise<BigIntStats> {
  if (!isAbsolute(path)) invalid();
  let current = parse(path).root;
  for (const part of path.slice(current.length).split(sep).filter(Boolean)) {
    current = join(current, part);
    const stat = await lstat(current, { bigint: true });
    if (!stat.isDirectory() || stat.isSymbolicLink() || relative(current, await realpath(current)) !== "") invalid();
  }
  const stat = await lstat(path, { bigint: true }); owned(stat); return stat;
}

class ArtifactDirectory {
  private constructor(readonly path: string, private readonly identity: BigIntStats) {}
  static async load(root: string, runId: string): Promise<ArtifactDirectory> {
    if (!isAbsolute(root) || resolve(root) !== root) invalid();
    await directory(root);
    const path = join(root, runName(runId));
    return new ArtifactDirectory(path, await directory(path));
  }
  async check(): Promise<void> { if (!same(this.identity, await directory(this.path))) invalid(); }
  async requireUnsubmitted(step: number): Promise<void> {
    try { await lstat(this.file(`assertion-${step}.submitted.json`)); }
    catch (error) { if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return; throw error; }
    reconcile();
  }
  private file(name: string): string {
    if (!/^(capture\.json|assertion-(?:[0-9]|1[01])\.(?:png|receipt\.json|submitted\.json|confirmed\.json))$/.test(name)) invalid();
    return join(this.path, name);
  }
  async write(name: string, bytes: Uint8Array): Promise<void> {
    await this.check();
    const path = this.file(name);
    const file = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
    try {
      const stat = await file.stat({ bigint: true }); owned(stat);
      if (!stat.isFile() || stat.nlink !== 1n) invalid();
      await file.writeFile(bytes); await file.sync();
      if (!same(stat, await lstat(path, { bigint: true }))) invalid();
      await this.check();
    } finally { await file.close(); }
  }
  async read(name: string, limit: number): Promise<ArrayBuffer> {
    await this.check();
    const path = this.file(name);
    const before = await lstat(path, { bigint: true }); owned(before);
    if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n || before.size > BigInt(limit)) invalid();
    const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
      const opened = await file.stat({ bigint: true });
      if (!same(before, opened) || relative(path, await realpath(path)) !== "") invalid();
      const buffer = Buffer.alloc(limit + 1);
      let length = 0;
      while (length < buffer.length) {
        const read = await file.read(buffer, length, buffer.length - length, length);
        if (!read.bytesRead) break;
        length += read.bytesRead;
      }
      const after = await file.stat({ bigint: true });
      if (length > limit || BigInt(length) !== before.size || !same(opened, after) || after.nlink !== 1n ||
          after.size !== before.size || after.mtimeNs !== before.mtimeNs || after.ctimeNs !== before.ctimeNs ||
          !same(after, await lstat(path, { bigint: true }))) invalid();
      await this.check();
      return Uint8Array.from(buffer.subarray(0, length)).buffer;
    } finally { await file.close(); }
  }
  async json(name: string): Promise<unknown> { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await this.read(name, 4096))); }
}
const jsonBytes = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));

/** Prepare a public request descriptor locally, before any transport authorization exists. */
export async function describeWorkerArtifact(root: string, runId: string, step: number): Promise<{ digest: string }> {
  try {
    artifactStepSchema.parse(step);
    const dir = await ArtifactDirectory.load(root, runId);
    await dir.requireUnsubmitted(step);
    const header = captureHeaderSchema.parse(await dir.json("capture.json"));
    if (header.runId !== runId) invalid();
    const entry = captureEntrySchema.parse(await dir.json(`assertion-${step}.receipt.json`));
    const bytes = await dir.read(`assertion-${step}.png`, MAX_EVIDENCE_BYTES);
    if (entry.step !== step || entry.byteLength !== bytes.byteLength || entry.digest !== digest(bytes)) invalid();
    return { digest: digest(prepareEvidencePng(bytes).png) };
  } catch (error) {
    if (error instanceof ArtifactError && error.code === "RECONCILE_REQUIRED") throw error;
    return invalid();
  }
}

/** Restart recovery never loads or requires screenshot pixels. */
export async function describeWorkerSubmission(root: string, runId: string, step: number, teamId: string): Promise<{ digest: string }> {
  try {
    artifactStepSchema.parse(step); teamIdSchema.parse(teamId);
    const dir = await ArtifactDirectory.load(root, runId);
    const journal = handoffJournalSchema.parse(await dir.json(`assertion-${step}.submitted.json`));
    if (journal.teamId !== teamId || journal.runId !== runId || journal.step !== step) reconcile();
    return { digest: journal.digest };
  } catch { return reconcile(); }
}

/** Local capture only. There is no transport, permission, cleanup or sharing operation here. */
export class ArtifactCapture {
  private constructor(private readonly dir: ArtifactDirectory, private readonly plan: ReproductionPlan) {}
  toJSON(): Record<string, never> { return {}; }
  static async create(root: string, runId: string, input: ReproductionPlan): Promise<ArtifactCapture> {
    try {
      const plan = buildPlan(input); runName(runId);
      if (!isAbsolute(root) || resolve(root) !== root) invalid();
      await directory(root);
      await mkdir(join(root, runId), { mode: 0o700 }); // Never adopt or overwrite an existing run directory.
      const dir = await ArtifactDirectory.load(root, runId);
      await dir.write("capture.json", jsonBytes({ version: 1, runId, planDigest: digest(JSON.stringify(plan)) }));
      return new ArtifactCapture(dir, plan);
    } catch { return invalid(); }
  }
  async record(step: number, input: ArrayBuffer): Promise<void> {
    try {
      artifactStepSchema.parse(step);
      if (this.plan.actions[step]?.kind !== "assert_text") invalid();
      prepareEvidencePng(input);
      const bytes = input.slice(0);
      await this.dir.write(`assertion-${step}.png`, new Uint8Array(bytes));
      await this.dir.write(`assertion-${step}.receipt.json`, jsonBytes({ version: 1, step, byteLength: bytes.byteLength, digest: digest(bytes) }));
    } catch { invalid(); }
  }
}

export type ArtifactUpload = { teamId: string; runId: string; step: number; png: ArrayBuffer; authorizeQuarantine: true; acknowledgeAdminAccess: true };
export type ArtifactLookup = { teamId: string; runId: string; step: number };

class PreparedWorkerArtifact {
  constructor(private readonly dir: ArtifactDirectory, private readonly runId: string, private readonly step: number, private readonly png: ArrayBuffer) {}
  toJSON(): Record<string, never> { return {}; }
  selection(teamId: string): { teamId: string; runId: string; step: number; digest: string } {
    return { teamId: teamIdSchema.parse(teamId), runId: this.runId, step: this.step, digest: digest(this.png) };
  }
  private status(value: unknown, teamId: string): HandoffStatus {
    const status = handoffStatusSchema.parse(value);
    if (status.teamId !== teamId || status.runId !== this.runId || status.step !== this.step) reconcile();
    return status;
  }
  private async confirmed(status: HandoffStatus): Promise<HandoffStatus> {
    try { await this.dir.write(`assertion-${this.step}.confirmed.json`, jsonBytes(status)); }
    catch {
      const saved = handoffStatusSchema.parse(await this.dir.json(`assertion-${this.step}.confirmed.json`));
      if (saved.teamId !== status.teamId || saved.runId !== status.runId || saved.step !== status.step || saved.evidenceId !== status.evidenceId) reconcile();
      // Saved lifecycle state is historical only; return the fresh authoritative response.
    }
    return status;
  }
  async submit(approval: unknown, operations: { upload(input: ArtifactUpload): Promise<unknown> }): Promise<HandoffStatus> {
    const parsed = artifactSelectionSchema.safeParse(approval);
    if (!parsed.success || parsed.data.runId !== this.runId || parsed.data.step !== this.step || parsed.data.digest !== digest(this.png)) {
      throw new ArtifactError("EXPLICIT_APPROVAL_REQUIRED");
    }
    const { teamId } = parsed.data;
    try {
      // An exclusive, synced marker precedes the one network attempt. Presence means no replay, even after a crash before sending.
      await this.dir.write(`assertion-${this.step}.submitted.json`, jsonBytes({ version: 1, ...this.selection(teamId) }));
      const response = await bounded(Promise.resolve().then(() => operations.upload({ teamId, runId: this.runId, step: this.step, png: this.png.slice(0), authorizeQuarantine: true, acknowledgeAdminAccess: true })), REPORT_BUDGET_MS, "RECONCILE_REQUIRED");
      return await this.confirmed(this.status(response, teamId));
    } catch { return reconcile(); }
  }
  async reconcile(teamId: string, operations: { lookup(input: ArtifactLookup): Promise<unknown> }): Promise<HandoffStatus | null> {
    try {
      const saved = handoffJournalSchema.parse(await this.dir.json(`assertion-${this.step}.submitted.json`));
      if (saved.teamId !== teamId || saved.runId !== this.runId || saved.step !== this.step || saved.digest !== digest(this.png)) reconcile();
      return await reconcileWorkerArtifact(resolve(this.dir.path, ".."), this.runId, this.step, teamId, operations);
    } catch { return reconcile(); }
  }
}

/** Metadata-only recovery also works if the local screenshot is missing. Never submits bytes. */
export async function reconcileWorkerArtifact(root: string, runId: string, step: number, teamId: string, operations: { lookup(input: ArtifactLookup): Promise<unknown> }): Promise<HandoffStatus | null> {
  try {
    artifactStepSchema.parse(step); teamIdSchema.parse(teamId);
    const dir = await ArtifactDirectory.load(root, runId);
    const journal = handoffJournalSchema.parse(await dir.json(`assertion-${step}.submitted.json`));
    if (journal.teamId !== teamId || journal.runId !== runId || journal.step !== step) reconcile();
    const value = await bounded(Promise.resolve().then(() => operations.lookup({ teamId, runId, step })), REPORT_BUDGET_MS, "RECONCILE_REQUIRED");
    // Not found is an observation, not permission to replay a possibly still in-flight write.
    if (value === null) return null;
    const status = handoffStatusSchema.parse(value);
    if (status.teamId !== teamId || status.runId !== runId || status.step !== step) reconcile();
    try { await dir.write(`assertion-${step}.confirmed.json`, jsonBytes(status)); }
    catch {
      const saved = handoffStatusSchema.parse(await dir.json(`assertion-${step}.confirmed.json`));
      if (saved.teamId !== teamId || saved.runId !== runId || saved.step !== step || saved.evidenceId !== status.evidenceId) reconcile();
    }
    return status;
  } catch { return reconcile(); }
}

/** Only the named receipt and screenshot are read. No discovery, globbing or legacy-file adoption. */
export async function prepareWorkerArtifact(root: string, runId: string, input: ReproductionPlan, observations: RunResult, step: number): Promise<PreparedWorkerArtifact> {
  try {
    const plan = buildPlan(input); validateResult(plan, observations); artifactStepSchema.parse(step);
    if (plan.actions[step]?.kind !== "assert_text") invalid();
    const dir = await ArtifactDirectory.load(root, runId);
    const header = captureHeaderSchema.parse(await dir.json("capture.json"));
    if (header.runId !== runId || header.planDigest !== digest(JSON.stringify(plan))) invalid();
    const entry = captureEntrySchema.parse(await dir.json(`assertion-${step}.receipt.json`));
    const bytes = await dir.read(`assertion-${step}.png`, MAX_EVIDENCE_BYTES);
    if (entry.step !== step || entry.byteLength !== bytes.byteLength || entry.digest !== digest(bytes)) invalid();
    return new PreparedWorkerArtifact(dir, runId, step, prepareEvidencePng(bytes).png);
  } catch { return invalid(); }
}
