import { z } from "zod";

export const reportDraftSchema = z.object({
  targetId: z.string().min(1),
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(4000),
}).strict();
