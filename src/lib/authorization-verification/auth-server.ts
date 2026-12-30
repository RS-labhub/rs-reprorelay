import "server-only";
import { createRemoteJWKSet, customFetch, jwtVerify, type JWTVerifyGetKey } from "jose";
import { z } from "zod";
import { ProbeBoundaryError, type VerifiedProbeSession } from "./boundary";

const identifier = z.string().min(1).max(160).regex(/^[A-Za-z0-9_-]+$/);
const sessionSchema = z.object({
  user: z.object({ id: identifier.regex(/^user_[A-Za-z0-9]+$/) }),
  sessionId: identifier,
  accessToken: z.string().min(1).max(16_384),
  impersonator: z.null().optional(),
});
interface AuthenticationDependencies {
  /** Trusted server dependency only, never supplied from an HTTP payload. */
  withAuth?: () => Promise<unknown>;
  key?: JWTVerifyGetKey;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
}

/** Unmounted factory only: no environment reads, key retrieval or AuthKit work occurs on construction. */
export function createProbeSessionResolver(clientId: string, dependencies: AuthenticationDependencies = {}): () => Promise<VerifiedProbeSession | null> {
  if (!/^client_[A-Za-z0-9]+$/.test(clientId)) throw new ProbeBoundaryError("DISABLED");
  const jwksUrl = `https://api.workos.com/sso/jwks/${clientId}`;
  const issuer = `https://api.workos.com/user_management/${clientId}`;
  const now = dependencies.now ?? Date.now;
  const getSession = dependencies.withAuth ?? (async () => {
    const { withAuth } = await import("@workos-inc/authkit-nextjs");
    // No ensureSignedIn, refresh, redirect, HTTP identity or management API.
    return withAuth();
  });
  return async (): Promise<VerifiedProbeSession | null> => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempted = false;
    const work = async (): Promise<VerifiedProbeSession | null> => {
      const session = sessionSchema.safeParse(await getSession());
      if (!session.success || controller.signal.aborted) return null;
      // The resolver and its public-key cache are request-local, never a cached caller credential.
      const key = dependencies.key ?? createRemoteJWKSet(new URL(jwksUrl), {
        timeoutDuration: 5000,
        [customFetch]: async (url, options) => {
          if (attempted || controller.signal.aborted || url !== jwksUrl || options.method !== "GET") throw new Error("AUTH_UNAVAILABLE");
          attempted = true;
          const response = await (dependencies.fetch ?? globalThis.fetch)(jwksUrl, {
            method: "GET", headers: { Accept: "application/json" }, redirect: "error", credentials: "omit", cache: "no-store", signal: controller.signal,
          });
          if (controller.signal.aborted || response.redirected || (response.url && response.url !== jwksUrl) || response.status !== 200 || response.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
            void response.body?.cancel().catch(() => {}); throw new Error("AUTH_UNAVAILABLE");
          }
          const reader = response.body?.getReader();
          if (!reader) throw new Error("AUTH_UNAVAILABLE");
          const cancel = () => { void reader.cancel().catch(() => {}); };
          controller.signal.addEventListener("abort", cancel, { once: true });
          try {
            const chunks: Uint8Array[] = []; let bytes = 0;
            while (true) {
              const { done, value } = await reader.read();
              if (controller.signal.aborted) throw new Error("AUTH_UNAVAILABLE");
              if (done) break;
              bytes += value.byteLength;
              if (bytes > 65_536) throw new Error("AUTH_UNAVAILABLE");
              chunks.push(value);
            }
            return new Response(Buffer.concat(chunks), { status: 200, headers: { "Content-Type": "application/json" } });
          } finally { controller.signal.removeEventListener("abort", cancel); cancel(); }
        },
      });
      const { payload } = await jwtVerify(session.data.accessToken, key, {
        algorithms: ["RS256"], issuer: [issuer, "https://api.workos.com/"],
        requiredClaims: ["sub", "sid", "exp", "auth_time"], currentDate: new Date(now()),
      });
      const audienceMatches = payload.aud === clientId || (Array.isArray(payload.aud) && payload.aud.includes(clientId));
      if (controller.signal.aborted || ((payload.iss === "https://api.workos.com/" || payload.aud !== undefined) && !audienceMatches) ||
          payload.sub !== session.data.user.id || payload.sid !== session.data.sessionId ||
          typeof payload.exp !== "number" || !Number.isSafeInteger(payload.exp * 1000) || payload.exp * 1000 <= now() + 30_000 ||
          typeof payload.auth_time !== "number" || !Number.isFinite(payload.auth_time) || payload.auth_time < 0 || payload.auth_time > now() / 1000 ||
          payload.sub_type !== undefined || (payload.sub_profile !== undefined && payload.sub_profile !== "user")) return null;
      return { subject: session.data.user.id, sessionId: session.data.sessionId, expiresAt: payload.exp * 1000, accessToken: session.data.accessToken };
    };
    try {
      return await Promise.race([
        work().catch(() => null),
        new Promise<null>(resolve => { timer = setTimeout(() => { controller.abort(); resolve(null); }, 5000); }),
      ]);
    } catch { return null; }
    finally { if (timer) clearTimeout(timer); controller.abort(); }
  };
}
