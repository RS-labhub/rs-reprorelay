import { prepareEvidencePng, MAX_EVIDENCE_BYTES } from "../domain/evidence";
import { parseEvidenceMasks, type EvidenceMask } from "../domain/evidence-redaction";

export const LOCAL_IMAGE_ERROR = "This image could not be decoded or prepared safely. Use an 8-bit RGB/RGBA PNG no larger than 512 KiB; no upload or sharing was performed.";

export async function decodeEvidenceImage(input: ArrayBuffer): Promise<ImageBitmap> {
  const clean = prepareEvidencePng(input);
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => { settled = true; reject(new Error(LOCAL_IMAGE_ERROR)); }, 10_000);
    Promise.resolve().then(() => createImageBitmap(new Blob([clean.png], { type: "image/png" }))).then((image) => {
      if (settled) { image.close(); return; }
      settled = true; window.clearTimeout(timer);
      if (image.width !== clean.width || image.height !== clean.height) { image.close(); reject(new Error(LOCAL_IMAGE_ERROR)); return; }
      resolve(image);
    }, () => { if (!settled) { settled = true; window.clearTimeout(timer); reject(new Error(LOCAL_IMAGE_ERROR)); } });
  });
}

export function paintEvidenceImage(canvas: HTMLCanvasElement, image: ImageBitmap, masks: EvidenceMask[] = []): void {
  const result = parseEvidenceMasks(image.width, image.height, masks.map((mask) => ({ x: String(mask.x), y: String(mask.y), width: String(mask.width), height: String(mask.height) })));
  if (!result.ok) throw new Error(LOCAL_IMAGE_ERROR);
  canvas.width = image.width; canvas.height = image.height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error(LOCAL_IMAGE_ERROR);
  context.globalCompositeOperation = "source-over";
  context.globalAlpha = 1;
  context.fillStyle = "#FFFFFF";
  context.fillRect(0, 0, image.width, image.height);
  context.drawImage(image, 0, 0);
  context.fillStyle = "#000000";
  for (const mask of result.masks) context.fillRect(mask.x, mask.y, mask.width, mask.height);
}

export async function flattenEvidenceImage(image: ImageBitmap, masks: EvidenceMask[]): Promise<ArrayBuffer> {
  const canvas = document.createElement("canvas");
  try {
    paintEvidenceImage(canvas, image, masks);
    const blob = await new Promise<Blob>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error(LOCAL_IMAGE_ERROR)), 5000);
      try {
        canvas.toBlob((value) => { window.clearTimeout(timer); if (value) resolve(value); else reject(new Error(LOCAL_IMAGE_ERROR)); }, "image/png");
      } catch {
        window.clearTimeout(timer);
        reject(new Error(LOCAL_IMAGE_ERROR));
      }
    });
    if (blob.size > MAX_EVIDENCE_BYTES) throw new Error(LOCAL_IMAGE_ERROR);
    return prepareEvidencePng(await blob.arrayBuffer()).png;
  } finally { canvas.width = 0; canvas.height = 0; }
}
