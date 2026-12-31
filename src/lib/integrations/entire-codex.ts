import { spawnSync } from "node:child_process";

type HookProcess = (
  command: string,
  args: string[],
  options: { env: NodeJS.ProcessEnv; stdio: "inherit"; windowsHide: true },
) => { status: number | null; error?: Error };

const events = new Set([
  "session-start", "user-prompt-submit", "post-tool-use", "stop",
  "session-end", "subagent-start", "subagent-stop",
]);

export function runEntireCodexHook(
  command: string[],
  environment: NodeJS.ProcessEnv = process.env,
  execute: HookProcess = spawnSync,
): number {
  // Ordinary sessions return before reading input or invoking Entire.
  if (environment.REPRORELAY_ENTIRE_CODEX_CAPTURE !== "1") return 0;
  const [executable, namespace, agent, event] = command;
  if (command.length !== 4 || executable !== "entire" || namespace !== "hooks" || agent !== "codex" || !events.has(event)) return 2;

  try {
    const result = execute("entire", ["hooks", "codex", event], {
      env: { ...environment, NoDefaultCurrentDirectoryInExePath: "1" },
      stdio: "inherit",
      windowsHide: true,
    });
    return result.error ? 1 : result.status ?? 1;
  } catch {
    return 1;
  }
}
