import { expect, test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { syntheticPng } from "../fixtures/evidence-png";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
type ImageResources = {
  bitmaps: ImageBitmap[];
  canvases: HTMLCanvasElement[];
  releaseDecode?: () => void;
  releaseExport?: () => void;
};
async function trackImageResources(page: Page) {
  await page.addInitScript(() => {
    const resources: ImageResources = { bitmaps: [], canvases: [] };
    (window as unknown as { evidenceResources: ImageResources }).evidenceResources = resources;
    const decode = window.createImageBitmap.bind(window);
    window.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
      const image = await decode(...args);
      resources.bitmaps.push(image);
      return image;
    }) as typeof createImageBitmap;
    const exportImage = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (...args) {
      resources.canvases.push(this);
      return exportImage.apply(this, args);
    };
  });
}
async function rememberImageCanvases(page: Page) {
  await page.evaluate(() => {
    const resources = (window as unknown as { evidenceResources: ImageResources }).evidenceResources;
    resources.canvases.push(...document.querySelectorAll<HTMLCanvasElement>("canvas"));
  });
}
async function expectDisposedImages(page: Page, decoded: number) {
  await expect.poll(() => page.evaluate(() => {
    const resources = (window as unknown as { evidenceResources: ImageResources }).evidenceResources;
    return {
      decoded: resources.bitmaps.length,
      openBitmaps: resources.bitmaps.filter((image) => image.width !== 0 || image.height !== 0).length,
      unclearedCanvases: resources.canvases.filter((canvas) => canvas.width !== 0 || canvas.height !== 0).length,
    };
  })).toEqual({ decoded, openBitmaps: 0, unclearedCanvases: 0 });
}
async function open(page: Page, scenario = "evidence") {
  await page.goto(`${base}?scenario=${scenario}`);
  await page.getByRole("button", { name: "Open Checkout engineering workspace", exact: true }).click();
  if ((page.viewportSize()?.width ?? 1280) < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
  await page.getByRole("link", { name: "Runs", exact: true }).filter({ visible: true }).click();
  await page.getByRole("button", { name: "Inspect run synthetic_mismatch", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Private evidence", exact: true })).toBeVisible();
}
async function inspect(page: Page, id = "synthetic_quarantine_evidence") {
  await page.getByRole("button", { name: `Inspect evidence ${id}`, exact: true }).click();
}
async function load(page: Page, id = "synthetic_quarantine_evidence") {
  await inspect(page, id);
  await page.getByRole("button", { name: "Load private image", exact: true }).click();
}
async function chooseFile(page: Page) {
  await page.getByRole("button", { name: "Add evidence", exact: true }).click();
  await page.getByLabel("Local PNG file", { exact: true }).setInputFiles({ name: "synthetic.png", mimeType: "image/png", buffer: Buffer.from(syntheticPng()) });
  await expect(page.getByRole("img", { name: "Local image preview, not uploaded", exact: true })).toBeVisible();
}
async function prepare(page: Page) {
  await page.getByRole("button", { name: "Prepare flattened preview", exact: true }).click();
  await expect(page.getByRole("img", { name: "Flattened redacted review copy", exact: true })).toBeVisible();
  await page.getByRole("checkbox", { name: /I inspected this exact flattened copy/ }).check();
}
async function pixel(page: Page, label: string, x: number, y: number) {
  return page.getByRole("img", { name: label, exact: true }).evaluate((element, point) => [...(element as HTMLCanvasElement).getContext("2d")!.getImageData(point.x, point.y, 1, 1).data], { x, y });
}

test("image reads are explicit, private and auditable without lifecycle or external requests", async ({ page }) => {
  const external: string[] = [];
  page.on("request", (request) => { if (!request.url().startsWith(base)) external.push(request.url()); });
  await open(page);
  await expect(page.getByLabel("Evidence reads", { exact: true })).toHaveText("0");
  await expect(page.getByRole("img", { name: /evidence|redaction/ })).toHaveCount(0);
  await inspect(page, "synthetic_shared_evidence");
  await expect(page.getByLabel("Evidence reads", { exact: true })).toHaveText("0");
  await page.getByRole("button", { name: "Load private image", exact: true }).click();
  await expect(page.getByRole("img", { name: "Private evidence image", exact: true })).toBeVisible();
  await expect(page.getByLabel("Evidence reads", { exact: true })).toHaveText("1");
  await expect(page.getByRole("button", { name: /Approve and queue|Claim run|Start browser|Apply patch|Retry run/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Close image", exact: true }).click();
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.getByLabel("Forbidden operations", { exact: true })).toHaveText("0");
  expect(external).toEqual([]);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key !== "reprorelay-theme"))).toEqual([]);
});

test("uploads require an explicit local preview and authorization before quarantine", async ({ page }) => {
  await open(page); await chooseFile(page);
  await expect(page.getByLabel("Evidence uploads", { exact: true })).toHaveText("0");
  const save = page.getByRole("button", { name: "Upload to quarantine", exact: true });
  await expect(save).toBeDisabled();
  await page.getByRole("checkbox", { name: /I authorize this upload/ }).check();
  await save.click();
  await expect(page.getByLabel("Evidence uploads", { exact: true })).toHaveText("1");
  await expect(page.getByRole("status").filter({ hasText: "Evidence uploaded to quarantine" })).toBeVisible();
  await expect(page.locator("canvas")).toHaveCount(0);
  await load(page, "synthetic_uploaded_1");
  await expect(page.getByRole("img", { name: "Private evidence image", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Review team sharing", exact: true })).toHaveCount(0);
});

test("invalid and oversized local files fail before any upload", async ({ page }) => {
  for (const buffer of [Buffer.from("not a PNG"), Buffer.alloc(512 * 1024 + 1)]) {
    await open(page); await page.getByRole("button", { name: "Add evidence", exact: true }).click();
    await page.getByLabel("Local PNG file", { exact: true }).setInputFiles({ name: "synthetic-invalid.png", mimeType: "image/png", buffer });
    await expect(page.getByRole("alert")).toContainText("could not be decoded or prepared safely");
    await expect(page.getByRole("button", { name: "Upload to quarantine", exact: true })).toBeDisabled();
    await expect(page.getByLabel("Evidence uploads", { exact: true })).toHaveText("0");
  }
});

test("viewers see shared copies only, developers cannot review, and uploaders cannot self-review", async ({ page }) => {
  await open(page, "evidence-viewer");
  await expect(page.getByRole("list", { name: "Run evidence" }).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Add evidence", exact: true })).toHaveCount(0);
  await load(page, "synthetic_shared_evidence");
  await expect(page.getByRole("button", { name: "Delete stored evidence", exact: true })).toHaveCount(0);
  await open(page, "evidence-developer");
  await expect(page.getByRole("button", { name: "Inspect evidence synthetic_quarantine_evidence", exact: true })).toHaveCount(0);
  for (const scenario of ["evidence-developer", "evidence"]) {
    await open(page, scenario); await load(page, "synthetic_own_evidence");
    await expect(page.getByRole("img", { name: "Private evidence image", exact: true })).toBeVisible();
    await expect(page.getByText("No self-review shortcut is available.", { exact: false })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add opaque mask", exact: true })).toHaveCount(0);
  }
});

test("opaque masks are burned into the exact replacement and sharing never exposes the original", async ({ page }) => {
  await open(page); await load(page);
  await expect(page.getByRole("img", { name: "Unshared redaction preview", exact: true })).toBeVisible();
  expect(await pixel(page, "Unshared redaction preview", 15, 15)).toEqual([228, 228, 231, 255]);
  await page.getByRole("button", { name: "Add opaque mask", exact: true }).click();
  await expect(page.getByLabel("Mask 1 x", { exact: true })).toBeFocused();
  for (const [field, value] of [["x", "10"], ["y", "10"], ["width", "20"], ["height", "20"]]) await page.getByLabel(`Mask 1 ${field}`, { exact: true }).fill(value);
  await prepare(page);
  expect(await pixel(page, "Flattened redacted review copy", 15, 15)).toEqual([0, 0, 0, 255]);
  for (const [x, y] of [[10, 10], [29, 29]]) expect(await pixel(page, "Flattened redacted review copy", x, y)).toEqual([0, 0, 0, 255]);
  for (const [x, y] of [[9, 10], [30, 29]]) expect(await pixel(page, "Flattened redacted review copy", x, y)).toEqual([228, 228, 231, 255]);
  expect(await pixel(page, "Flattened redacted review copy", 60, 60)).toEqual([228, 228, 231, 255]);
  await page.getByRole("button", { name: "Review team sharing", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("button", { name: "Keep unchanged", exact: true })).toBeFocused();
  expect(await pixel(page, "Exact copy to share with the team", 15, 15)).toEqual([0, 0, 0, 255]);
  await page.getByRole("button", { name: "Confirm team sharing", exact: true }).click();
  await expect(page.getByLabel("Evidence shares", { exact: true })).toHaveText("1");
  await expect(page.getByRole("status").filter({ hasText: "Reviewed copy shared" })).toBeVisible();
  await load(page);
  await expect(page.getByRole("img", { name: "Private evidence image", exact: true })).toBeVisible();
  expect(await pixel(page, "Private evidence image", 15, 15)).toEqual([0, 0, 0, 255]);
  expect(await pixel(page, "Private evidence image", 60, 60)).toEqual([228, 228, 231, 255]);
  await expect(page.getByRole("button", { name: "Add opaque mask", exact: true })).toHaveCount(0);
});

test("every mask edit invalidates review and invalid bounds cannot be prepared or shared", async ({ page }) => {
  await open(page); await load(page);
  await page.getByRole("button", { name: "Add opaque mask", exact: true }).click();
  await prepare(page);
  const review = page.getByRole("checkbox", { name: /I inspected this exact flattened copy/ });
  await expect(review).toBeChecked();
  await page.getByLabel("Mask 1 width", { exact: true }).fill("321");
  await expect(review).not.toBeChecked();
  await expect(page.getByRole("img", { name: "Flattened redacted review copy", exact: true })).toHaveCount(0);
  await expect(page.getByRole("alert")).toContainText("entire rectangle inside");
  await expect(page.getByRole("button", { name: "Prepare flattened preview", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Review team sharing", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Remove mask 1", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Prepare flattened preview", exact: true })).toBeEnabled();
  await expect(page.getByLabel("Evidence shares", { exact: true })).toHaveText("0");
});

for (const edit of ["x", "y", "width", "height", "add", "remove"] as const) {
  test(`valid mask ${edit} edits discard the prepared bitmap, pixels and attestation`, async ({ page }) => {
    await trackImageResources(page);
    await open(page); await load(page);
    await page.getByRole("button", { name: "Add opaque mask", exact: true }).click();
    for (const [field, value] of [["x", "10"], ["y", "10"], ["width", "20"], ["height", "20"]]) await page.getByLabel(`Mask 1 ${field}`, { exact: true }).fill(value);
    await prepare(page);
    await rememberImageCanvases(page);
    await expect(page.getByRole("button", { name: "Review team sharing", exact: true })).toBeEnabled();
    if (edit === "add") await page.getByRole("button", { name: "Add opaque mask", exact: true }).click();
    else if (edit === "remove") await page.getByRole("button", { name: "Remove mask 1", exact: true }).click();
    else await page.getByLabel(`Mask 1 ${edit}`, { exact: true }).fill(edit === "x" || edit === "y" ? "11" : "21");
    await expect(page.getByRole("img", { name: "Flattened redacted review copy", exact: true })).toHaveCount(0);
    await expect(page.getByRole("img", { name: "Unshared redaction preview", exact: true })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /I inspected this exact flattened copy/ })).not.toBeChecked();
    await expect(page.getByRole("button", { name: "Review team sharing", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Prepare flattened preview", exact: true })).toBeEnabled();
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(await page.evaluate(() => {
      const { bitmaps } = (window as unknown as { evidenceResources: ImageResources }).evidenceResources;
      return bitmaps.map((image) => [image.width, image.height]);
    })).toEqual([[320, 160], [0, 0]]);
    await page.getByRole("button", { name: "Close image", exact: true }).click();
    await expectDisposedImages(page, 2);
    await expect(page.getByLabel("Evidence shares", { exact: true })).toHaveText("0");
  });
}

test("pending flattening locks mask edits and a late export cannot restore a replaced review context", async ({ page }) => {
  await trackImageResources(page);
  await open(page); await load(page);
  await page.getByRole("button", { name: "Add opaque mask", exact: true }).click();
  await rememberImageCanvases(page);
  await page.evaluate(() => {
    const resources = (window as unknown as { evidenceResources: ImageResources }).evidenceResources;
    const exportImage = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
      HTMLCanvasElement.prototype.toBlob = exportImage;
      exportImage.call(this, (blob) => { resources.releaseExport = () => callback(blob); }, type, quality);
    };
  });
  await page.getByRole("button", { name: "Prepare flattened preview", exact: true }).click();
  await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { evidenceResources: ImageResources }).evidenceResources.releaseExport))).toBe(true);
  await expect(page.getByRole("button", { name: "Flattening local copy…", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Add opaque mask", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Remove mask 1", exact: true })).toBeDisabled();
  for (const field of ["x", "y", "width", "height"]) await expect(page.getByLabel(`Mask 1 ${field}`, { exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Review team sharing", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Replace evidence context", exact: true }).click();
  await expect(page.locator("canvas")).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { evidenceResources: ImageResources }).evidenceResources.releaseExport!());
  await expectDisposedImages(page, 2);
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: /I inspected this exact flattened copy/ })).toHaveCount(0);
  await expect(page.getByLabel("Evidence shares", { exact: true })).toHaveText("0");
});

test("a bitmap decoded after session loss is closed without restoring pixels", async ({ page }) => {
  await trackImageResources(page);
  await open(page);
  await page.evaluate(() => {
    const resources = (window as unknown as { evidenceResources: ImageResources }).evidenceResources;
    const decode = window.createImageBitmap;
    window.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
      window.createImageBitmap = decode;
      const image = await decode(...args);
      return new Promise<ImageBitmap>((resolve) => { resources.releaseDecode = () => resolve(image); });
    }) as typeof createImageBitmap;
  });
  await load(page, "synthetic_shared_evidence");
  await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { evidenceResources: ImageResources }).evidenceResources.releaseDecode))).toBe(true);
  await page.getByRole("button", { name: "Lose evidence session", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your session needs attention", exact: true })).toBeVisible();
  await page.evaluate(() => (window as unknown as { evidenceResources: ImageResources }).evidenceResources.releaseDecode!());
  await expectDisposedImages(page, 1);
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Load private image", exact: true })).toHaveCount(0);
});

test("transparent source pixels are flattened to opaque white and masks stay opaque in the stored replacement", async ({ page }) => {
  await open(page, "evidence-transparent"); await load(page);
  expect(await pixel(page, "Unshared redaction preview", 15, 15)).toEqual([255, 255, 255, 255]);
  await page.getByRole("button", { name: "Add opaque mask", exact: true }).click();
  await page.getByLabel("Mask 1 width", { exact: true }).fill("20");
  await page.getByLabel("Mask 1 height", { exact: true }).fill("20");
  await prepare(page);
  expect(await pixel(page, "Flattened redacted review copy", 15, 15)).toEqual([0, 0, 0, 255]);
  expect(await pixel(page, "Flattened redacted review copy", 60, 60)).toEqual([255, 255, 255, 255]);
  await page.getByRole("button", { name: "Review team sharing", exact: true }).click();
  await page.getByRole("button", { name: "Confirm team sharing", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Reviewed copy shared" })).toBeVisible();
  await load(page);
  expect(await pixel(page, "Private evidence image", 60, 60)).toEqual([255, 255, 255, 255]);
});

test("deletion explains retained copies, is confirmed, and cannot be confused with changing a run", async ({ page }) => {
  await open(page); await load(page, "synthetic_shared_evidence");
  await page.getByRole("button", { name: "Delete stored evidence", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("does not delete separate local originals");
  await page.keyboard.press("Tab"); await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Keep unchanged", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Delete stored evidence", exact: true })).toBeFocused();
  await expect(page.getByLabel("Evidence deletions", { exact: true })).toHaveText("0");
  await page.getByRole("button", { name: "Delete stored evidence", exact: true }).click();
  await page.getByRole("button", { name: "Confirm evidence deletion", exact: true }).click();
  await expect(page.getByLabel("Evidence deletions", { exact: true })).toHaveText("1");
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Run plan observations" })).toBeVisible();
});

test("pending reads lock navigation and late responses cannot restore lost session pixels", async ({ page }) => {
  await open(page, "evidence-read-pending"); await load(page, "synthetic_shared_evidence");
  await expect(page.getByRole("button", { name: "Back to runs", exact: true })).toBeDisabled();
  await expect(page.getByRole("combobox", { name: "Current team", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Lose evidence session", exact: true }).click();
  await page.getByRole("button", { name: "Resolve evidence request", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your session needs attention", exact: true })).toBeVisible();
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Load private image", exact: true })).toHaveCount(0);
});

test("pending sharing is single-submit and retains scoped navigation locks until confirmed", async ({ page }) => {
  await open(page, "evidence-share-pending"); await load(page); await prepare(page);
  await page.getByRole("button", { name: "Review team sharing", exact: true }).click();
  await page.getByRole("button", { name: "Confirm team sharing", exact: true }).click();
  await expect(page.getByRole("button", { name: "Sharing reviewed copy…", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Back to runs", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Resolve evidence request", exact: true }).evaluate((element: HTMLButtonElement) => element.click());
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Back to runs", exact: true })).toBeEnabled();
  await expect(page.getByLabel("Evidence shares", { exact: true })).toHaveText("1");
});

test("uncertain uploads hide drafts and stay locked without automatic replay", async ({ page }) => {
  await open(page, "evidence-upload-uncertain"); await chooseFile(page);
  await page.getByRole("checkbox", { name: /I authorize this upload/ }).check();
  await page.getByRole("button", { name: "Upload to quarantine", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("may have been saved");
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Back to runs", exact: true })).toBeDisabled();
  await expect(page.getByLabel("Evidence uploads", { exact: true })).toHaveText("1");
  await expect(page.getByText("Synthetic raw provider payload", { exact: false })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Upload to quarantine", exact: true })).toHaveCount(0);
});

test("uncertain reads, shares and deletions hide pixels, preserve the reconciliation lock and never replay", async ({ page }) => {
  for (const operation of ["read", "share", "remove"]) {
    await open(page, `evidence-${operation}-uncertain`);
    await load(page, operation === "share" ? "synthetic_quarantine_evidence" : "synthetic_shared_evidence");
    if (operation === "share") {
      await prepare(page);
      await page.getByRole("button", { name: "Review team sharing", exact: true }).click();
      await page.getByRole("button", { name: "Confirm team sharing", exact: true }).click();
    } else if (operation === "remove") {
      await page.getByRole("button", { name: "Delete stored evidence", exact: true }).click();
      await page.getByRole("button", { name: "Confirm evidence deletion", exact: true }).click();
    }
    await expect(page.getByRole("alert")).toContainText("not confirmed");
    await expect(page.locator("canvas")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Back to runs", exact: true })).toBeDisabled();
    await expect(page.getByLabel(operation === "read" ? "Evidence reads" : operation === "share" ? "Evidence shares" : "Evidence deletions", { exact: true })).toHaveText("1");
    await expect(page.getByText("Synthetic raw provider payload", { exact: false })).toHaveCount(0);
  }
});

test("pending uploads and deletion lock duplicates, clear late UI after membership loss and retain single writes", async ({ page }) => {
  await open(page, "evidence-upload-pending"); await chooseFile(page);
  await page.getByRole("checkbox", { name: /I authorize this upload/ }).check();
  await page.getByRole("button", { name: "Upload to quarantine", exact: true }).click();
  await expect(page.getByRole("button", { name: "Uploading evidence…", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Back to runs", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Demote evidence role", exact: true }).click();
  await page.getByRole("button", { name: "Resolve evidence request", exact: true }).click();
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.getByLabel("Evidence uploads", { exact: true })).toHaveText("1");
  await open(page, "evidence-remove-pending"); await load(page, "synthetic_shared_evidence");
  await page.getByRole("button", { name: "Delete stored evidence", exact: true }).click();
  await page.getByRole("button", { name: "Confirm evidence deletion", exact: true }).click();
  await expect(page.getByRole("button", { name: "Deleting evidence…", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Back to runs", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Resolve evidence request", exact: true }).evaluate((element: HTMLButtonElement) => element.click());
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Back to runs", exact: true })).toBeEnabled();
  await expect(page.getByLabel("Evidence deletions", { exact: true })).toHaveText("1");
});

test("denied uploads, shares and deletion remove the entire obsolete run surface", async ({ page }) => {
  for (const operation of ["upload", "share", "remove"]) {
    await open(page, `evidence-${operation}-denied`);
    if (operation === "upload") {
      await chooseFile(page);
      await page.getByRole("checkbox", { name: /I authorize this upload/ }).check();
      await page.getByRole("button", { name: "Upload to quarantine", exact: true }).click();
    } else {
      await load(page, operation === "share" ? "synthetic_quarantine_evidence" : "synthetic_shared_evidence");
      if (operation === "share") {
        await prepare(page);
        await page.getByRole("button", { name: "Review team sharing", exact: true }).click();
        await page.getByRole("button", { name: "Confirm team sharing", exact: true }).click();
      } else {
        await page.getByRole("button", { name: "Delete stored evidence", exact: true }).click();
        await page.getByRole("button", { name: "Confirm evidence deletion", exact: true }).click();
      }
    }
    await expect(page.getByRole("alert").filter({ hasText: "Your access could not be confirmed" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Run plan observations" })).toHaveCount(0);
    await expect(page.locator("canvas")).toHaveCount(0);
  }
});

test("no-mask sharing still requires a flattened review and a changed record closes its confirmation", async ({ page }) => {
  await open(page); await load(page);
  await expect(page.getByRole("checkbox", { name: /I inspected this exact flattened copy/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Review team sharing", exact: true })).toBeDisabled();
  await prepare(page);
  await page.getByRole("button", { name: "Review team sharing", exact: true }).click();
  await page.getByRole("button", { name: "Replace evidence context", exact: true }).evaluate((element: HTMLButtonElement) => element.click());
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.getByLabel("Evidence shares", { exact: true })).toHaveText("0");
});

test("decoded bitmaps and canvas backing stores are disposed when an image is closed", async ({ page }) => {
  await page.addInitScript(() => {
    const original = ImageBitmap.prototype.close;
    const evidence = window as unknown as { closedBitmaps: number; detachedCanvas?: HTMLCanvasElement };
    evidence.closedBitmaps = 0;
    ImageBitmap.prototype.close = function () { evidence.closedBitmaps++; return original.call(this); };
  });
  await open(page); await load(page, "synthetic_shared_evidence");
  await expect(page.getByRole("img", { name: "Private evidence image", exact: true })).toBeVisible();
  await page.getByRole("img", { name: "Private evidence image", exact: true }).evaluate((element) => { (window as unknown as { detachedCanvas: HTMLCanvasElement }).detachedCanvas = element as HTMLCanvasElement; });
  await page.getByRole("button", { name: "Close image", exact: true }).click();
  expect(await page.evaluate(() => {
    const evidence = window as unknown as { closedBitmaps: number; detachedCanvas: HTMLCanvasElement };
    return { closed: evidence.closedBitmaps, width: evidence.detachedCanvas.width, height: evidence.detachedCanvas.height };
  })).toEqual({ closed: 1, width: 0, height: 0 });
});

test("empty, expired and bounded metadata windows stay honest without unsolicited reads", async ({ page }) => {
  await open(page, "evidence-empty");
  await expect(page.getByRole("heading", { name: "No evidence available to you", exact: true })).toBeVisible();
  await open(page, "evidence-truncated");
  await expect(page.getByRole("status").filter({ hasText: "counts are not totals" })).toBeVisible();
  await open(page, "evidence-expired"); await inspect(page);
  await expect(page.getByRole("button", { name: "Load private image", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Evidence reads", { exact: true })).toHaveText("0");
});

test("missing/foreign/loading metadata and denied or mismatched bytes fail closed", async ({ page }) => {
  for (const scenario of ["evidence-list-missing", "evidence-foreign-list"]) {
    await open(page, scenario);
    await expect(page.getByRole("alert")).toContainText("Private evidence unavailable");
    await expect(page.getByRole("list", { name: "Run evidence" })).toHaveCount(0);
  }
  await open(page, "evidence-list-loading");
  await expect(page.getByRole("status").filter({ hasText: "Images stay private until you choose to open one" })).toBeVisible();
  for (const scenario of ["evidence-read-denied", "evidence-foreign-bytes", "evidence-malformed-bytes"]) {
    await open(page, scenario); await load(page, "synthetic_shared_evidence");
    await expect(page.getByRole("alert").first()).toBeVisible();
    await expect(page.locator("canvas")).toHaveCount(0);
    await expect(page.getByLabel("Evidence reads", { exact: true })).toHaveText("1");
    await expect(page.getByText("Synthetic raw provider payload", { exact: false })).toHaveCount(0);
  }
});

test("expiry discards loaded image buffers without issuing cleanup or another read", async ({ page }) => {
  await trackImageResources(page);
  await page.clock.install();
  await open(page, "evidence-expires-soon"); await load(page); await prepare(page);
  await expect(page.locator("canvas")).toHaveCount(1);
  await rememberImageCanvases(page);
  await page.clock.fastForward(9000);
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Previous images and review drafts are cleared" })).toBeVisible();
  await expect(page.getByLabel("Evidence reads", { exact: true })).toHaveText("1");
  await expect(page.getByLabel("Evidence deletions", { exact: true })).toHaveText("0");
  await expectDisposedImages(page, 2);
});

test("record, query, team, role, membership, session and connection changes discard obsolete images and review", async ({ page }) => {
  await trackImageResources(page);
  for (const control of ["Replace evidence context", "Simulate evidence query error", "Simulate run query error", "Demote evidence role", "Remove evidence memberships", "Lose evidence session", "Lose evidence connection"]) {
    await open(page); await load(page); await prepare(page);
    await rememberImageCanvases(page);
    await page.getByRole("button", { name: control, exact: true }).click();
    await expect(page.locator("canvas")).toHaveCount(0);
    await expect(page.getByRole("checkbox", { name: /I inspected this exact flattened copy/ })).toHaveCount(0);
    await expect(page.getByLabel("Evidence shares", { exact: true })).toHaveText("0");
    await expectDisposedImages(page, 2);
  }
  await open(page); await load(page); await prepare(page);
  await rememberImageCanvases(page);
  await page.getByRole("combobox", { name: "Current team", exact: true }).click();
  await page.getByRole("option", { name: "Platform reliability", exact: true }).click();
  await expect(page.locator("canvas")).toHaveCount(0);
  await expectDisposedImages(page, 2);
});

test("both-theme evidence and mask controls fit shipped widths with keyboard access and no external traffic", async ({ page }) => {
  test.setTimeout(90_000);
  const directory = ".impeccable/review/evidence";
  await mkdir(directory, { recursive: true });
  const pageErrors: string[] = [];
  const external: string[] = [];
  const contrast: { theme: string; foreground: string; background: string; ratio: number }[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("request", (request) => { if (!request.url().startsWith(base)) external.push(request.url()); });
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const theme of ["light", "dark"]) {
    await page.addInitScript((value) => localStorage.setItem("reprorelay-theme", value), theme);
    for (const width of [1440, 1024, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      await open(page); await load(page);
      if (width === 1440) {
        const pairs = await page.evaluate(() => {
          const style = getComputedStyle(document.documentElement);
          const luminance = (token: string) => {
            const value = style.getPropertyValue(`--${token}`).trim().replace("#", "");
            const rgb = [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16) / 255).map((number) => number <= .04045 ? number / 12.92 : ((number + .055) / 1.055) ** 2.4);
            return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
          };
          return [["ink", "surface"], ["ink-secondary", "surface"], ["action-ink", "action"], ["danger", "surface"], ["warning", "surface"]].map(([foreground, background]) => ({ foreground, background, ratio: (Math.max(luminance(foreground), luminance(background)) + .05) / (Math.min(luminance(foreground), luminance(background)) + .05) }));
        });
        contrast.push(...pairs.map((pair) => ({ theme, ...pair })));
      }
      await page.getByRole("button", { name: "Add opaque mask", exact: true }).click();
      await expect(page.getByLabel("Mask 1 x", { exact: true })).toBeFocused();
      await page.getByLabel("Mask 1 width", { exact: true }).fill("120");
      await page.getByLabel("Mask 1 height", { exact: true }).fill("30");
      await prepare(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
      await page.mouse.move(1, 1);
      // One-frame region capture avoids offscreen fixed controls in Chrome's stitched element screenshots.
      const sectionHeight = await page.locator(".evidence-section").evaluate((element) => Math.ceil(element.getBoundingClientRect().height));
      await page.setViewportSize({ width, height: Math.max(1000, sectionHeight + 96) });
      await page.locator(".evidence-section").screenshot({ path: `${directory}/${theme}-${width}-editor.png`, animations: "disabled" });
      await page.setViewportSize({ width, height: 1000 });
      await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); window.scrollTo(0, 0); });
      await page.screenshot({ path: `${directory}/${theme}-${width}-page.png`, fullPage: true, animations: "disabled" });
      await expect(page.getByLabel("Evidence shares", { exact: true })).toHaveText("0");
    }
  }
  expect(pageErrors).toEqual([]); expect(external).toEqual([]);
  for (const pair of contrast) expect(pair.ratio, `${pair.theme} ${pair.foreground} on ${pair.background}`).toBeGreaterThanOrEqual(4.5);
  await writeFile(`${directory}/metrics.json`, JSON.stringify({ source: "Synthetic images and transport, not authenticated backend validation", widths: [1440, 1024, 390, 320], contrast, pageErrors, external }, null, 2));
});
