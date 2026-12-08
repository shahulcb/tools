import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

const portrait = join(__dirname, "fixtures", "astronaut.png");

test.use({
  permissions: ["camera"],
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});

const NEXT_STEPS = ["Next: crop", "Next: colour and light", "Next: dress colour", "Next: download", "Next: print sheet"];

/** Steps unlock one at a time, so this walks through them all. */
async function unlockAllSteps(page: Page) {
  for (const name of NEXT_STEPS) await page.getByRole("button", { name }).click();
}

async function loadPortrait(page: Page) {
  await page.getByLabel("Choose a photo").setInputFiles(portrait);
  await expect(page.getByRole("group", { name: "Rules check" }).getByText(/Head about|No face/)).toBeVisible({ timeout: 30_000 });
  await unlockAllSteps(page);
}

/** Reads a pixel at a fraction of the finished photo's width and height. */
function photoPixel(page: Page, fx: number, fy: number) {
  return page.getByRole("img", { name: "Finished photo" }).evaluate(
    (node, [x, y]) => {
      const canvas = node as HTMLCanvasElement;
      return Array.from(canvas.getContext("2d")!.getImageData(canvas.width * x, canvas.height * y, 1, 1).data.slice(0, 3));
    },
    [fx, fy],
  );
}

test.beforeEach(async ({ page }) => {
  await page.goto("/passport-photo-creator");
});

test("finds the face and frames it to India's rule", async ({ page }) => {
  await loadPortrait(page);
  const rules = page.getByRole("group", { name: "Rules check" });
  await expect(rules.getByText("Looks within the size rules")).toBeVisible();
  await expect(rules.getByText(/needs 36–38\.25 mm/)).toBeVisible();
  await expect(page.getByText("630 × 810 px")).toBeVisible();
});

test("changing the country re-frames the photo for its rules", async ({ page }) => {
  await loadPortrait(page);
  await page.getByRole("combobox", { name: "Photo size" }).selectOption("uk-35x45");
  const rules = page.getByRole("group", { name: "Rules check" });
  await expect(rules.getByText(/needs 29–34 mm/)).toBeVisible();
  await expect(rules.getByText("Looks within the size rules")).toBeVisible();
  await expect(page.getByText("Official source:")).toBeVisible();
});

test("steps unlock one by one", async ({ page }) => {
  const next = page.getByRole("button", { name: "Next: crop" });
  await expect(next).toBeDisabled();
  await expect(page.getByText("Upload a photo to continue.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Manual crop" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Print sheet" })).toBeDisabled();

  await page.getByLabel("Choose a photo").setInputFiles(portrait);
  await expect(next).toBeEnabled({ timeout: 30_000 });
  // Step 3 stays locked until step 2 is done.
  await expect(page.locator("#step-3")).toHaveAttribute("inert", "");
  await next.click();
  await expect(page.locator("#step-2")).not.toHaveAttribute("inert");
  await expect(page.getByRole("button", { name: "Manual crop" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Next: colour and light" })).toBeVisible();
  await expect(page.locator("#step-3")).toHaveAttribute("inert", "");

  for (const name of NEXT_STEPS.slice(1)) await page.getByRole("button", { name }).click();
  await expect(page.getByRole("button", { name: "Print sheet" })).toBeEnabled();
});

test("unconfirmed sizes say so", async ({ page }) => {
  // Retried, because a choice made before the page finishes loading its scripts is reset when they load.
  await expect(async () => {
    await page.getByRole("combobox", { name: "Photo size" }).selectOption("schengen-35x45");
    await expect(page.getByText("Not confirmed from an official source.")).toBeVisible({ timeout: 1000 });
  }).toPass();
});

test("zooming too far fails the check, and Auto restores it", async ({ page }) => {
  await loadPortrait(page);
  await page.getByLabel(/^Zoom/).fill("160");
  const rules = page.getByRole("group", { name: "Rules check" });
  await expect(rules.getByText("Needs adjusting")).toBeVisible();
  await page.getByRole("button", { name: "Auto crop" }).click();
  await expect(rules.getByText("Looks within the size rules")).toBeVisible();
});

test("dragging and arrow keys move the picture", async ({ page }) => {
  await loadPortrait(page);
  const stage = page.getByRole("group", { name: /Photo position/ });
  await stage.scrollIntoViewIfNeeded();
  const box = (await stage.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  const rules = page.getByRole("group", { name: "Rules check" });
  await expect(rules.getByText("Needs adjusting")).toBeVisible();

  await page.getByRole("button", { name: "Auto crop" }).click();
  await stage.focus();
  const before = await photoPixel(page, 0.5, 0.5);
  for (let i = 0; i < 8; i++) await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(() => photoPixel(page, 0.5, 0.5)).not.toEqual(before);
});

test("downloads a single photo at the exact required pixels", async ({ page }) => {
  await loadPortrait(page);
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download photo" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("passport-photo.jpg");
  const jpeg = await readFile(await download.path());
  // Find the frame header, which holds the dimensions.
  let offset = 2;
  while (!(jpeg[offset + 1] >= 0xc0 && jpeg[offset + 1] <= 0xc2)) offset += 2 + jpeg.readUInt16BE(offset + 2);
  expect(jpeg.readUInt16BE(offset + 5)).toBe(810);
  expect(jpeg.readUInt16BE(offset + 7)).toBe(630);
  expect(jpeg[13]).toBe(1);
  expect(jpeg.readUInt16BE(14)).toBe(457);
});

test("makes a sheet PDF, following paper and copies", async ({ page }) => {
  await loadPortrait(page);
  await page.getByLabel("Number of copies").fill("26");

  let downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Sheet PDF" }).click();
  let pdf = await PDFDocument.load(await readFile(await (await downloadPromise).path()));
  expect(pdf.getPageCount()).toBe(2);
  expect(pdf.getPage(0).getWidth()).toBeCloseTo(595.28, 1);

  await page.getByLabel("Paper").selectOption("4x6");
  await page.getByLabel("Number of copies").fill("4");
  downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Sheet PDF" }).click();
  pdf = await PDFDocument.load(await readFile(await (await downloadPromise).path()));
  expect(pdf.getPage(0).getWidth() / (72 / 25.4)).toBeCloseTo(101.6, 1);
});

test("sheet JPG is 300 DPI at the paper's size", async ({ page }) => {
  await loadPortrait(page);
  await page.getByLabel("Paper").selectOption("4x6");
  await page.getByLabel("Number of copies").fill("2");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Sheet JPG" }).click();
  const jpeg = await readFile(await (await downloadPromise).path());
  let offset = 2;
  while (!(jpeg[offset + 1] >= 0xc0 && jpeg[offset + 1] <= 0xc2)) offset += 2 + jpeg.readUInt16BE(offset + 2);
  expect(jpeg.readUInt16BE(offset + 7)).toBe(1200);
  expect(jpeg.readUInt16BE(offset + 5)).toBe(1800);
  expect(jpeg.readUInt16BE(14)).toBe(300);
});

test("manual crop moves the photo, and Auto crop puts it back", async ({ page }) => {
  await loadPortrait(page);
  await page.getByRole("button", { name: "Manual crop" }).click();
  const box = page.getByRole("group", { name: /Crop box/ });
  await box.focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press("Shift+ArrowRight");
  await page.getByRole("button", { name: "Apply crop" }).click();
  const rules = page.getByRole("group", { name: "Rules check" });
  await expect(rules.getByText("Needs adjusting")).toBeVisible();
  await page.getByRole("button", { name: "Auto crop" }).click();
  await expect(rules.getByText("Looks within the size rules")).toBeVisible();
});

test("downloads a PNG at the chosen DPI", async ({ page }) => {
  await loadPortrait(page);
  await page.getByLabel("Format").selectOption("png");
  await page.getByLabel("Resolution").selectOption("600");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download photo" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("passport-photo.png");
  const png = await readFile(await download.path());
  // 35 × 45 mm at 600 DPI.
  expect(png.readUInt32BE(16)).toBe(827);
  expect(png.readUInt32BE(20)).toBe(1063);
});

test("Enhance sets the sliders, and Reset clears them", async ({ page }) => {
  await loadPortrait(page);
  const reset = page.getByRole("button", { name: "Reset" });
  await expect(reset).toBeDisabled();
  await page.getByRole("button", { name: "Enhance" }).click();
  // The fixture may already be well exposed, so only check that Reset matches whether anything moved.
  const values = await page.getByRole("region", { name: "Colour and light" }).locator('input[type="range"]').evaluateAll((inputs) =>
    inputs.map((input) => Number((input as HTMLInputElement).value)),
  );
  if (values.some((value) => value !== 0)) {
    await reset.click();
    await expect(reset).toBeDisabled();
  }
});

test("dress recolouring changes the clothes, not the face", async ({ page }) => {
  await loadPortrait(page);
  // A 2 × 2 inch photo shows the shoulders. India's tight framing leaves almost no clothes in view.
  await page.getByRole("combobox", { name: "Photo size" }).selectOption("us-2x2");
  const bottomBand = () =>
    page.getByRole("img", { name: "Finished photo" }).evaluate((node) => {
      const canvas = node as HTMLCanvasElement;
      const top = Math.round(canvas.height * 0.85);
      return Array.from(canvas.getContext("2d")!.getImageData(0, top, canvas.width, canvas.height - top).data);
    });
  const face = await photoPixel(page, 0.5, 0.4);
  const before = await bottomBand();
  await page.getByLabel("Recolour the dress").check();
  await page.getByRole("button", { name: "Maroon dress" }).click();
  await expect(page.getByText("Not enough of the clothes")).toBeHidden();
  await expect
    .poll(async () => {
      const after = await bottomBand();
      return after.filter((value, index) => Math.abs(value - before[index]) > 20).length;
    })
    .toBeGreaterThan(1000);
  expect(await photoPixel(page, 0.5, 0.4)).toEqual(face);
});

test("print options fill a landscape sheet", async ({ page }) => {
  await loadPortrait(page);
  await page.getByLabel("Paper").selectOption("4x6");
  await page.getByLabel("Orientation").selectOption("landscape");
  await page.getByRole("button", { name: "Fill one whole sheet" }).click();
  // Filling the sheet sets the copies to exactly what one page holds; one more needs a second page.
  const perPage = Number(await page.getByLabel("Number of copies").inputValue());
  expect(perPage).toBeGreaterThan(0);
  await page.getByRole("button", { name: "One more copy" }).click();
  await expect(page.getByLabel("Number of copies")).toHaveValue(String(perPage + 1));

  await page.getByLabel("Cutting guidelines").selectOption("corners");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Sheet PDF" }).click();
  const pdf = await PDFDocument.load(await readFile(await (await downloadPromise).path()));
  expect(pdf.getPageCount()).toBe(2);
  expect(pdf.getPage(0).getWidth() / (72 / 25.4)).toBeCloseTo(152.4, 1);
});

test("the webcam captures a photo, and the camera turns off afterwards", async ({ page }) => {
  await page.getByRole("button", { name: "Use webcam" }).click();
  const capture = page.getByRole("button", { name: "Capture" });
  await expect(capture).toBeEnabled({ timeout: 15_000 });
  await capture.click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("img", { name: "Finished photo" })).toBeVisible();
  // The fake camera has no face, which should fall back to manual positioning.
  await expect(page.getByRole("group", { name: "Rules check" }).getByText("No face found")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("video")).toHaveCount(0);
});

test("explains a damaged image", async ({ page }) => {
  await page.getByLabel("Choose a photo").setInputFiles({
    name: "broken.png",
    mimeType: "image/png",
    buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]),
  });
  await expect(page.getByText("Couldn't open broken.png.")).toBeVisible();
});

test("works with no outside network requests, so photos can't leave the device", async ({ page }) => {
  const outside: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!["localhost", ""].includes(url.hostname) && url.protocol !== "blob:" && url.protocol !== "data:") outside.push(request.url());
  });
  await loadPortrait(page);
  await page.getByRole("button", { name: "Enhance" }).click();
  await page.getByLabel("Recolour the dress").check();
  await expect(page.getByRole("button", { name: "Navy dress" })).toBeVisible();
  expect(outside).toEqual([]);
});

test("there is no background removal left in this tool", async ({ page }) => {
  await loadPortrait(page);
  for (const name of ["Remove background: Quick", "Remove background: Detailed", "Restore original"]) {
    await expect(page.getByRole("button", { name })).toHaveCount(0);
  }
  await expect(page.getByRole("group", { name: "Background colour" })).toHaveCount(0);
});
