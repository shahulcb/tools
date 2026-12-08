import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

const MM = 72 / 25.4;
const portrait = join(__dirname, "fixtures", "astronaut.png");

async function loadPhoto(page: Page) {
  await page.getByLabel("Choose photo").setInputFiles(portrait);
  await expect(page.getByRole("img", { name: "Passport photo" })).toBeVisible();
  await expect(page.getByText("Finding the face…")).toBeHidden({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => page.goto("/passport-photo"));

test("fills an A4 sheet with copies and says how many fit", async ({ page }) => {
  await expect(page.getByRole("status")).toContainText("A4, up to 25 per sheet");
  await loadPhoto(page);
  await page.getByRole("button", { name: /^Create photos/ }).click();
  const canvas = page.getByRole("img", { name: "Photo sheet" });
  await expect(canvas).toBeVisible();
  // The sheet is drawn at A4, 300 DPI, so it prints at true size.
  expect(await canvas.evaluate((node) => [(node as HTMLCanvasElement).width, (node as HTMLCanvasElement).height])).toEqual([2480, 3508]);
});

test("downloads a true-size PDF with one page per sheet", async ({ page }) => {
  await loadPhoto(page);
  await page.getByLabel("Number of copies").fill("4");
  await page.getByRole("button", { name: /^Create photos/ }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("passport-photos.pdf");

  const pdf = await PDFDocument.load(await readFile(await download.path()));
  expect(pdf.getPageCount()).toBe(1);
  expect(pdf.getPage(0).getWidth() / MM).toBeCloseTo(210, 0);
  expect(pdf.getPage(0).getHeight() / MM).toBeCloseTo(297, 0);
});

test("more copies than fit run onto a second sheet", async ({ page }) => {
  await loadPhoto(page);
  await page.getByLabel("Number of copies").fill("30");
  await expect(page.getByRole("status")).toContainText("2 sheets");
  await page.getByRole("button", { name: /^Create photos/ }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download" }).click();
  const pdf = await PDFDocument.load(await readFile(await (await downloadPromise).path()));
  expect(pdf.getPageCount()).toBe(2);
});

test("smaller paper holds fewer photos, and a wider border fewer still", async ({ page }) => {
  await page.getByLabel("Choose paper").selectOption("4x6");
  await expect(page.getByRole("status")).toContainText("4 × 6 inch, up to 6 per sheet");
  await page.getByLabel("Border size (mm)").fill("10");
  await expect(page.getByRole("status")).toContainText("up to 2 per sheet");
});

test("Download waits for Create photos, and sliders send you back to it", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Download" })).toBeDisabled();
  await loadPhoto(page);
  await expect(page.getByRole("button", { name: "Download" })).toBeDisabled();
  await page.getByRole("button", { name: /^Create photos/ }).click();
  await expect(page.getByRole("button", { name: "Download" })).toBeEnabled();

  await page.getByLabel("Brightness").fill("40");
  await expect(page.getByRole("button", { name: "Download" })).toBeDisabled();
});

test("the uploaded photo shows at once, and the sheet appears below it", async ({ page }) => {
  await expect(page.getByRole("img", { name: "Passport photo" })).toHaveCount(0);
  await loadPhoto(page);

  const photo = page.getByRole("img", { name: "Passport photo" });
  await expect(photo).toBeVisible();
  // It is the finished 35 × 45 mm photo at 300 DPI, not the file that was uploaded.
  expect(await photo.evaluate((node) => [(node as HTMLCanvasElement).width, (node as HTMLCanvasElement).height])).toEqual([413, 531]);
  await expect(page.getByRole("status")).toContainText("Press Create photos to fill it.");
  await expect(page.getByRole("region", { name: "Sheet preview" })).toHaveCount(0);

  await page.getByRole("button", { name: /^Create photos/ }).click();
  const sheet = page.getByRole("region", { name: "Sheet preview" });
  await expect(sheet.getByRole("img", { name: "Photo sheet" })).toBeVisible();
  // The photo stays where it was, so it can still be adjusted.
  await expect(photo).toBeVisible();
  expect((await photo.boundingBox())!.y).toBeLessThan((await sheet.boundingBox())!.y);
});

test("every sheet is shown when the copies spill over", async ({ page }) => {
  await loadPhoto(page);
  await page.getByLabel("Number of copies").fill("30");
  await page.getByRole("button", { name: /^Create photos/ }).click();
  const sheet = page.getByRole("region", { name: "Sheet preview" });
  await expect(sheet.getByRole("heading", { name: "Sheet preview · 2 pages" })).toBeVisible();
  await expect(sheet.getByRole("img", { name: /^Photo sheet, page/ })).toHaveCount(2);
});

test("editing after Create photos clears the sheet", async ({ page }) => {
  await loadPhoto(page);
  await page.getByRole("button", { name: /^Create photos/ }).click();
  await expect(page.getByRole("region", { name: "Sheet preview" })).toBeVisible();

  await page.getByLabel("Contrast").fill("25");
  await expect(page.getByRole("region", { name: "Sheet preview" })).toHaveCount(0);
  await expect(page.getByRole("img", { name: "Passport photo" })).toBeVisible();
});

test("zoom and drag move the picture inside the photo frame", async ({ page }) => {
  await loadPhoto(page);
  // Off-centre, because zoom is centred and barely changes the middle pixel.
  const sample = () =>
    page.getByRole("img", { name: "Passport photo" }).evaluate((node) => {
      const canvas = node as HTMLCanvasElement;
      const context = canvas.getContext("2d")!;
      const data = context.getImageData(Math.round(canvas.width * 0.2), Math.round(canvas.height * 0.15), 1, 1).data;
      return Array.from(data.slice(0, 3));
    });

  const before = await sample();
  await page.getByRole("slider", { name: /^Zoom/ }).fill("220");
  await expect.poll(sample).not.toEqual(before);
  await expect(page.getByRole("button", { name: "Reset position" })).toBeEnabled();

  // Dragging the stage moves the picture too.
  const zoomed = await sample();
  const stage = page.getByRole("group", { name: /^Passport photo/ });
  const box = (await stage.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 60, { steps: 6 });
  await page.mouse.up();
  await expect.poll(sample).not.toEqual(zoomed);

  await page.getByRole("button", { name: "Reset position" }).click();
  await expect.poll(sample).toEqual(before);
});

test("cuts a printed photo out of its background", async ({ page }) => {
  // The portrait as a print lying on a dark table.
  const dataUrl = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 1200;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#3a2a1c";
    context.fillRect(0, 0, 1200, 1200);
    context.drawImage(image, 350, 280, 500, 600);
    return canvas.toDataURL("image/png");
  }, (await readFile(portrait)).toString("base64"));

  await page.getByLabel("Choose photo").setInputFiles({ name: "print.png", mimeType: "image/png", buffer: Buffer.from(dataUrl.split(",")[1], "base64") });
  const photo = page.getByRole("img", { name: "Passport photo" });
  await expect(photo).toBeVisible({ timeout: 30_000 });
  // None of the table shows in the corners.
  const corners = await photo.evaluate((node) => {
    const canvas = node as HTMLCanvasElement;
    const context = canvas.getContext("2d")!;
    return [[3, 3], [canvas.width - 4, 3], [3, canvas.height - 4], [canvas.width - 4, canvas.height - 4]].map(([x, y]) =>
      Array.from(context.getImageData(x, y, 1, 1).data.slice(0, 3)),
    );
  });
  for (const [r, g, b] of corners) expect(Math.abs(r - 58) + Math.abs(g - 42) + Math.abs(b - 28)).toBeGreaterThan(30);
});

test("there is no background removal left in this tool", async ({ page }) => {
  await loadPhoto(page);
  for (const name of ["Remove background: Quick", "Remove background: Detailed", "Original background"]) {
    await expect(page.getByRole("button", { name })).toHaveCount(0);
  }
  await expect(page.getByLabel("Background colour")).toHaveCount(0);
});

test("manual crop changes the photo, and Reset position undoes it", async ({ page }) => {
  await loadPhoto(page);
  const photo = page.getByRole("img", { name: "Passport photo" });
  const picture = () => photo.evaluate((node) => (node as HTMLCanvasElement).toDataURL());
  const before = await picture();

  await page.getByRole("button", { name: "Manual crop" }).click();
  await page.getByRole("group", { name: /^Crop box/ }).press("Shift+ArrowRight");
  await page.getByRole("button", { name: "Apply crop" }).click();
  await expect.poll(picture).not.toBe(before);

  await page.getByRole("button", { name: "Reset position" }).click();
  await expect.poll(picture).toBe(before);
});

test("Enhance changes the picture, and it can be undone", async ({ page }) => {
  await loadPhoto(page);
  const picture = () => page.getByRole("img", { name: "Passport photo" }).evaluate((node) => (node as HTMLCanvasElement).toDataURL());
  const before = await picture();
  await page.getByRole("button", { name: "Enhance", exact: true }).click();
  await expect.poll(picture).not.toBe(before);
  await page.getByRole("button", { name: "Reset colours" }).click();
  await expect.poll(picture).toBe(before);
});
