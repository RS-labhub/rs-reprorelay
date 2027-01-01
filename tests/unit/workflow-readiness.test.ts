import { describe, expect, it } from "vitest";
import { independentTeams, readinessRequestAllowed } from "../live/workflow-readiness-policy";

const app = "http://localhost:3000";
const backend = "https://backend.convex.cloud";
const member = (id: string, role: string) => ({ team: { _id: id }, role });

describe("no-spend workflow readiness", () => {
  it("blocks provider creation, application writes and backend mutations while allowing ordinary sign-in and reads", () => {
    for (const url of ["https://api.anchorbrowser.io/v1/sessions", `${app}/api/worker/pair`, `${app}/api/workspace/worker/approve`, `${backend}/api/mutation`, `${backend}/api/action`, `${app}/app`]) {
      expect(readinessRequestAllowed(url, "POST", app, backend)).toBe(false);
    }
    expect(readinessRequestAllowed(`${app}/auth/start?mode=sign-in&method=email`, "POST", app, backend)).toBe(true);
    expect(readinessRequestAllowed(`${app}/auth/start?mode=sign-up&method=email`, "POST", app, backend)).toBe(false);
    expect(readinessRequestAllowed(`${app}/auth/start?mode=sign-in&method=password`, "POST", app, backend)).toBe(false);
    expect(readinessRequestAllowed(`${backend}/api/query`, "POST", app, backend)).toBe(true);
    expect(readinessRequestAllowed(`${app}/api/workspace`, "GET", app, backend)).toBe(true);
    expect(readinessRequestAllowed("https://api.anchorbrowser.io/v1/sessions", "GET", app, backend)).toBe(false);
    expect(readinessRequestAllowed("https://api.anchorbrowser.io/v1/sessions/id", "DELETE", app, backend)).toBe(false);
    expect(readinessRequestAllowed("invalid", "GET", app, backend)).toBe(false);
    expect(readinessRequestAllowed("https://user:password@example.org", "GET", app, backend)).toBe(false);
  });

  it("does not infer independent authorization from account count, a viewer, a different team or unknown roles", () => {
    expect(independentTeams("same", "same", [member("a", "owner")], [member("a", "owner")])).toEqual([]);
    expect(independentTeams("a", "b", [member("a", "owner")], [member("a", "viewer")])).toEqual([]);
    expect(independentTeams("a", "b", [member("a", "developer")], [member("b", "owner")])).toEqual([]);
    expect(independentTeams("a", "b", [member("a", "developer")], [member("a", "developer")])).toEqual([]);
    expect(independentTeams("a", "b", [member("a", "superadmin")], [member("a", "owner")])).toEqual([]);
    expect(independentTeams("a", "b", [{ team: null, role: "owner" }], [member("a", "owner")])).toEqual([]);
  });

  it("recognizes a current shared developer/admin pair in either direction without granting approval", () => {
    expect(independentTeams("a", "b", [member("a", "developer")], [member("a", "owner")])).toEqual(["a"]);
    expect(independentTeams("a", "b", [member("a", "admin")], [member("a", "developer")])).toEqual(["a"]);
  });
});
