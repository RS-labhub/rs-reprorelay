import { notificationReadiness } from "./notification-readiness";

export type ReleaseRunner = (args: readonly string[], environment: Readonly<Record<string, string | undefined>>) => Promise<string>;

/** Hosting publishes only after this command has built, synced and verified its backend. */
export async function coordinatedRelease(environment: Readonly<Record<string, string | undefined>>, run: ReleaseRunner): Promise<void> {
  if (environment.REPRORELAY_RELEASE_APPROVED !== "true" || !environment.CONVEX_DEPLOY_KEY || !environment.NEXT_PUBLIC_CONVEX_URL || environment.CONVEX_SELF_HOSTED_URL || environment.CONVEX_SELF_HOSTED_ADMIN_KEY) throw new Error("RELEASE_CONFIGURATION_REQUIRED");
  const expected = environment.NEXT_PUBLIC_CONVEX_URL;
  const target = new URL(expected);
  if (target.protocol !== "https:" || target.username || target.password || target.search || target.hash || target.pathname !== "/") throw new Error("RELEASE_BACKEND_MISMATCH");
  const env = { ...environment, CI: "1", VERCEL: "0", REPRORELAY_RELEASE_BUILD: "true" };
  const before: unknown = JSON.parse(await run(["function-spec"], env));
  const baseline = notificationReadiness(before, expected);
  if (!baseline.ready && ["invalid_metadata", "backend_mismatch"].includes(baseline.reason)) throw new Error("RELEASE_BACKEND_MISMATCH");
  await run(["deploy", "--typecheck", "enable", "--cmd", "bun run build", "--cmd-url-env-var-name", "NEXT_PUBLIC_CONVEX_URL"], env);
  const result = notificationReadiness(JSON.parse(await run(["function-spec"], env)), expected);
  if (!result.ready) throw new Error(`RELEASE_NOTIFICATIONS_${result.reason.toUpperCase()}`);
}
