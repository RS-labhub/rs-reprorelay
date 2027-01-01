import { describe, expect, it } from "vitest";
import { frontendBuildAllowed, notificationReadiness } from "../../src/lib/release/notification-readiness";

const backend = "https://synthetic-release.convex.cloud";
const id = (tableName: string) => ({ fieldType: { type: "id", tableName }, optional: false });
const spec = () => ({ url: backend, functions: [
  { identifier: "notifications.js:list", functionType: "Query", visibility: { kind: "public" }, args: { type: "object", value: { teamId: id("teams") } } },
  { identifier: "notifications.js:setRead", functionType: "Mutation", visibility: { kind: "public" }, args: { type: "object", value: { teamId: id("teams"), notificationId: id("notifications"), read: { fieldType: { type: "boolean" }, optional: false } } } },
] });

describe("notification release readiness", () => {
  it("accepts the installed public contracts on the exact frontend backend", () => {
    expect(notificationReadiness(spec(), backend)).toEqual({ ready: true, functionCount: 2 });
  });

  it.each([0, 1])("blocks publication when required function %s is missing", index => {
    const data = spec(); data.functions.splice(index, 1);
    expect(notificationReadiness(data, backend)).toEqual({ ready: false, reason: "missing_function" });
  });

  it.each(["http://synthetic-release.convex.cloud", "https://other.convex.cloud", "https://name:private@synthetic-release.convex.cloud", `${backend}?private=value`, `${backend}/path`])("rejects a mismatched or invalid frontend backend", url => {
    expect(notificationReadiness(spec(), url)).toEqual({ ready: false, reason: "backend_mismatch" });
  });

  it.each([null, {}, { url: backend, functions: {} }])("rejects malformed metadata without assuming readiness", data => {
    expect(notificationReadiness(data, backend)).toEqual({ ready: false, reason: "invalid_metadata" });
  });

  it.each(["internal", "private"])("does not accept a %s notification function", kind => {
    const data = spec(); data.functions[0].visibility.kind = kind;
    expect(notificationReadiness(data, backend)).toEqual({ ready: false, reason: "invalid_contract" });
  });

  it("rejects wrong function kinds, duplicate names and changed validators", () => {
    const wrongKind = spec(); wrongKind.functions[1].functionType = "Query";
    const duplicate = spec(); duplicate.functions.push(duplicate.functions[0]);
    const wrongTable = spec(); wrongTable.functions[0].args.value.teamId.fieldType.tableName = "reports";
    const optional = spec(); optional.functions[0].args.value.teamId.optional = true;
    for (const data of [wrongKind, duplicate, wrongTable, optional]) expect(notificationReadiness(data, backend)).toEqual({ ready: false, reason: "invalid_contract" });
  });
});

describe("hosted frontend publication", () => {
  it("allows ordinary local and CI validation builds without a backend deployment", () => {
    expect(frontendBuildAllowed({})).toBe(true);
    expect(frontendBuildAllowed({ CI: "true" })).toBe(true);
  });

  it.each([{ VERCEL: "1" }, { NETLIFY: "true" }, { CF_PAGES: "1" }, { REPRORELAY_HOSTED_BUILD: "true" }])("requires the coordinated release build on hosted platforms", environment => {
    expect(frontendBuildAllowed(environment)).toBe(false);
    expect(frontendBuildAllowed({ ...environment, REPRORELAY_RELEASE_BUILD: "true" })).toBe(true);
  });
});
