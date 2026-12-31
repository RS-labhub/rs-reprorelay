import { runEntireCodexHook } from "../src/lib/integrations/entire-codex";

const status = runEntireCodexHook(process.argv.slice(2));
if (status !== 0) {
  console.error("Entire capture could not process this hook. Check the Entire installation and local hook approval.");
}
process.exitCode = status;
