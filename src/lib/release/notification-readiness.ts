type Readiness = { ready: true; functionCount: number } | { ready: false; reason: "invalid_metadata" | "backend_mismatch" | "missing_function" | "invalid_contract" };
type Field = { fieldType: { type: string; tableName?: string }; optional: boolean };

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Release evidence is scoped to the exact frontend backend and public contracts. */
export function notificationReadiness(metadata: unknown, expectedBackend: string): Readiness {
  if (!object(metadata) || typeof metadata.url !== "string" || !Array.isArray(metadata.functions)) return { ready: false, reason: "invalid_metadata" };
  try {
    const expected = new URL(expectedBackend);
    if (expected.protocol !== "https:" || expected.username || expected.password || expected.search || expected.hash || expected.pathname !== "/" || new URL(metadata.url).origin !== expected.origin) return { ready: false, reason: "backend_mismatch" };
  } catch { return { ready: false, reason: "backend_mismatch" }; }
  const required: { name: string; kind: string; fields: Record<string, Field> }[] = [
    { name: "notifications:list", kind: "Query", fields: { teamId: { fieldType: { type: "id", tableName: "teams" }, optional: false } } },
    { name: "notifications:setRead", kind: "Mutation", fields: { teamId: { fieldType: { type: "id", tableName: "teams" }, optional: false }, notificationId: { fieldType: { type: "id", tableName: "notifications" }, optional: false }, read: { fieldType: { type: "boolean" }, optional: false } } },
  ];
  for (const contract of required) {
    const matches = metadata.functions.filter(fn => object(fn) && typeof fn.identifier === "string" && fn.identifier.replace(/\.js:/, ":") === contract.name);
    if (matches.length === 0) return { ready: false, reason: "missing_function" };
    const fn = matches[0];
    if (matches.length !== 1 || !object(fn) || fn.functionType !== contract.kind || !object(fn.visibility) || fn.visibility.kind !== "public" || !object(fn.args) || fn.args.type !== "object" || !object(fn.args.value)) return { ready: false, reason: "invalid_contract" };
    const fields = fn.args.value;
    if (Object.keys(fields).sort().join(",") !== Object.keys(contract.fields).sort().join(",")) return { ready: false, reason: "invalid_contract" };
    for (const [name, expected] of Object.entries(contract.fields)) {
      const field = fields[name];
      if (!object(field) || field.optional !== false || !object(field.fieldType) || field.fieldType.type !== expected.fieldType.type || field.fieldType.tableName !== expected.fieldType.tableName) return { ready: false, reason: "invalid_contract" };
    }
  }
  return { ready: true, functionCount: metadata.functions.length };
}

export function hostedBuild(environment: Readonly<Record<string, string | undefined>>): boolean {
  return environment.VERCEL === "1" || environment.NETLIFY === "true" || environment.CF_PAGES === "1" || environment.REPRORELAY_HOSTED_BUILD === "true";
}

export function frontendBuildAllowed(environment: Readonly<Record<string, string | undefined>>): boolean {
  return !hostedBuild(environment) || environment.REPRORELAY_RELEASE_BUILD === "true";
}
