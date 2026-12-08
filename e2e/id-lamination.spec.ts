import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { buildAadhaarLikePdf } from "./aadhaar-pdf";

const fixture = (name: string) => join(__dirname, "fixtures", name);
const topInput = (page: Page) => page.getByLabel("Choose PDF", { exact: true });

/** Reads the colour at the centre of a panel, which proves the crop landed on the right card. */
function centreColour(page: Page, name: "Front" | "Back") {
  return page.getByRole("img", { name: `${name} of card` }).evaluate((node) => {
    const canvas = node as HTMLCanvasElement;
    const context = canvas.getContext("2d");
    return Array.from(context!.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data.slice(0, 3));
  });
}

/** The test PDFs hold JPEGs, so decoded colours can drift by a level or two. */
function isNear(actual: number[], expected: number[]) {
  return actual.every((value, index) => Math.abs(value - expected[index]) <= 4);
}

const NAVY = [20, 40, 120];
const MAROON = [130, 20, 40];

/** Reads a panel's four corners, 4 pixels in. A white result means a sliver of the page is in the crop. */
function cornerColours(page: Page, name: "Front" | "Back") {
  return page.getByRole("img", { name: `${name} of card` }).evaluate((node) => {
    const canvas = node as HTMLCanvasElement;
    const context = canvas.getContext("2d")!;
    const { width, height } = canvas;
    return [[4, 4], [width - 5, 4], [width - 5, height - 5], [4, height - 5]].map(([x, y]) =>
      Array.from(context.getImageData(x, y, 1, 1).data.slice(0, 3)),
    );
  });
}

test.beforeEach(async ({ page }) => {
  await page.goto("/id-lamination");
});

test("auto crops both sides from one PDF, then exports a true-size A4 sheet", async ({ page }) => {
  await topInput(page).setInputFiles(fixture("two-cards.pdf"));
  await expect(page.getByRole("img", { name: "Back of card" })).toBeVisible();
  expect(isNear(await centreColour(page, "Front"), NAVY)).toBe(true);
  expect(isNear(await centreColour(page, "Back"), MAROON)).toBe(true);
  // JPEG noise shifts colours near edges, so check only that no white page shows in the crop.
  for (const colour of [...(await cornerColours(page, "Front")), ...(await cornerColours(page, "Back"))]) {
    expect(Math.min(...colour)).toBeLessThan(100);
  }

  await page.getByRole("button", { name: "Add to A4 (0/4)" }).click();
  await expect(page.getByRole("button", { name: "Add to A4 (1/4)" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Front of card" })).toBeHidden();

  await page.getByRole("button", { name: "Preview A4" }).click();
  await expect(page.getByRole("img", { name: "Sheet with cards 1 to 1" })).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("id-cards.pdf");
  const pdf = await PDFDocument.load(await readFile(await download.path()));
  expect(pdf.getPageCount()).toBe(1);
  expect(pdf.getPage(0).getWidth()).toBeCloseTo(595.28, 1);
  expect(pdf.getPage(0).getHeight()).toBeCloseTo(841.89, 1);
});

test("asks for the password of a protected PDF and rejects a wrong one", async ({ page }) => {
  await topInput(page).setInputFiles(fixture("two-cards-encrypted.pdf"));
  const dialog = page.getByRole("dialog", { name: "This PDF is password protected" });
  await expect(dialog).toBeVisible();

  await dialog.getByLabel("Password").fill("WRONG");
  await dialog.getByRole("button", { name: "Open PDF" }).click();
  await expect(dialog.getByRole("alert")).toContainText("didn't work");

  await dialog.getByLabel("Password").fill("ABCD1990");
  await dialog.getByRole("button", { name: "Open PDF" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("img", { name: "Back of card" })).toBeVisible();
  expect(isNear(await centreColour(page, "Front"), NAVY)).toBe(true);
});

test("cancelling the password prompt leaves the tool usable", async ({ page }) => {
  await topInput(page).setInputFiles(fixture("two-cards-encrypted.pdf"));
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: /Add to A4/ })).toBeDisabled();

  await topInput(page).setInputFiles(fixture("two-cards.pdf"));
  await expect(page.getByRole("img", { name: "Back of card" })).toBeVisible();
});

test("handles several files in a row, starting a new sheet when one fills", async ({ page }) => {
  for (let count = 1; count <= 5; count++) {
    await topInput(page).setInputFiles(fixture("two-cards.pdf"));
    await expect(page.getByRole("img", { name: "Back of card" })).toBeVisible();
    await page.getByRole("button", { name: /Add to A4/ }).click();
    await expect(page.getByRole("img", { name: "Back of card" })).toBeHidden();
  }
  await expect(page.getByRole("button", { name: "Add to A4 (1/4)" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "5 cards on 2 sheets" })).toBeVisible();

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  const pdf = await PDFDocument.load(await readFile(await (await downloadPromise).path()));
  expect(pdf.getPageCount()).toBe(2);
});

test("manual crop updates the card and is remembered for that ID type", async ({ page }) => {
  await page.getByLabel("Auto crop").uncheck();
  await topInput(page).setInputFiles(fixture("two-cards.pdf"));
  await expect(page.getByRole("img", { name: "Front of card" })).toBeVisible();
  expect(isNear(await centreColour(page, "Front"), NAVY)).toBe(false);

  await page.getByRole("button", { name: "Crop" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Crop front side" });
  const frame = dialog.locator("canvas");
  const box = (await frame.boundingBox())!;
  // The page must actually be drawn, at its true proportions, for corners to be placed.
  expect(box.height / box.width).toBeCloseTo(297 / 210, 1);
  const drawnColour = await frame.evaluate((node) => {
    const canvas = node as HTMLCanvasElement;
    const y = Math.round(canvas.height * (177 / 297));
    const x = Math.round(canvas.width * (55 / 210));
    return Array.from(canvas.getContext("2d")!.getImageData(x, y, 1, 1).data.slice(0, 3));
  });
  expect(isNear(drawnColour, NAVY)).toBe(true);
  const pageMm = (xMm: number, yMm: number) => ({ x: box.x + (xMm / 210) * box.width, y: box.y + (yMm / 297) * box.height });
  const corners: [string, number, number][] = [
    ["Top left", 12, 150],
    ["Top right", 97.6, 150],
    ["Bottom right", 97.6, 204],
    ["Bottom left", 12, 204],
  ];
  for (const [name, x, y] of corners) {
    const handle = (await dialog.getByRole("button", { name: new RegExp(`^${name} corner`) }).boundingBox())!;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(pageMm(x, y).x, pageMm(x, y).y, { steps: 4 });
    await page.mouse.up();
  }
  await dialog.getByRole("button", { name: "Apply crop" }).click();
  await expect(dialog).toBeHidden();
  expect(isNear(await centreColour(page, "Front"), NAVY)).toBe(true);

  // The remembered position applies to the next file of this type, even with auto crop off.
  await page.getByRole("button", { name: "Remove front" }).click();
  await topInput(page).setInputFiles(fixture("two-cards.pdf"));
  await expect(page.getByRole("img", { name: "Front of card" })).toBeVisible();
  expect(isNear(await centreColour(page, "Front"), NAVY)).toBe(true);
});

test("arrow keys move crop corners, for keyboard users", async ({ page }) => {
  await topInput(page).setInputFiles(fixture("single-card.pdf"));
  await page.getByRole("button", { name: "Crop" }).first().click();
  const handle = page.getByRole("button", { name: /^Top left corner/ });
  const before = await handle.evaluate((node) => (node as HTMLElement).style.left);
  await handle.focus();
  await page.keyboard.press("Shift+ArrowRight");
  expect(await handle.evaluate((node) => (node as HTMLElement).style.left)).not.toBe(before);
});

test("images load per side, and a card with one side can be added", async ({ page }) => {
  await page.getByLabel("Add front side").setInputFiles(fixture("single-card.pdf"));
  await expect(page.getByRole("img", { name: "Front of card" })).toBeVisible();
  expect(isNear(await centreColour(page, "Front"), NAVY)).toBe(true);
  await expect(page.getByLabel("Add back side")).toBeAttached();
  await page.getByRole("button", { name: /Add to A4/ }).click();
  await expect(page.getByRole("button", { name: "Add to A4 (1/4)" })).toBeVisible();
});

test("a large pouch goes one above the other so it still fits on A4", async ({ page }) => {
  await page.getByLabel("Pouch size").selectOption("70x100");
  await expect(page.getByRole("button", { name: "Add to A4 (0/2)" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "too large" })).toHaveCount(0);
});

test("there are no image adjustment or arrangement controls", async ({ page }) => {
  for (const name of [/^Brightness/, /^Contrast/, /^Sharpen/, /^Gap/]) await expect(page.getByLabel(name)).toHaveCount(0);
  await expect(page.getByLabel("Arrange", { exact: true })).toHaveCount(0);
});

test("rejects a file that isn't really a PDF", async ({ page }) => {
  await topInput(page).setInputFiles({ name: "fake.pdf", mimeType: "application/pdf", buffer: Buffer.from("nope") });
  await expect(page.getByText("fake.pdf isn't a valid file for this tool.")).toBeVisible();
});

test("explains a damaged PDF that passes the type check", async ({ page }) => {
  await topInput(page).setInputFiles({ name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\ngarbage") });
  await expect(page.getByText("Couldn't read broken.pdf.")).toBeVisible();
});

test("recognises an e-Aadhaar PDF and takes front and back from the cut-out card", async ({ page }) => {
  await page.getByLabel("Choose ID Type").selectOption("nsdlpan");
  await page.getByLabel("Auto crop").uncheck();
  await topInput(page).setInputFiles({ name: "eaadhaar.pdf", mimeType: "application/pdf", buffer: await buildAadhaarLikePdf() });
  await expect(page.getByRole("img", { name: "Back of card" })).toBeVisible();
  await expect(page.getByLabel("Choose ID Type")).toHaveValue("aadhaar");
  await expect(page.getByText("Recognised E Aadhaar.")).toBeVisible();

  expect(isNear(await centreColour(page, "Front"), NAVY)).toBe(true);
  expect(isNear(await centreColour(page, "Back"), MAROON)).toBe(true);
  // The whole card and nothing else: no white page or frame line in the corners.
  for (const [name, colour] of [["Front", NAVY], ["Back", MAROON]] as const) {
    for (const corner of await cornerColours(page, name)) expect(isNear(corner, colour)).toBe(true);
  }
});

test("a remembered crop doesn't override the e-Aadhaar layout", async ({ page }) => {
  await page.evaluate(() =>
    localStorage.setItem(
      "id-card.crop-templates.v1",
      JSON.stringify({ aadhaar: { front: { pageIndex: 0, quad: [{ x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 0.5, y: 0.3 }, { x: 0, y: 0.3 }] } } }),
    ),
  );
  await topInput(page).setInputFiles({ name: "eaadhaar.pdf", mimeType: "application/pdf", buffer: await buildAadhaarLikePdf() });
  await expect(page.getByRole("img", { name: "Back of card" })).toBeVisible();
  expect(isNear(await centreColour(page, "Front"), NAVY)).toBe(true);
});

test("refuses an image, as only PDFs can be laminated", async ({ page }) => {
  await topInput(page).setInputFiles(fixture("single-card.png"));
  await expect(page.getByText("single-card.png isn't a valid file for this tool. Use PDF.")).toBeVisible();
  await expect(page.getByRole("img", { name: "Front of card" })).toBeHidden();

  await page.getByLabel("Add front side").setInputFiles(fixture("card.jpg"));
  await expect(page.getByText("card.jpg isn't a valid file for this tool. Use PDF.")).toBeVisible();
});
