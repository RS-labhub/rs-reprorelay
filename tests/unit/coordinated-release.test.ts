import { describe, expect, it } from "vitest";
import { coordinatedRelease, type ReleaseRunner } from "../../src/lib/release/coordinated-release";

const backend = "https://synthetic-release.convex.cloud";
const environment = { REPRORELAY_RELEASE_APPROVED: "true", CONVEX_DEPLOY_KEY: "synthetic-test-only", NEXT_PUBLIC_CONVEX_URL: backend };
const field = (type: string, tableName?: string) => ({ fieldType: { type, ...(tableName ? { tableName } : {}) }, optional: false });
const installed = () => ({ url: backend, functions: [
  { identifier: "notifications.js:list", functionType: "Query", visibility: { kind: "public" }, args: { type: "object", value: { teamId: field("id", "teams") } } },
  { identifier: "notifications.js:setRead", functionType: "Mutation", visibility: { kind: "public" }, args: { type: "object", value: { teamId: field("id", "teams"), notificationId: field("id", "notifications"), read: field("boolean") } } },
] });

describe("coordinated hosted release", () => {
  it("builds with the selected backend and verifies installed notifications before returning success", async () => {
    const calls: string[][] = [];
    const run: ReleaseRunner = async (args, env) => {
      calls.push([...args]);
      expect(env.REPRORELAY_RELEASE_BUILD).toBe("true");
      expect(env.CI).toBe("1"); expect(env.VERCEL).toBe("0");
      return JSON.stringify(calls.length === 1 ? { url: backend, functions: [] } : installed());
    };
    await coordinatedRelease(environment, run);
    expect(calls).toEqual([["function-spec"], ["deploy", "--typecheck", "enable", "--cmd", "bun run build", "--cmd-url-env-var-name", "NEXT_PUBLIC_CONVEX_URL"], ["function-spec"]]);
  });

  it.each([{}, { ...environment, REPRORELAY_RELEASE_APPROVED: "false" }, { ...environment, CONVEX_DEPLOY_KEY: "" }, { ...environment, CONVEX_SELF_HOSTED_URL: "https://synthetic.invalid" }])("does not call a provider without approved complete release configuration", async env => {
    let calls = 0;
    await expect(coordinatedRelease(env, async () => { calls++; return ""; })).rejects.toThrow("RELEASE_CONFIGURATION_REQUIRED");
    expect(calls).toBe(0);
  });

  it("stops before deployment if selected metadata points at a different backend", async () => {
    let calls = 0;
    await expect(coordinatedRelease(environment, async () => { calls++; return JSON.stringify({ url: "https://other.convex.cloud", functions: [] }); })).rejects.toThrow("RELEASE_BACKEND_MISMATCH");
    expect(calls).toBe(1);
  });

  it("does not proceed to readiness checks or retry after a failed build/deploy", async () => {
    let calls = 0;
    await expect(coordinatedRelease(environment, async () => { calls++; if (calls === 2) throw new Error("Synthetic deploy failure"); return JSON.stringify(installed()); })).rejects.toThrow("Synthetic deploy failure");
    expect(calls).toBe(2);
  });

  it("fails the hosting command when deployment returns but required functions remain missing", async () => {
    let calls = 0;
    await expect(coordinatedRelease(environment, async () => { calls++; return JSON.stringify({ url: backend, functions: [] }); })).rejects.toThrow("RELEASE_NOTIFICATIONS_MISSING_FUNCTION");
    expect(calls).toBe(3);
  });

  it("fails publication when post-deploy contracts point at a different backend", async () => {
    let calls = 0;
    await expect(coordinatedRelease(environment, async () => { calls++; return JSON.stringify(calls < 3 ? installed() : { ...installed(), url: "https://other.convex.cloud" }); })).rejects.toThrow("RELEASE_NOTIFICATIONS_BACKEND_MISMATCH");
    expect(calls).toBe(3);
  });
});
