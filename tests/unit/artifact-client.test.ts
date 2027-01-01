import { describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { ArtifactDeliveryClient } from "../../src/lib/factory/artifact-client";
import { artifactComparison, decodeArtifactRequest, encodeArtifactRequest } from "../../src/lib/domain/artifact-delivery";
import { syntheticPng } from "../fixtures/evidence-png";

const png = syntheticPng();
const input = { teamId: "teamfixture", runId: "runfixture", step: 0, digest: createHash("sha256").update(new Uint8Array(png)).digest("hex"), purpose: "upload" as const };
const status = { teamId: input.teamId, runId: input.runId, step: 0, evidenceId: "evidencefixture", state: "quarantined" };
const request = (client: ArtifactDeliveryClient) => decodeArtifactRequest(new URL(client.approval().url).searchParams.get("request")!);

describe("artifact machine transport", () => {
  it("keeps the random bearer proof out of serialized state and public approval URLs", async () => {
    const http = vi.fn<typeof fetch>().mockResolvedValue(Response.json(status));
    const client = new ArtifactDeliveryClient("https://app.example", "https://synthetic.convex.site", input, http);
    const descriptor = request(client);
    expect(decodeArtifactRequest(encodeArtifactRequest(descriptor))).toEqual(descriptor);
    expect(client.approval().comparison).toBe(artifactComparison(descriptor.requestHash));
    expect(JSON.stringify(client)).toBe("{}");
    await client.upload({ ...input, png, authorizeQuarantine: true, acknowledgeAdminAccess: true });
    const init = http.mock.calls[0][1]!;
    const proof = new Headers(init.headers).get("authorization")!.slice(7);
    expect(client.approval().url).not.toContain(proof);
    expect(descriptor.requestHash).toBe(createHash("sha256").update(proof).digest("hex"));
    expect(init).toMatchObject({ method: "POST", body: png, redirect: "error", credentials: "omit", cache: "no-store" });
    expect(http).toHaveBeenCalledTimes(1);
  });
  it("rejects insecure/nonlocal origins, credentials, paths and unexpected API hosts before sending", () => {
    for (const value of ["http://public.example", "https://user:pass@app.example", "https://app.example/path", "https://app.example/?token=x"]) expect(() => new ArtifactDeliveryClient(value, "https://synthetic.convex.site", input)).toThrow();
    for (const value of ["https://wrong.example", "http://public.convex.site", "https://synthetic.convex.site/path"]) expect(() => new ArtifactDeliveryClient("https://app.example", value, input)).toThrow();
  });
  it("rejects switched scope, changed bytes or missing approval before transport", async () => {
    const http = vi.fn<typeof fetch>();
    const client = new ArtifactDeliveryClient("https://app.example", "https://synthetic.convex.site", input, http);
    const upload = { ...input, png, authorizeQuarantine: true as const, acknowledgeAdminAccess: true as const };
    await expect(client.upload({ ...upload, runId: "other" })).rejects.toThrow();
    await expect(client.upload({ ...upload, png: syntheticPng({ pixel: [255, 0, 0] }) })).rejects.toThrow();
    await expect(client.upload({ ...upload, authorizeQuarantine: false as unknown as true })).rejects.toThrow();
    expect(http).not.toHaveBeenCalled();
  });
  it("sends only a metadata request for read-only recovery and cannot load plan/pixels", async () => {
    const http = vi.fn<typeof fetch>().mockResolvedValue(Response.json(null));
    const client = new ArtifactDeliveryClient("https://app.example", "https://synthetic.convex.site", { ...input, purpose: "reconcile" }, http);
    await expect(client.context()).rejects.toThrow();
    await expect(client.upload({ ...input, png, authorizeQuarantine: true, acknowledgeAdminAccess: true })).rejects.toThrow();
    expect(await client.lookup(input)).toBeNull();
    expect(http).toHaveBeenCalledTimes(1);
    expect(http.mock.calls[0][0]).toBe("https://synthetic.convex.site/worker-artifacts/status");
    expect(http.mock.calls[0][1]?.body).toBe("{}");
  });
  it("rejects oversized, malformed, foreign and uncertain responses without retries or raw errors", async () => {
    for (const value of [() => Promise.reject(new Error("sensitive provider payload")), () => Promise.resolve(Response.json({ ...status, teamId: "foreign" })), () => Promise.resolve(new Response("x".repeat(32769))), () => Promise.resolve(new Response("not json")), () => Promise.resolve(Response.json({ error: "secret" }, { status: 503 }))]) {
      const http = vi.fn<typeof fetch>().mockImplementation(value);
      const client = new ArtifactDeliveryClient("https://app.example", "https://synthetic.convex.site", input, http);
      await expect(client.upload({ ...input, png, authorizeQuarantine: true, acknowledgeAdminAccess: true })).rejects.toThrow();
      expect(http).toHaveBeenCalledTimes(1);
    }
  });
});
