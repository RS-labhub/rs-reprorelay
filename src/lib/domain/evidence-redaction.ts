export const MAX_EVIDENCE_MASKS = 20;
export type EvidenceMask = { x: number; y: number; width: number; height: number };
export type MaskDraft = { x: string; y: string; width: string; height: string };
type MaskResult = { ok: true; masks: EvidenceMask[] } | { ok: false; message: string };

export function parseEvidenceMasks(width: number, height: number, drafts: readonly MaskDraft[]): MaskResult {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 4096 || height > 4096 || width * height > 4_194_304 || drafts.length > MAX_EVIDENCE_MASKS) return { ok: false, message: "Use a supported image and at most 20 masks." };
  const masks: EvidenceMask[] = [];
  for (let index = 0; index < drafts.length; index++) {
    const draft = drafts[index];
    if (![draft.x, draft.y, draft.width, draft.height].every((value) => /^(0|[1-9][0-9]{0,3})$/.test(value))) return { ok: false, message: `Mask ${index + 1}: use nonnegative whole pixel coordinates and positive whole pixel dimensions.` };
    const mask = { x: Number(draft.x), y: Number(draft.y), width: Number(draft.width), height: Number(draft.height) };
    if (mask.width < 1 || mask.height < 1 || mask.x + mask.width > width || mask.y + mask.height > height) return { ok: false, message: `Mask ${index + 1}: keep the entire rectangle inside the ${width} by ${height} image.` };
    masks.push(mask);
  }
  return { ok: true, masks };
}
