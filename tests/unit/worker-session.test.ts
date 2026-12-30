import { beforeAll, describe, expect, it } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import { verifyWorkerSession } from "../../src/lib/integrations/worker-session";

describe("worker session validation with synthetic locally signed JWTs", () => {
  let keys: Awaited<ReturnType<typeof generateKeyPair>>;
  beforeAll(async () => { keys = await generateKeyPair("RS256"); });
  const clientId = "client_synthetic";
  async function fixture(overrides: Record<string, unknown> = {}) {
    const token = await new SignJWT({ sub: "user_synthetic", sid: "sid_synthetic", auth_time: Math.floor(Date.now() / 1000), iss: `https://api.workos.com/user_management/${clientId}`, exp: Math.floor(Date.now() / 1000) + 600, ...overrides }).setProtectedHeader({ alg: "RS256" }).sign(keys.privateKey);
    return { user: { id: "user_synthetic" }, sessionId: "sid_synthetic", accessToken: token };
  }
  it("accepts a verified user session and derives its expiration", async () => {
    const session = await fixture();
    const result = await verifyWorkerSession(session, clientId, async () => keys.publicKey);
    expect(result?.sessionId).toBe("sid_synthetic");
    expect(result?.expiresAt).toBeGreaterThan(Date.now() + 500_000);
  });
  it.each([
    { iss: "https://evil.reprorelay.dev" },
    { aud: "client_different" },
    { sub: "user_other" },
    { sid: "sid_other" },
    { exp: 1 },
    { exp: undefined },
    { auth_time: undefined },
    { sub_type: "agent" },
    { sub_profile: "widget" },
    { iss: "https://api.workos.com/" },
  ])("rejects invalid identity, issuer, audience, token type or expiry: %j", async (claims) => {
    await expect(verifyWorkerSession(await fixture(claims), clientId, async () => keys.publicKey)).rejects.toThrow("UNAUTHENTICATED");
  });
  it("requires the expected audience for the legacy issuer", async () => {
    const session = await fixture({ iss: "https://api.workos.com/", aud: clientId });
    expect((await verifyWorkerSession(session, clientId, async () => keys.publicKey))?.subject).toBe("user_synthetic");
  });
  it("rejects an untrusted signing key without returning provider details", async () => {
    const other = await generateKeyPair("RS256");
    await expect(verifyWorkerSession(await fixture(), clientId, async () => other.publicKey)).rejects.toThrow("UNAUTHENTICATED");
  });
  it("never treats an absent browser session as a worker identity", async () => {
    expect(await verifyWorkerSession({ user: null }, clientId, async () => keys.publicKey)).toBeNull();
  });
});
