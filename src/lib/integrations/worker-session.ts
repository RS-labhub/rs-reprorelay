import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { WorkerError } from "../domain/worker";
import type { WorkerSession } from "../factory/worker-broker";

interface BrowserSession { user: { id: string } | null; sessionId?: string; accessToken?: string }
const keySets = new Map<string, JWTVerifyGetKey>();

/** Verify again at this credential boundary. getTokenClaims only decodes, so it cannot establish expiry here. */
export async function verifyWorkerSession(session: BrowserSession, clientId: string | undefined, testKey?: JWTVerifyGetKey): Promise<WorkerSession | null> {
  if (!session.user || !session.accessToken || !session.sessionId) return null;
  try {
    if (!clientId || !/^client_[A-Za-z0-9]+$/.test(clientId)) throw new Error();
    let key = testKey ?? keySets.get(clientId);
    if (!key) {
      key = createRemoteJWKSet(new URL(`https://api.workos.com/sso/jwks/${clientId}`), { timeoutDuration: 5000 });
      keySets.clear();
      keySets.set(clientId, key);
    }
    const issuer = `https://api.workos.com/user_management/${clientId}`;
    const { payload } = await jwtVerify(session.accessToken, key, { algorithms: ["RS256"], issuer: [issuer, "https://api.workos.com/"], requiredClaims: ["sub", "sid", "exp", "auth_time"] });
    const audienceMatches = payload.aud === clientId || (Array.isArray(payload.aud) && payload.aud.includes(clientId));
    if ((payload.iss === "https://api.workos.com/" || payload.aud !== undefined) && !audienceMatches) throw new Error();
    if (payload.sub !== session.user.id || payload.sid !== session.sessionId || typeof payload.exp !== "number" ||
        !Number.isFinite(payload.exp) || typeof payload.auth_time !== "number" || payload.sub_type !== undefined ||
        (payload.sub_profile !== undefined && payload.sub_profile !== "user")) throw new Error();
    return { subject: payload.sub, sessionId: session.sessionId, accessToken: session.accessToken, expiresAt: payload.exp * 1000 };
  } catch { throw new WorkerError("UNAUTHENTICATED"); }
}
