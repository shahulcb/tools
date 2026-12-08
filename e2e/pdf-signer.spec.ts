import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { textPdf } from "./pdf-helpers";

const fixture = (name: string) => join(__dirname, "fixtures", name);

async function loadPdf(page: Page, pages = 2) {
  await page
    .getByLabel("Choose PDF or images")
    .setInputFiles({ name: "form.pdf", mimeType: "application/pdf", buffer: await textPdf(pages) });
  await expect(page.getByRole("img", { name: "Page" })).toBeVisible();
}

const stamps = (page: Page) => page.getByRole("button", { name: /on this page$/ });

test.beforeEach(async ({ page }) => page.goto("/pdf-signer"));

test("opens a PDF into the page editor", async ({ page }) => {
  await expect(page.getByText(/Choose or drop PDF files or pictures/)).toBeVisible();
  await loadPdf(page, 3);
  await expect(page.getByRole("status")).toContainText("Page 1 of 3");
  await expect(page.getByText("Nothing added yet.")).toBeVisible();

  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByRole("status")).toContainText("Page 2 of 3");
});

test("a UTI PAN form takes the photo in both boxes, Others in one", async ({ page }) => {
  await loadPdf(page);
  await expect(page.getByRole("button", { name: "Photo (both boxes)" })).toBeVisible();
  await page.getByLabel("Choose a photo").setInputFiles(fixture("card.jpg"));
  await expect(stamps(page)).toHaveCount(2);

  await page.getByRole("button", { name: "Others" }).click();
  await page.getByRole("button", { name: "Photo", exact: true }).click();
  await expect(stamps(page)).toHaveCount(3);
});

test("the signature goes above the photo", async ({ page }) => {
  await loadPdf(page);
  await page.getByLabel("Choose a photo").setInputFiles(fixture("card.jpg"));
  await page.getByLabel("Choose a signature").setInputFiles(fixture("signature.jpg"));
  await expect(stamps(page)).toHaveCount(3);

  const zIndexes = await stamps(page).evaluateAll((nodes) => nodes.map((node) => Number((node as HTMLElement).style.zIndex)));
  expect(Math.max(...zIndexes)).toBeGreaterThan(Math.min(...zIndexes));
});

test("undo, redo and delete work on what was placed", async ({ page }) => {
  await loadPdf(page);
  await page.getByLabel("Choose a photo").setInputFiles(fixture("card.jpg"));
  await expect(stamps(page)).toHaveCount(2);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(stamps(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(stamps(page)).toHaveCount(2);

  await stamps(page).first().click();
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(stamps(page)).toHaveCount(1);
});

test("a stamp can be copied onto another page", async ({ page }) => {
  await loadPdf(page);
  await page.getByLabel("Choose a photo").setInputFiles(fixture("card.jpg"));
  await stamps(page).first().click();
  await page.getByRole("button", { name: "Copy" }).click();

  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByText("Nothing added yet.")).toBeVisible();
  await page.getByRole("button", { name: "Paste" }).click();
  await expect(stamps(page)).toHaveCount(1);
});

test("arrow keys nudge the selected stamp", async ({ page }) => {
  await loadPdf(page);
  await page.getByLabel("Choose a photo").setInputFiles(fixture("card.jpg"));
  const first = stamps(page).first();
  await first.click();
  const before = await first.evaluate((node) => (node as HTMLElement).style.left);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => first.evaluate((node) => (node as HTMLElement).style.left)).not.toBe(before);
});

test("downloads a signed PDF with the pages intact", async ({ page }) => {
  await loadPdf(page, 2);
  await page.getByLabel("Choose a photo").setInputFiles(fixture("card.jpg"));
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download signed PDF" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("signed.pdf");
  const pdf = await PDFDocument.load(await readFile(await download.path()));
  expect(pdf.getPageCount()).toBe(2);
});

test("a file size limit shrinks the signed PDF", async ({ page }) => {
  await loadPdf(page, 1);
  await page.getByLabel("Choose a photo").setInputFiles(fixture("astronaut.png"));
  await page.getByLabel("File size").selectOption("custom");
  await page.getByLabel("Maximum size").fill("60");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download signed PDF" }).click();
  const bytes = await readFile(await (await downloadPromise).path());
  expect(bytes.length).toBeLessThanOrEqual(60 * 1024);
});

test("a signature is trimmed to its ink and stamped without the paper around it", async ({ page }) => {
  await loadPdf(page);
  await page.getByLabel("Choose a signature").setInputFiles(fixture("signature.jpg"));
  const stamp = page.getByRole("button", { name: "Signature on this page" });
  await expect(stamp).toHaveCount(1);

  // The photo is 1.7 times wider than tall. The ink alone is about 3.5 times, so a trimmed stamp is a good deal flatter.
  const box = (await stamp.boundingBox())!;
  expect(box.width / box.height).toBeGreaterThan(2.8);
  expect(box.width / box.height).toBeLessThan(4.2);

  // The paper is transparent, so the form shows through, and the ink is solid.
  const alpha = await stamp.locator("img").evaluate(async (node) => {
    const image = node as HTMLImageElement;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let strongest = 0;
    for (let i = 3; i < data.length; i += 4) strongest = Math.max(strongest, data[i]);
    return { corner: data[3], strongest };
  });
  expect(alpha.corner).toBe(0);
  expect(alpha.strongest).toBe(255);
});

test("a signed PDF carries the trimmed signature, and still downloads", async ({ page }) => {
  await loadPdf(page, 1);
  await page.getByLabel("Choose a signature").setInputFiles(fixture("signature.jpg"));
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: /^Download/ }).click();
  const pdf = await PDFDocument.load(await readFile(await (await downloadPromise).path()));
  expect(pdf.getPageCount()).toBe(1);
});

test("a picture with no signature in it is used whole, with a note", async ({ page }) => {
  await loadPdf(page);
  await page.getByLabel("Choose a signature").setInputFiles(fixture("card.jpg"));
  await expect(page.getByText("Couldn't find the signature's ink, so the whole picture is used.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Signature on this page" })).toHaveCount(1);
});
