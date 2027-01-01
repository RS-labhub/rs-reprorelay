import { z } from "zod";
import { planSchema } from "./plan";

export const PAIRING_TTL_MS = 120_000;
export const CAPABILITY_TTL_MS = 600_000;
export const BROWSER_BUDGET_MS = 150_000;
export const CLEANUP_BUDGET_MS = 60_000;
export const REPORT_BUDGET_MS = 15_000;
export const MIN_WORKER_LIFETIME_MS = BROWSER_BUDGET_MS + CLEANUP_BUDGET_MS + REPORT_BUDGET_MS + 20_000;
export const TOKEN_SAFETY_MS = 30_000;
export const workerSecretSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const workerIdSchema = z.string().regex(/^[A-Za-z0-9_-]{22}$/);
export const teamIdSchema = z.string().regex(/^[A-Za-z0-9]{1,64}$/);
export const workerRunSchema = z.object({ id: teamIdSchema, plan: planSchema, leaseUntil: z.number().finite(), recordVideo: z.literal(true).optional() }).strict();
export type WorkerRun = z.infer<typeof workerRunSchema>;
export const workerFailureSchema = z.enum(["execution_failed", "cleanup_failed"]);
export type WorkerFailure = z.infer<typeof workerFailureSchema>;
export const workerErrorCodes = ["DISABLED", "INVALID_REQUEST", "INVALID_CREDENTIAL", "PAIRING_UNAVAILABLE", "FORBIDDEN", "UNAUTHENTICATED", "INVALID_STATE", "RATE_LIMITED", "REAUTH_REQUIRED", "BACKEND_UNAVAILABLE", "RECONCILE_REQUIRED"] as const;
export type WorkerErrorCode = typeof workerErrorCodes[number];

export class WorkerError extends Error {
  constructor(public readonly code: WorkerErrorCode) { super(code); }
}

/** Timeouts never imply that a remote mutation did not execute. Callers must not retry. */
export async function bounded<T>(work: Promise<T>, ms: number, code: WorkerErrorCode): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new WorkerError(code)), ms); })]);
  } finally { clearTimeout(timer); }
}

export function localWorkerOrigin(value: string | undefined): string {
  try {
    const url = new URL(value ?? "");
    if (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
        !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash) return url.origin;
  } catch { /* Fail closed on absent or nonlocal configuration. */ }
  throw new WorkerError("DISABLED");
}
