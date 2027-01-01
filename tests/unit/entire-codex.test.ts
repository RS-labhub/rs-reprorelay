import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { runEntireCodexHook } from "../../src/lib/integrations/entire-codex";

function nativeCommand(event: string | undefined): string[] {
  return ["entire", "hooks", "codex", ...(event === undefined ? [] : [event])];
}

describe("opt-in Entire capture for Codex", () => {
  it.each([".", "src"])("runs the consolidated entry point without recording from %s", directory => {
    const result = spawnSync("bun", ["run", "--silent", "entire:codex-hook", ...nativeCommand("session-start")], {
      cwd: resolve(directory),
      env: { ...process.env, REPRORELAY_ENTIRE_CODEX_CAPTURE: "" },
      encoding: "utf8",
      windowsHide: true,
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe("");
    expect(result.stderr).toBe("");
  });

  it("validates arguments when the consolidated entry point is invoked directly", () => {
    const result = spawnSync("bun", ["run", "--silent", "entire:codex-hook", ...nativeCommand("invalid")], {
      env: { ...process.env, REPRORELAY_ENTIRE_CODEX_CAPTURE: "1" },
      encoding: "utf8",
      windowsHide: true,
    });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("Entire capture could not process this hook.");
  });

  it.each([undefined, "", "0", "false", "true"])("does not invoke Entire without explicit opt-in (%s)", capture => {
    const execute = vi.fn(() => ({ status: 0 }));
    const environment = { NODE_ENV: "test" as const, ...(capture === undefined ? {} : { REPRORELAY_ENTIRE_CODEX_CAPTURE: capture }) };
    expect(runEntireCodexHook(nativeCommand("session-start"), environment, execute)).toBe(0);
    expect(execute).not.toHaveBeenCalled();
  });

  it("forwards the native event and inherited input only for the opted-in process", () => {
    const execute = vi.fn(() => ({ status: 0 }));
    const environment = { NODE_ENV: "test" as const, REPRORELAY_ENTIRE_CODEX_CAPTURE: "1", PATH: "fixture-path" };
    expect(runEntireCodexHook(nativeCommand("user-prompt-submit"), environment, execute)).toBe(0);
    expect(execute).toHaveBeenCalledExactlyOnceWith("entire", ["hooks", "codex", "user-prompt-submit"], {
      env: { ...environment, NoDefaultCurrentDirectoryInExePath: "1" },
      stdio: "inherit",
      windowsHide: true,
    });
    expect(environment).not.toHaveProperty("NoDefaultCurrentDirectoryInExePath");
  });

  it.each([undefined, "unknown", "stop & other-command"])("rejects unsupported events before execution (%s)", event => {
    const execute = vi.fn(() => ({ status: 0 }));
    expect(runEntireCodexHook(nativeCommand(event), { NODE_ENV: "test", REPRORELAY_ENTIRE_CODEX_CAPTURE: "1" }, execute)).toBe(2);
    expect(execute).not.toHaveBeenCalled();
  });

  it("surfaces a native hook failure", () => {
    expect(runEntireCodexHook(nativeCommand("stop"), { NODE_ENV: "test", REPRORELAY_ENTIRE_CODEX_CAPTURE: "1" }, () => ({ status: 7 }))).toBe(7);
  });

  it.each([
    ["other-command", "hooks", "codex", "stop"],
    ["entire", "other-operation", "codex", "stop"],
    ["entire", "hooks", "opencode", "stop"],
    ["entire", "hooks", "codex", "stop", "extra"],
  ])("accepts only the fixed Codex handler command (%j)", (...command) => {
    const execute = vi.fn(() => ({ status: 0 }));
    expect(runEntireCodexHook(command, { NODE_ENV: "test", REPRORELAY_ENTIRE_CODEX_CAPTURE: "1" }, execute)).toBe(2);
    expect(execute).not.toHaveBeenCalled();
  });

  it("keeps opted-in launches separate from shared background services", () => {
    const { scripts } = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };
    expect(scripts["codex:tracked"]).toBe("REPRORELAY_ENTIRE_CODEX_CAPTURE=1 codex --no-daemon");
    expect(scripts["opencode:tracked"]).toBe("REPRORELAY_ENTIRE_OPENCODE_CAPTURE=1 opencode --standalone");
  });

  it("surfaces a missing or terminated hook process", () => {
    const environment = { NODE_ENV: "test" as const, REPRORELAY_ENTIRE_CODEX_CAPTURE: "1" };
    expect(runEntireCodexHook(nativeCommand("stop"), environment, () => ({ status: null, error: new Error("unavailable") }))).toBe(1);
    expect(runEntireCodexHook(nativeCommand("stop"), environment, () => ({ status: null }))).toBe(1);
    expect(runEntireCodexHook(nativeCommand("stop"), environment, () => { throw new Error("unavailable"); })).toBe(1);
  });

  it("routes every project Codex event through the opt-in guard", () => {
    const configuration = JSON.parse(readFileSync(".codex/hooks.json", "utf8")) as {
      hooks: Record<string, { hooks: { command: string }[] }[]>;
    };
    const events = {
      SessionStart: "session-start",
      UserPromptSubmit: "user-prompt-submit",
      PostToolUse: "post-tool-use",
      Stop: "stop",
      SessionEnd: "session-end",
      SubagentStart: "subagent-start",
      SubagentStop: "subagent-stop",
    };
    expect(Object.keys(configuration.hooks).sort()).toEqual(Object.keys(events).sort());
    for (const [event, nativeEvent] of Object.entries(events)) {
      const commands = configuration.hooks[event].flatMap(group => group.hooks.map(hook => hook.command));
      expect(commands).toEqual([`bun run --silent entire:codex-hook entire hooks codex ${nativeEvent}`]);
    }
  });
});
