export function authConfigured(): boolean {
  return Boolean(process.env.WORKOS_CLIENT_ID && process.env.WORKOS_API_KEY &&
    process.env.WORKOS_COOKIE_PASSWORD && process.env.WORKOS_COOKIE_PASSWORD.length >= 32 &&
    process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI);
}

export function configurationSummary() {
  return {
    convex: process.env.NEXT_PUBLIC_CONVEX_URL ? "configured_not_verified" : "needs_configuration",
    worker: process.env.REPRORELAY_ENABLE_WORKER_BROKER === "true" ? "local_broker_opted_in_not_verified" : "local_broker_disabled",
    workos: authConfigured() ? "configured_not_verified" : "needs_configuration",
    anchor: process.env.ANCHORBROWSER_API_KEY ?
      (process.env.REPRORELAY_ENABLE_ANCHOR === "true" ? "configured_opted_in_not_verified" : "configured_execution_disabled") : "needs_configuration",
    mastra: "local_deterministic_workflow",
    daytona: "devcontainer_only_not_provisioned",
  };
}
