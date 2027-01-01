import { randomBytes, createHash } from "node:crypto";
import { artifactComparison, artifactDeliveryContextSchema, artifactRequestSchema, encodeArtifactRequest, type ArtifactDeliveryRequest } from "../domain/artifact-delivery";
import { ArtifactError, handoffStatusSchema } from "../domain/worker-artifact";
import { bounded, REPORT_BUDGET_MS } from "../domain/worker";
import type { ArtifactLookup, ArtifactUpload } from "./worker-artifact";

function origin(value: string | undefined, api = false): string {
  try {
    const url = new URL(value ?? "");
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash || url.protocol !== "https:" && !(url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))) throw new Error();
    if (api && url.protocol === "https:" && !/^[a-z0-9-]+\.convex\.site$/.test(url.hostname)) throw new Error();
    return url.origin;
  } catch { throw new ArtifactError("INVALID_ARTIFACT"); }
}

/** One process holds one proof. No serializers, token output, saved credentials or automatic retry. */
export class ArtifactDeliveryClient {
  #secret = randomBytes(32).toString("base64url");
  #request: ArtifactDeliveryRequest;
  #apiOrigin: string;
  #appOrigin: string;
  constructor(appOrigin: string | undefined, apiOrigin: string | undefined, input: Omit<ArtifactDeliveryRequest, "requestHash">, private readonly http: typeof fetch = fetch) {
    this.#appOrigin = origin(appOrigin);
    this.#apiOrigin = origin(apiOrigin, true);
    this.#request = artifactRequestSchema.parse({ ...input, requestHash: createHash("sha256").update(this.#secret).digest("hex") });
  }
  toJSON(): Record<string, never> { return {}; }
  approval(): { url: string; comparison: string } {
    return { url: `${this.#appOrigin}/app/artifact?request=${encodeArtifactRequest(this.#request)}`, comparison: artifactComparison(this.#request.requestHash) };
  }
  private match(input: ArtifactLookup): void {
    if (input.teamId !== this.#request.teamId || input.runId !== this.#request.runId || input.step !== this.#request.step) throw new ArtifactError("INVALID_ARTIFACT");
  }
  private async send(operation: "context" | "upload" | "status", png?: ArrayBuffer): Promise<unknown> {
    return bounded(this.sendOnce(operation, png), REPORT_BUDGET_MS, "RECONCILE_REQUIRED").catch(() => { throw new ArtifactError("RECONCILE_REQUIRED"); });
  }
  private async sendOnce(operation: "context" | "upload" | "status", png?: ArrayBuffer): Promise<unknown> {
    try {
      const response = await this.http(`${this.#apiOrigin}/worker-artifacts/${operation}`, {
        method: "POST", headers: { authorization: `Bearer ${this.#secret}`, "content-type": png ? "image/png" : "application/json" },
        body: png ?? "{}", redirect: "error", credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(REPORT_BUDGET_MS),
      });
      if (!response.ok || !response.body) throw new Error();
      const reader = response.body.getReader(); let text = ""; let size = 0;
      const decoder = new TextDecoder("utf-8", { fatal: true });
      try {
        while (true) {
          const next = await reader.read(); if (next.done) break;
          size += next.value.byteLength; if (size > 32768) throw new Error();
          text += decoder.decode(next.value, { stream: true });
        }
        return JSON.parse(text + decoder.decode()) as unknown;
      } finally { void reader.cancel().catch(() => {}); }
    } catch { throw new ArtifactError("RECONCILE_REQUIRED"); }
  }
  async context() {
    if (this.#request.purpose !== "upload") throw new ArtifactError("INVALID_ARTIFACT");
    const context = artifactDeliveryContextSchema.parse(await this.send("context"));
    if (Object.entries(this.#request).some(([key, value]) => context[key as keyof ArtifactDeliveryRequest] !== value) || context.expiresAt <= Date.now()) throw new ArtifactError("INVALID_ARTIFACT");
    return context;
  }
  async upload(input: ArtifactUpload) {
    this.match(input);
    if (this.#request.purpose !== "upload" || input.authorizeQuarantine !== true || input.acknowledgeAdminAccess !== true || createHash("sha256").update(new Uint8Array(input.png)).digest("hex") !== this.#request.digest) throw new ArtifactError("EXPLICIT_APPROVAL_REQUIRED");
    const status = handoffStatusSchema.parse(await this.send("upload", input.png)); this.match(status); return status;
  }
  async lookup(input: ArtifactLookup) {
    this.match(input);
    const value = await this.send("status");
    if (value === null) return null;
    const status = handoffStatusSchema.parse(value); this.match(status); return status;
  }
}
