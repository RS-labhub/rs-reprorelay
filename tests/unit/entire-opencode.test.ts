import { readFileSync } from "node:fs";
import { win32 } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

const pluginSource = readFileSync(".opencode/plugin/entire.ts", "utf8");
const sourceFile = ts.createSourceFile("entire.ts", pluginSource, ts.ScriptTarget.Latest, true);
const hookFunction = sourceFile.statements.find(
  (statement): statement is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(statement) && statement.name?.text === "hookCmd",
);
if (!hookFunction) throw new Error("Entire hook command builder is missing");
const hookScript = ts.transpileModule(hookFunction.getText(sourceFile), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText;

const legacyEntry = sourceFile.statements.find(statement =>
  ts.isVariableStatement(statement) && statement.declarationList.declarations.some(declaration =>
    ts.isIdentifier(declaration.name) && declaration.name.text === "EntirePlugin"),
);
const modernEntry = sourceFile.statements.find(statement =>
  ts.isFunctionDeclaration(statement) && statement.name?.text === "entireSetup",
);
if (!legacyEntry || !modernEntry) throw new Error("Entire OpenCode entry points are missing");

function enterPlugin(name: "EntirePlugin" | "entireSetup", environment: Record<string, string>, argument: object, shadowedByLegacyCopy = () => true): Promise<unknown> {
  const statement = name === "EntirePlugin" ? legacyEntry! : modernEntry!;
  const script = ts.transpileModule(statement.getText(sourceFile), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  return runInNewContext(`${script}\n${name}(argument)`, {
    process: { env: environment }, argument, shadowedByLegacyCopy,
  }) as Promise<unknown>;
}

describe("opt-in Entire capture for OpenCode", () => {
  it.each<Record<string, string>>([{}, { REPRORELAY_ENTIRE_OPENCODE_CAPTURE: "0" }, { REPRORELAY_ENTIRE_OPENCODE_CAPTURE: "false" }])("skips the legacy plugin before lifecycle setup (%j)", async environment => {
    const shadowed = vi.fn(() => true);
    await expect(enterPlugin("EntirePlugin", environment, { directory: "fixture" }, shadowed)).resolves.toEqual({});
    expect(shadowed).not.toHaveBeenCalled();
  });

  it.each<Record<string, string>>([{}, { REPRORELAY_ENTIRE_OPENCODE_CAPTURE: "0" }, { REPRORELAY_ENTIRE_OPENCODE_CAPTURE: "false" }])("skips modern session access and subscriptions (%j)", async environment => {
    const context = { get session(): never { throw new Error("Session access must remain disabled"); } };
    await expect(enterPlugin("entireSetup", environment, context)).resolves.toBeUndefined();
  });

  it("allows explicit opt-in to reach the existing legacy setup", async () => {
    const shadowed = vi.fn(() => true);
    await enterPlugin("EntirePlugin", { REPRORELAY_ENTIRE_OPENCODE_CAPTURE: "1" }, { directory: "fixture" }, shadowed);
    expect(shadowed).toHaveBeenCalledOnce();
  });

  it("allows explicit opt-in to reach the existing modern context check", async () => {
    const readSession = vi.fn(() => undefined);
    await enterPlugin("entireSetup", { REPRORELAY_ENTIRE_OPENCODE_CAPTURE: "1" }, { get session() { return readSession(); } });
    expect(readSession).toHaveBeenCalledOnce();
  });
});

function command(platform: string, env: Record<string, string>, files: string[]): string[] {
  // Evaluate only the installed command builder, never the plugin lifecycle or real hooks.
  return runInNewContext(`${hookScript}\nhookCmd("turn-start")`, {
    process: { platform, env },
    existsSync: (path: string) => files.includes(path),
    win32,
  }) as string[];
}

describe("Entire OpenCode hook shell resolution", () => {
  it("finds Git for Windows when sh is absent from PATH", () => {
    const shell = "C:\\Program Files\\Git\\bin\\sh.exe";
    expect(command("win32", {}, [shell])[0]).toBe(shell);
  });

  it("preserves an existing Windows PATH shell before common installation paths", () => {
    const shell = "D:\\Tools With Spaces\\sh.exe";
    expect(command("win32", { PATH: "D:\\Tools With Spaces;C:\\Windows" }, [shell])[0]).toBe(shell);
  });

  it("supports per-user Git installations and mixed-case Windows Path", () => {
    const shell = "C:\\Users\\fixture\\AppData\\Local\\Programs\\Git\\bin\\sh.exe";
    expect(command("win32", { LOCALAPPDATA: "C:\\Users\\fixture\\AppData\\Local" }, [shell])[0]).toBe(shell);
    const pathShell = "D:\\PortableGit\\bin\\sh.exe";
    expect(command("win32", { Path: "D:\\PortableGit\\bin" }, [pathShell])[0]).toBe(pathShell);
  });

  it("honors a non-default Program Files location", () => {
    const shell = "D:\\Applications\\Git\\bin\\sh.exe";
    expect(command("win32", { ProgramFiles: "D:\\Applications" }, [shell])[0]).toBe(shell);
  });

  it("keeps the POSIX command and missing-shell fallback unchanged", () => {
    const expected = ["sh", "-c", "if ! command -v entire >/dev/null 2>&1; then exit 0; fi; exec entire hooks opencode turn-start"];
    expect(command("linux", {}, [])).toEqual(expected);
    expect(command("darwin", {}, [])).toEqual(expected);
    expect(command("win32", {}, [])).toEqual(expected);
  });
});
