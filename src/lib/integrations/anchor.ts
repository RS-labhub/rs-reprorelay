import { z } from "zod";
import { bounded } from "../domain/worker";
import { providerSessionIdSchema, type SessionLifecycle } from "../domain/session-recovery";

const sessionSchema = z.object({ data: z.object({ id: providerSessionIdSchema, cdp_url: z.string().url() }) });
export class AnchorError extends Error {
  constructor(public readonly code: "execution_failed" | "cleanup_failed") { super(code); }
}

export class AnchorBrowser {
  constructor(private readonly apiKey: string, private readonly http: typeof fetch = fetch) {
    if (!apiKey) throw new Error("ANCHORBROWSER_API_KEY is required");
  }

  async createSession(origin: string, signal?: AbortSignal, options: { recording?: boolean; lifecycle?: SessionLifecycle } = {}): Promise<{ id: string; cdpUrl: string }> {
    signal?.throwIfAborted();
    await options.lifecycle?.creating();
    signal?.throwIfAborted();
    // Never automatically retry creation: a timeout may already have allocated a paid session.
    const response = await this.http("https://api.anchorbrowser.io/v1/sessions", {
      method: "POST", redirect: "error",
      headers: { "anchor-api-key": this.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        session: {
          timeout: { max_duration: 3, idle_timeout: 1 },
          domain_allowlist: [new URL(origin).hostname],
          recording: { active: options.recording === true },
        },
      }),
      signal: AbortSignal.any([AbortSignal.timeout(30_000), ...(signal ? [signal] : [])]),
    });
    if (!response.ok) throw new AnchorError("execution_failed");
    const payload: unknown = await response.json();
    const partial = z.object({ data: z.object({ id: providerSessionIdSchema }) }).safeParse(payload);
    if (!partial.success) throw new AnchorError("execution_failed");
    const id = partial.data.data.id;
    const closeKnown = async () => {
      try {
        await bounded(this.endSession(id), 15_000, "RECONCILE_REQUIRED");
        await options.lifecycle?.closed();
      } catch { throw new AnchorError("cleanup_failed"); }
    };
    try { await options.lifecycle?.created(id); }
    catch {
      await closeKnown();
      throw new AnchorError("execution_failed");
    }
    const parsed = sessionSchema.safeParse(payload);
    if (!parsed.success) {
      await closeKnown();
      throw new AnchorError("execution_failed");
    }
    const { cdp_url } = parsed.data.data;
    const cdp = new URL(cdp_url);
    if (cdp.protocol !== "wss:" || !(cdp.hostname === "anchorbrowser.io" || cdp.hostname.endsWith(".anchorbrowser.io"))) {
      await closeKnown();
      throw new AnchorError("execution_failed");
    }
    return { id, cdpUrl: cdp_url };
  }

  async endSession(id: string): Promise<void> {
    const response = await this.http(`https://api.anchorbrowser.io/v1/sessions/${encodeURIComponent(id)}`, {
      method: "DELETE", redirect: "error", headers: { "anchor-api-key": this.apiKey }, signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok && response.status !== 404) throw new AnchorError("cleanup_failed");
  }
}
