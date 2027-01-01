import { z } from "zod";

export const providerSessionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/);
export const sessionUpdateSchema = z.discriminatedUnion("phase", [
  z.object({ phase: z.literal("creating") }).strict(),
  z.object({ phase: z.literal("created"), sessionId: providerSessionIdSchema }).strict(),
  z.object({ phase: z.literal("closed") }).strict(),
]);
export type SessionUpdate = z.infer<typeof sessionUpdateSchema>;
export interface SessionLifecycle {
  creating(): Promise<void>;
  created(id: string): Promise<void>;
  closed(): Promise<void>;
}
export const CLEANUP_RESERVATION_MS = 60_000;
export const MAX_CLEANUP_ATTEMPTS = 3;
export const RECONCILE_BATCH_SIZE = 20;
