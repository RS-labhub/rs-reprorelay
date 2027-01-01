import { z } from "zod";

const sessionSchema = z.object({ data: z.object({ id: z.string().min(1).max(200), cdp_url: z.string().url() }) });
export class AnchorError extends Error {
  constructor(public readonly code: "execution_failed" | "cleanup_failed") { super(code); }
}

export class AnchorBrowser {
  constructor(private readonly apiKey: string, private readonly http: typeof fetch = fetch) {
    if (!apiKey) throw new Error("ANCHORBROWSER_API_KEY is required");
  }

  async createSession(origin: string, signal?: AbortSignal, options: { recording?: boolean } = {}): Promise<{ id: string; cdpUrl: string }> {
    signal?.throwIfAborted();
    // Never automatically retry creation: a timeout may already have allocated a paid session.
    const response = await this.http("https://api.anchorbrowser.io/v1/sessions", {
      method: "POST",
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
    const parsed = sessionSchema.safeParse(payload);
    if (!parsed.success) {
      // A usable session ID still permits cleanup when the rest of a provider response is malformed.
      const partial = z.object({ data: z.object({ id: z.string().min(1).max(200) }) }).safeParse(payload);
      if (partial.success) await this.endSession(partial.data.data.id);
      throw new AnchorError("execution_failed");
    }
    const { id, cdp_url } = parsed.data.data;
    const cdp = new URL(cdp_url);
    if (cdp.protocol !== "wss:" || !(cdp.hostname === "anchorbrowser.io" || cdp.hostname.endsWith(".anchorbrowser.io"))) {
      await this.endSession(id);
      throw new AnchorError("execution_failed");
    }
    return { id, cdpUrl: cdp_url };
  }

  async endSession(id: string): Promise<void> {
    const response = await this.http(`https://api.anchorbrowser.io/v1/sessions/${encodeURIComponent(id)}`, {
      method: "DELETE", headers: { "anchor-api-key": this.apiKey }, signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok && response.status !== 404) throw new AnchorError("cleanup_failed");
  }
}
