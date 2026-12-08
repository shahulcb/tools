import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const fixture = (name: string) => join(__dirname, "fixtures", name);

function today(offsetMonths = 0) {
  const date = new Date();
  date.setMonth(date.getMonth() + offsetMonths);
  return `${String(date.getDate()).padStart(2, "0")}-${String(date.getMonth() + 1).padStart(2, "0")}-${date.getFullYear()}`;
}

/** Width and height from a JPEG's frame header. */
function jpegSize(jpeg: Buffer) {
  let offset = 2;
  while (!(jpeg[offset + 1] >= 0xc0 && jpeg[offset + 1] <= 0xc2)) offset += 2 + jpeg.readUInt16BE(offset + 2);
  return { width: jpeg.readUInt16BE(offset + 7), height: jpeg.readUInt16BE(offset + 5) };
}

function outputPixel(page: Page, name: string, fx: number, fy: number) {
  return page.getByRole("img", { name }).evaluate(
    (node, [x, y]) => {
      const canvas = node as HTMLCanvasElement;
      return Array.from(canvas.getContext("2d")!.getImageData(Math.floor(canvas.width * x), Math.floor(canvas.height * y), 1, 1).data.slice(0, 3));
    },
    [fx, fy],
  );
}

const checks = (page: Page) => page.getByRole("region", { name: "Requirements check" });

async function loadPhoto(page: Page) {
  await page.getByLabel("Choose photo").setInputFiles(fixture("astronaut.png"));
  await expect(page.getByRole("img", { name: "PSC photo" })).toBeVisible();
  await expect(page.getByText("Finding the face…")).toBeHidden({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => page.goto("/psc-photo"));

test("makes a Kerala PSC photo with name and date that meets the rules", async ({ page }) => {
  await loadPhoto(page);
  await expect(checks(page).getByText("Not ready yet")).toBeVisible();
  await page.getByLabel("Name of applicant").fill("ANJALI K");
  await page.getByLabel("Photo taken date").fill(today(-1));
  await expect(checks(page).getByText("Meets requirements")).toBeVisible();

  // The bottom band is white with dark text.
  expect(Math.min(...(await outputPixel(page, "PSC photo", 0.02, 0.97)))).toBeGreaterThan(240);
  const strip = await page.getByRole("img", { name: "PSC photo" }).evaluate((node) => {
    const canvas = node as HTMLCanvasElement;
    const { data } = canvas.getContext("2d")!.getImageData(0, canvas.height - 25, canvas.width, 25);
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] < 80) dark++;
    return dark;
  });
  expect(strip).toBeGreaterThan(50);

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download" }).click();
  const jpeg = await readFile(await (await download).path());
  expect(jpegSize(jpeg)).toEqual({ width: 150, height: 200 });
  expect(jpeg.length).toBeLessThanOrEqual(30 * 1024);
});

test("flags missing details, impossible dates and future dates", async ({ page }) => {
  await loadPhoto(page);
  await page.getByLabel("Name of applicant").fill("ANJALI K");
  await page.getByLabel("Photo taken date").fill("31-02-2026");
  await expect(checks(page).getByText("Photo date printed, as dd-mm-yyyy")).toBeVisible();
  await page.getByLabel("Photo taken date").fill(today(2));
  await expect(checks(page).getByText("The photo date can't be in the future")).toBeVisible();
  await expect(checks(page).getByText("Not ready yet")).toBeVisible();
});

test("an older photo date is a warning, not a failure", async ({ page }) => {
  await loadPhoto(page);
  await page.getByLabel("Name of applicant").fill("ANJALI K");
  await page.getByLabel("Photo taken date").fill(today(-9));
  await expect(checks(page).getByText("Meets requirements")).toBeVisible();
  await expect(checks(page).getByText(/within the last 6 months/)).toBeVisible();
});

test("makes the background white", async ({ page }) => {
  await loadPhoto(page);
  // Beside the head, at eye level, is the photo's own grey background.
  const before = await outputPixel(page, "PSC photo", 0.06, 0.4);
  expect(Math.min(...before)).toBeLessThan(240);
  await page.getByRole("button", { name: "White background: Quick" }).click();
  await expect(page.getByRole("button", { name: "Original background" })).toBeVisible({ timeout: 60_000 });
  expect(Math.min(...(await outputPixel(page, "PSC photo", 0.06, 0.4)))).toBeGreaterThanOrEqual(245);
});

test("zooms and moves with the keyboard, and resets to the face", async ({ page }) => {
  await loadPhoto(page);
  const stage = page.getByRole("group", { name: /PSC photo\. Drag/ });
  const before = await outputPixel(page, "PSC photo", 0.5, 0.4);
  await stage.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("+");
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(() => outputPixel(page, "PSC photo", 0.5, 0.4)).not.toEqual(before);
  await page.getByRole("button", { name: "Centre on face" }).click();
  await expect.poll(() => outputPixel(page, "PSC photo", 0.5, 0.4)).toEqual(before);
});

test("a custom size changes the output and the limit", async ({ page }) => {
  await page.getByLabel("Exam", { exact: true }).selectOption("custom");
  await page.getByLabel("Photo width").fill("200");
  await page.getByLabel("Photo height").fill("230");
  await page.getByLabel("Photo max KB").fill("20");
  await loadPhoto(page);
  await page.getByLabel("Name of applicant").fill("ANJALI K");
  await page.getByLabel("Photo taken date").fill(today(-1));
  await expect(checks(page).getByText("200 × 230 pixels")).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download" }).click();
  const jpeg = await readFile(await (await download).path());
  expect(jpegSize(jpeg)).toEqual({ width: 200, height: 230 });
  expect(jpeg.length).toBeLessThanOrEqual(20 * 1024);
});

test("cleans a photographed signature to white paper and dark ink at the right size", async ({ page }) => {
  await page.getByRole("tab", { name: "PSC Signature" }).click();
  await page.getByLabel("Choose signature").setInputFiles(fixture("signature.jpg"));
  await expect(page.getByRole("img", { name: "PSC signature" })).toBeVisible();
  // The paper was grey with a shadow. Almost nothing should be left in between white and ink.
  const greyShare = await page.getByRole("img", { name: "PSC signature" }).evaluate((node) => {
    const canvas = node as HTMLCanvasElement;
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    let grey = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] > 110 && data[i] < 250) grey++;
    return grey / (canvas.width * canvas.height);
  });
  expect(greyShare).toBeLessThan(0.03);
  // The frame fits the ink, so the signature fills most of the width.
  const inkWidth = await page.getByRole("img", { name: "PSC signature" }).evaluate((node) => {
    const canvas = node as HTMLCanvasElement;
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    let left = canvas.width;
    let right = 0;
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        if (data[(y * canvas.width + x) * 4] < 110) {
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
      }
    }
    return (right - left) / canvas.width;
  });
  expect(inkWidth).toBeGreaterThan(0.7);
  const ink = await page.getByRole("img", { name: "PSC signature" }).evaluate((node) => {
    const canvas = node as HTMLCanvasElement;
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    let darkest = 255;
    for (let i = 0; i < data.length; i += 4) darkest = Math.min(darkest, data[i]);
    return darkest;
  });
  expect(ink).toBeLessThan(90);
  await expect(checks(page).getByText("Meets requirements")).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download" }).click();
  const jpeg = await readFile(await (await download).path());
  expect(jpegSize(jpeg)).toEqual({ width: 150, height: 100 });
  expect(jpeg.length).toBeLessThanOrEqual(30 * 1024);
});

test("tabs switch with arrow keys, and each keeps its work", async ({ page }) => {
  await loadPhoto(page);
  await page.getByRole("tab", { name: "PSC Photo" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "PSC Signature" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "PSC Signature" })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("img", { name: "PSC photo" })).toBeVisible();
});

test("manual crop works for the photo and the signature", async ({ page }) => {
  const check = async (name: string, reset: string) => {
    const picture = () => page.getByRole("img", { name }).evaluate((node) => (node as HTMLCanvasElement).toDataURL());
    const before = await picture();
    await page.getByRole("button", { name: "Manual crop" }).click();
    await page.getByRole("group", { name: /^Crop box/ }).press("Shift+ArrowRight");
    await page.getByRole("button", { name: "Apply crop" }).click();
    await expect.poll(picture).not.toBe(before);
    await page.getByRole("button", { name: reset }).click();
    await expect.poll(picture).toBe(before);
  };

  await loadPhoto(page);
  await check("PSC photo", "Centre on face");
  await page.getByRole("tab", { name: "PSC Signature" }).click();
  await page.getByLabel("Choose signature").setInputFiles(fixture("signature.jpg"));
  await check("PSC signature", "Fit signature");
});

test("Enhance changes the picture, and it can be undone", async ({ page }) => {
  await loadPhoto(page);
  const picture = () => page.getByRole("img", { name: "PSC photo" }).evaluate((node) => (node as HTMLCanvasElement).toDataURL());
  const before = await picture();
  await page.getByRole("button", { name: "Enhance", exact: true }).click();
  await expect.poll(picture).not.toBe(before);
  await page.getByRole("button", { name: "Undo enhance" }).click();
  await expect.poll(picture).toBe(before);
});
