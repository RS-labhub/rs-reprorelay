import { z } from "zod";

export const accountSessionSchema = z.object({
  id: z.string().min(1).max(200),
  isCurrent: z.boolean(),
  userAgent: z.string().max(2000).nullable(),
  lastActivityAt: z.iso.datetime({ offset: true }).nullable(),
  currentLocation: z.object({ cityName: z.string().max(200), countryISOCode: z.string().max(10) }).nullable(),
  state: z.object({ tag: z.string().max(40), expiresAt: z.iso.datetime({ offset: true }).nullable().optional() }),
});
export const accountSessionsSchema = z.object({ sessionId: z.string().min(1).max(200), sessions: z.array(accountSessionSchema).max(100) });
export type AccountSession = z.infer<typeof accountSessionSchema>;
