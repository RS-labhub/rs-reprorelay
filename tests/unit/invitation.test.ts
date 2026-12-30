import { describe, expect, it } from "vitest";
import { invitationHash, newInvitationSecret, parseInvitationInput, validInvitationSecret } from "../../src/lib/domain/invitation";

describe("invitation secret transport", () => {
  it("creates correctly sized secrets and hashes without using a URL query", async () => {
    const token = newInvitationSecret();
    expect(validInvitationSecret(token)).toBe(true);
    const hash = await invitationHash(token);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toBe(token);
    expect(await invitationHash(token)).toBe(hash);
    await expect(invitationHash("bad")).rejects.toThrow("INVALID_INVITATION");
  });
  it("accepts only a bounded code or a same-origin fragment-only join link", () => {
    const origin = "https://app.example", token = "a".repeat(64);
    expect(parseInvitationInput(token, origin)).toBe(token);
    expect(parseInvitationInput(`${origin}/join#${token}`, origin)).toBe(token);
    for (const value of [`${origin}/join?token=${token}`, `${origin}/other#${token}`, `https://other.example/join#${token}`, `https://user:pass@app.example/join#${token}`, "a".repeat(65)]) expect(parseInvitationInput(value, origin)).toBeNull();
  });
});
