import { z } from "zod";

export const avatarMetadataKey = "reprorelay_avatar_v1";
export const avatarChoiceSchema = z.object({
  seed: z.string().min(1).max(128).refine(value => value.trim() === value && value.length > 0 && !/[\u0000-\u001f\u007f]/.test(value)),
  source: z.enum(["full", "first", "last", "word", "random"]),
}).strict();
export type AvatarChoice = z.infer<typeof avatarChoiceSchema>;
export type AvatarNames = { name?: string | null; firstName?: string | null; lastName?: string | null };
export const avatarWords = ["Paper Plane", "Curious Otter", "Bright Comet"] as const;
const clean = (value?: string | null) => (value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 128);

export function avatarNames(names: AvatarNames) {
  return { name: clean(names.name), firstName: clean(names.firstName), lastName: clean(names.lastName) };
}
export function defaultAvatar(names: AvatarNames): AvatarChoice {
  const value = avatarNames(names);
  return { seed: clean([value.firstName, value.lastName].filter(Boolean).join(" ")) || value.name || avatarWords[0], source: "full" };
}
export function storedAvatar(metadata: Record<string, string> | undefined, names: AvatarNames): AvatarChoice {
  const raw = metadata?.[avatarMetadataKey];
  if (raw && raw.length <= 512) try {
    const result = avatarChoiceSchema.safeParse(JSON.parse(raw));
    if (result.success) return result.data;
  } catch { /* Invalid legacy metadata uses the deterministic default. */ }
  return defaultAvatar(names);
}
export function nextAvatar(current: AvatarChoice, names: AvatarNames, random: () => string): AvatarChoice {
  const value = avatarNames(names);
  if (current.source === "full" && value.firstName && value.firstName !== current.seed) return { source: "first", seed: value.firstName };
  if ((current.source === "full" || current.source === "first") && value.lastName && value.lastName !== current.seed) return { source: "last", seed: value.lastName };
  if (["full", "first", "last"].includes(current.source)) return { source: "word", seed: avatarWords[0] };
  const word = avatarWords.indexOf(current.seed as typeof avatarWords[number]);
  if (current.source === "word" && word >= 0 && word < avatarWords.length - 1) return { source: "word", seed: avatarWords[word + 1] };
  return { source: "random", seed: random() };
}
