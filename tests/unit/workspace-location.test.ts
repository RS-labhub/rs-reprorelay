import { describe, expect, it } from "vitest";
import { parseWorkspaceLocation } from "../../src/lib/domain/workspace-location";

describe("workspace URL selection", () => {
  it("restores the factory section without accepting unrelated report or run selections", () => {
    expect(parseWorkspaceLocation({ team: "team_1", tab: "factory", report: "report_1", run: "run_1" })).toEqual({ team: "team_1", section: "factory", reportId: undefined, runId: undefined });
  });
  it("restores only the record relevant to the selected team section", () => {
    expect(parseWorkspaceLocation({ team: "team_1", tab: "reports", report: "report_1", run: "run_1" })).toEqual({ team: "team_1", section: "reports", reportId: "report_1", runId: undefined });
    expect(parseWorkspaceLocation({ team: "team_1", tab: "queue", report: "report_1", run: "run_1" })).toEqual({ team: "team_1", section: "queue", reportId: undefined, runId: "run_1" });
  });
  it("rejects duplicate, oversized and malformed IDs without interpreting them as navigation", () => {
    for (const team of [["team_1", "team_2"], "x".repeat(129), "../another", "<script>", ""]) {
      const location = parseWorkspaceLocation({ team, tab: "runs", run: "run_1" });
      expect(location.team).toBe("");
      expect(location.runId).toBeUndefined();
    }
    expect(parseWorkspaceLocation({ team: "team_1", tab: ["runs", "reports"], run: "run_1" }).section).toBe("overview");
  });
  it("ignores records outside report, queue and run views", () => {
    for (const tab of ["overview", "factory", "access", "targets", "billing", "worker", "unknown"]) {
      const location = parseWorkspaceLocation({ team: "team_1", tab, report: "report_1", run: "run_1" });
      expect(location.reportId).toBeUndefined();
      expect(location.runId).toBeUndefined();
    }
    expect(parseWorkspaceLocation({ team: "team_1", tab: "runs", run: ["run_1", "run_2"] }).runId).toBeUndefined();
  });
});
