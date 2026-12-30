import { describe, expect, it } from "vitest";
import { displayName } from "../../src/lib/domain/display-name";

describe("account display name", () => {
  it("uses the full given and family name", () => {
    expect(displayName({ firstName: "Alex", lastName: "Morgan Rivera" })).toBe("Alex Morgan Rivera");
  });
  it("normalizes whitespace without truncating or inventing name parts", () => {
    expect(displayName({ firstName: "  Alex  Lee ", lastName: " Morgan   Rivera  " })).toBe("Alex Lee Morgan Rivera");
    expect(displayName({ firstName: null, lastName: "Rivera" })).toBe("Rivera");
    expect(displayName({ firstName: "Alex", lastName: null })).toBe("Alex");
    const longName = "Alexandria ".repeat(20).trim();
    expect(displayName({ firstName: longName, lastName: "Rivera" })).toBe(`${longName} Rivera`);
  });
  it("uses a neutral fallback when no name is available", () => {
    expect(displayName(null)).toBe("Your account");
    expect(displayName(undefined)).toBe("Your account");
    expect(displayName({ firstName: " ", lastName: "" })).toBe("Your account");
  });
});
