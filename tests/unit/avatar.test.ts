import { expect, it } from "vitest";
import { createAvatar } from "inkfolk";
import { avatarWords, defaultAvatar, nextAvatar, storedAvatar } from "../../src/lib/domain/avatar";

const names = { firstName: "Synthetic", lastName: "Developer" };
it("uses the full name by default and cycles through first, last, words, then random faces", () => {
  let choice = defaultAvatar(names);
  expect(choice).toEqual({ seed: "Synthetic Developer", source: "full" });
  const random = () => "synthetic-random-001";
  const seeds: string[] = [];
  for (let index = 0; index < 6; index++) { choice = nextAvatar(choice, names, random); seeds.push(choice.seed); }
  expect(seeds).toEqual(["Synthetic", "Developer", ...avatarWords, "synthetic-random-001"]);
  expect(choice.source).toBe("random");
});
it("skips missing or duplicate name variations and handles unnamed accounts", () => {
  expect(nextAvatar(defaultAvatar({ firstName: "Solo" }), { firstName: "Solo" }, () => "random")).toEqual({ source: "word", seed: avatarWords[0] });
  expect(defaultAvatar({}).seed).toBe(avatarWords[0]);
  expect(defaultAvatar({ name: "  Example   Person " }).seed).toBe("Example Person");
});
it("ignores corrupt, oversized or arbitrary-style metadata", () => {
  for (const value of ["{", "x".repeat(1000), JSON.stringify({ seed: "safe", source: "photo", url: "https://example.test/image" })]) {
    expect(storedAvatar({ reprorelay_avatar_v1: value }, names)).toEqual(defaultAvatar(names));
  }
  expect(storedAvatar({ reprorelay_avatar_v1: JSON.stringify({ seed: "Saved face", source: "word" }) }, names).seed).toBe("Saved face");
});
it("renders stable Doodle artwork locally with no animation or external references", () => {
  const render = (seed: string) => createAvatar({ style: "doodle", seed, motion: false, size: 112 });
  const first = render(defaultAvatar(names).seed);
  expect(first).toBe(render(defaultAvatar(names).seed));
  expect(first).not.toBe(render("Another face"));
  expect(first).toContain("<svg");
  expect(first).not.toMatch(/<script|<animate|<image|@import|href="https?:/);
});
