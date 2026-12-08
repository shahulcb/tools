import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { downloaded, isEncrypted, MM, opensWith, pageTexts, pdfFile, photoPdf, qpdf, textPdf } from "./pdf-helpers";

const fixture = (name: string) => join(__dirname, "fixtures", name);
const fileInput = (page: Page) => page.locator('input[type="file"]').first();

async function downloadResult(page: Page, name: RegExp = /^Download/, timeout = 30_000) {
  await expect(page.getByRole("region", { name: "Result" })).toBeVisible({ timeout });
  const promise = page.waitForEvent("download");
  await page.getByRole("region", { name: "Result" }).getByRole("button", { name }).first().click();
  return downloaded(await promise);
}

test.describe("navigation", () => {
  test("opens on Merge and lists all nine tools", async ({ page }) => {
    await page.goto("/pdf-manager");
    await expect(page).toHaveURL(/\/pdf-manager\/merge$/);
    await expect(page.getByRole("navigation", { name: "PDF tools" }).getByRole("link")).toHaveCount(9);
    await expect(page.getByRole("link", { name: "Merge PDFs & images" })).toHaveAttribute("aria-current", "page");
  });

  test("Image to PDF on the dashboard opens its own tool, not the PDF Manager", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("main").getByRole("link", { name: /Image to PDF/ }).click();
    await expect(page).toHaveURL(/\/image-to-pdf$/);
  });

  test("the PDF Manager keeps its own Image to PDF operation", async ({ page }) => {
    await page.goto("/pdf-manager/merge");
    await page.getByRole("navigation", { name: "PDF tools" }).getByRole("link", { name: "Image to PDF" }).click();
    await expect(page).toHaveURL(/\/pdf-manager\/image-to-pdf$/);
  });
});

test.describe("merge", () => {
  test.beforeEach(async ({ page }) => page.goto("/pdf-manager/merge"));

  test("combines PDFs and an image in the chosen order", async ({ page }) => {
    await fileInput(page).setInputFiles([pdfFile("a.pdf", await textPdf(2, "Alpha")), pdfFile("b.pdf", await textPdf(3, "Beta"))]);
    await fileInput(page).setInputFiles(fixture("single-card.png"));
    await expect(page.getByRole("list", { name: "Files in order" }).getByRole("listitem")).toHaveCount(3);
    await page.getByRole("button", { name: "Move b.pdf up" }).click();
    await page.getByRole("button", { name: "Merge files" }).click();
    const merged = await downloadResult(page);
    const texts = await pageTexts(merged);
    expect(texts).toEqual(["Beta 1", "Beta 2", "Beta 3", "Alpha 1", "Alpha 2", ""]);
    // The image is wider than tall, so its A4 page turns to landscape.
    const last = (await PDFDocument.load(merged)).getPage(5);
    expect(last.getWidth()).toBeCloseTo(841.89, 1);
    expect(last.getHeight()).toBeCloseTo(595.28, 1);
  });

  test("drags a file to a new position", async ({ page }) => {
    await fileInput(page).setInputFiles([pdfFile("first.pdf", await textPdf(1, "First")), pdfFile("second.pdf", await textPdf(1, "Second"))]);
    await expect(page.getByRole("list", { name: "Files in order" }).getByRole("listitem")).toHaveCount(2);
    const handle = page.getByRole("button", { name: "Drag to move second.pdf" });
    const target = (await page.getByRole("button", { name: "Drag to move first.pdf" }).boundingBox())!;
    const start = (await handle.boundingBox())!;
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + target.width / 2, target.y - 10, { steps: 12 });
    await page.mouse.up();
    await page.getByRole("button", { name: "Merge files" }).click();
    expect(await pageTexts(await downloadResult(page))).toEqual(["Second 1", "First 1"]);
  });

  test("makes image pages the picture's size when asked", async ({ page }) => {
    await fileInput(page).setInputFiles(fixture("single-card.png"));
    await page.getByText("Same size as the picture").click();
    await page.getByRole("button", { name: "Merge files" }).click();
    const merged = await PDFDocument.load(await downloadResult(page));
    const image = await readFile(fixture("single-card.png"));
    expect(merged.getPage(0).getWidth()).toBe(image.readUInt32BE(16));
  });

  test("fits under a size limit", async ({ page }) => {
    const photos = await photoPdf();
    await fileInput(page).setInputFiles([pdfFile("photos.pdf", photos), pdfFile("more.pdf", await textPdf(1))]);
    await page.getByLabel("Limit the size of the output file").check();
    await page.getByLabel("Maximum size").fill("300");
    await page.getByLabel("Size unit").selectOption("KB");
    await page.getByRole("button", { name: "Merge files" }).click();
    const merged = await downloadResult(page);
    expect(photos.length).toBeGreaterThan(300 * 1024);
    expect(merged.length).toBeLessThanOrEqual(300 * 1024);
    expect((await PDFDocument.load(merged)).getPageCount()).toBe(4);
  });

  test("keeps good files and names one that can't be read", async ({ page }) => {
    await fileInput(page).setInputFiles([pdfFile("good.pdf", await textPdf(1)), pdfFile("broken.pdf", Buffer.from("%PDF-1.7\ngarbage"))]);
    await expect(page.getByText("Couldn't read broken.pdf, so it was left out.")).toBeVisible();
    await expect(page.getByRole("list", { name: "Files in order" }).getByRole("listitem")).toHaveCount(1);
  });

  test("asks for the password of a protected PDF", async ({ page }) => {
    await fileInput(page).setInputFiles([fixture("two-cards-encrypted.pdf"), fixture("two-cards.pdf")]);
    const dialog = page.getByRole("dialog", { name: "This PDF is password protected" });
    await dialog.getByLabel("Password").fill("ABCD1990");
    await dialog.getByRole("button", { name: "Open PDF" }).click();
    await expect(page.getByRole("list", { name: "Files in order" }).getByRole("listitem")).toHaveCount(2);
  });
});

test.describe("split", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/pdf-manager/split");
    await fileInput(page).setInputFiles(pdfFile("doc.pdf", await textPdf(5)));
    await expect(page.getByText(/^5 pages ·/)).toBeVisible();
  });

  test("splits by ranges into a zip", async ({ page }) => {
    await page.getByText("A separate PDF for each range").click();
    await page.getByLabel("Pages / ranges").fill("1-2, 4-5");
    await page.getByRole("button", { name: "Split PDF" }).click();
    const zip = unzipSync(new Uint8Array(await downloadResult(page, /Download all/)));
    expect(Object.keys(zip).sort()).toEqual(["doc-pages-1-2.pdf", "doc-pages-4-5.pdf"]);
    expect(await pageTexts(zip["doc-pages-4-5.pdf"])).toEqual(["Page 4", "Page 5"]);
  });

  test("explains a bad range", async ({ page }) => {
    await page.getByText("A separate PDF for each range").click();
    await page.getByLabel("Pages / ranges").fill("1-9");
    await page.getByRole("button", { name: "Split PDF" }).click();
    await expect(page.getByText('This PDF has 5 pages, so "1-9" is out of range.')).toBeVisible();
  });

  test("puts every page in its own file", async ({ page }) => {
    await page.getByText("Every page separately").click();
    await page.getByRole("button", { name: "Split PDF" }).click();
    const zip = unzipSync(new Uint8Array(await downloadResult(page, /Download all/)));
    expect(Object.keys(zip)).toHaveLength(5);
  });

  test("cuts into parts of N pages", async ({ page }) => {
    await page.getByText("Every N pages", { exact: true }).click();
    await page.getByLabel("Pages in each part").fill("2");
    await page.getByRole("button", { name: "Split PDF" }).click();
    const zip = unzipSync(new Uint8Array(await downloadResult(page, /Download all/)));
    expect(Object.keys(zip).sort()).toEqual(["doc-page-5.pdf", "doc-pages-1-2.pdf", "doc-pages-3-4.pdf"]);
    expect(await pageTexts(zip["doc-pages-3-4.pdf"])).toEqual(["Page 3", "Page 4"]);
  });

  test("takes the pages typed into the ranges box", async ({ page }) => {
    await page.getByLabel("Pages / ranges").fill("2, 4");
    await page.getByRole("button", { name: "Split PDF" }).click();
    expect(await pageTexts(await downloadResult(page))).toEqual(["Page 2", "Page 4"]);
  });

  test("extracts clicked pages into one file", async ({ page }) => {
    await page.getByRole("button", { name: "Select page 4" }).click();
    await page.getByRole("button", { name: "Select page 2" }).click();
    await expect(page.getByText("Clicked: 2, 4")).toBeVisible();
    await page.getByRole("button", { name: "Split PDF" }).click();
    expect(await pageTexts(await downloadResult(page))).toEqual(["Page 2", "Page 4"]);
  });
});

test.describe("compress", () => {
  test("shrinks photos but keeps text, then shows before and after", async ({ page }) => {
    await page.goto("/pdf-manager/compress");
    const photos = await photoPdf();
    await fileInput(page).setInputFiles(pdfFile("photos.pdf", photos));
    await page.getByRole("button", { name: "Compress", exact: true }).click();
    await expect(page.getByRole("region", { name: "Result" }).getByText(/% smaller/)).toBeVisible({ timeout: 30_000 });
    const output = await downloadResult(page);
    expect(output.length).toBeLessThan(photos.length * 0.5);
    expect(await pageTexts(output)).toEqual(["Page 1", "Page 2", "Page 3"]);
  });

  test("the strongest level turns pages into pictures", async ({ page }) => {
    await page.goto("/pdf-manager/compress");
    await fileInput(page).setInputFiles(pdfFile("photos.pdf", await photoPdf()));
    await page.getByLabel("Preserve text quality").uncheck();
    await page.getByLabel(/^Compression level/).fill("100");
    await page.getByRole("button", { name: "Compress", exact: true }).click();
    const output = await downloadResult(page);
    expect(await pageTexts(output)).toEqual(["", "", ""]);
  });

  test("a maximum size preset compresses until it fits", async ({ page }) => {
    await page.goto("/pdf-manager/compress");
    await fileInput(page).setInputFiles(pdfFile("photos.pdf", await photoPdf()));
    await page.getByRole("button", { name: "200 KB" }).click();
    await expect(page.getByLabel("Maximum size", { exact: true })).toHaveValue("200");
    await expect(page.getByLabel(/^Compression level/)).toBeDisabled();
    await page.getByRole("button", { name: "Compress", exact: true }).click();
    const output = await downloadResult(page, /^Download/, 60_000);
    expect(output.length).toBeLessThanOrEqual(200 * 1024);
  });

  test("says when a file is already compact", async ({ page }) => {
    await page.goto("/pdf-manager/compress");
    await fileInput(page).setInputFiles(pdfFile("text.pdf", await textPdf(1)));
    await page.getByRole("button", { name: "Compress", exact: true }).click();
    await expect(page.getByText(/already compact|% smaller/)).toBeVisible();
  });
});

test.describe("PDF to image", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/pdf-manager/pdf-to-image");
    await fileInput(page).setInputFiles(pdfFile("doc.pdf", await textPdf(3)));
    await expect(page.getByText(/^3 pages ·/)).toBeVisible();
  });

  test("saves every page as a JPG at the chosen resolution", async ({ page }) => {
    await page.getByRole("button", { name: "Convert to images" }).click();
    const zip = unzipSync(new Uint8Array(await downloadResult(page, /Download all/)));
    expect(Object.keys(zip)).toEqual(["doc-page-1.jpg", "doc-page-2.jpg", "doc-page-3.jpg"]);
    const jpeg = Buffer.from(zip["doc-page-1.jpg"]);
    expect(jpeg.readUInt16BE(14)).toBe(150);
  });

  test("saves chosen pages as PNG", async ({ page }) => {
    await page.getByText("PNG", { exact: true }).click();
    await page.getByLabel("Quality (resolution)").selectOption("300");
    await page.getByLabel("Pages", { exact: true }).fill("2");
    await page.getByRole("button", { name: "Convert to images" }).click();
    const png = await downloadResult(page);
    expect(png.readUInt32BE(16)).toBe(2480);
    expect(png.readUInt32BE(20)).toBe(3508);
  });
});

test.describe("unlock", () => {
  test.beforeEach(async ({ page }) => page.goto("/pdf-manager/unlock"));

  test("removes a password, after rejecting a wrong one", async ({ page }) => {
    await fileInput(page).setInputFiles(fixture("two-cards-encrypted.pdf"));
    await page.getByLabel(/^Password \(used for every file/).fill("nope");
    await page.getByRole("button", { name: "Unlock", exact: true }).click();
    await expect(page.getByText("That password didn't work.")).toBeVisible();
    await page.getByLabel(/^Password \(used for every file/).fill("ABCD1990");
    await page.getByRole("button", { name: "Unlock", exact: true }).click();
    const unlocked = await downloadResult(page);
    expect(await opensWith(unlocked, "")).toBe(true);
    expect(await isEncrypted(unlocked)).toBe(false);
    expect((await PDFDocument.load(unlocked)).getPageCount()).toBe(1);
  });

  test("removes restrictions from a PDF that opens without a password", async ({ page }) => {
    const restricted = (await qpdf(["/in.pdf", "--encrypt", "--user-password=", "--owner-password=owner", "--bits=256", "--print=none", "--", "/out.pdf"], await textPdf(1))).output!;
    expect(await isEncrypted(restricted)).toBe(true);
    await fileInput(page).setInputFiles(pdfFile("restricted.pdf", Buffer.from(restricted)));
    await expect(page.getByText(/printing or copying is restricted/)).toBeVisible();
    await page.getByRole("button", { name: "Unlock", exact: true }).click();
    expect(await isEncrypted(await downloadResult(page))).toBe(false);
  });

  test("says when there's nothing to unlock", async ({ page }) => {
    await fileInput(page).setInputFiles(pdfFile("plain.pdf", await textPdf(1)));
    await expect(page.getByText("Not password protected")).toBeVisible();
  });
});

test.describe("protect", () => {
  test("adds a password that really protects the file", async ({ page }) => {
    await page.goto("/pdf-manager/protect");
    await fileInput(page).setInputFiles(pdfFile("doc.pdf", await textPdf(2)));
    await page.getByLabel("Password to open the PDF").fill("kerala2026");
    await page.getByLabel("Repeat the password").fill("kerala2025");
    await expect(page.getByRole("main").getByRole("alert")).toContainText("don't match");
    await expect(page.getByRole("button", { name: "Protect with password" })).toBeDisabled();
    await page.getByLabel("Repeat the password").fill("kerala2026");
    await page.getByRole("button", { name: "Protect with password" }).click();
    const protectedPdf = await downloadResult(page);

    expect(await opensWith(protectedPdf, "")).toBe(false);
    expect(await opensWith(protectedPdf, "wrong")).toBe(false);
    const opened = await qpdf(["--password=kerala2026", "--decrypt", "/in.pdf", "/out.pdf"], protectedPdf);
    expect(await pageTexts(opened.output!)).toEqual(["Page 1", "Page 2"]);
  });
});

test.describe("organize", () => {
  test("reorders, rotates and deletes pages", async ({ page }) => {
    await page.goto("/pdf-manager/organize");
    await fileInput(page).setInputFiles(pdfFile("doc.pdf", await textPdf(3)));
    await expect(page.getByText("3 of 3 pages kept")).toBeVisible();
    await page.getByRole("button", { name: "Delete page 2" }).click();
    await page.getByRole("button", { name: "Rotate page 1 right" }).click();
    await page.getByRole("button", { name: "Move page 3 earlier" }).click();
    await expect(page.getByText("2 of 3 pages kept")).toBeVisible();
    await page.getByRole("button", { name: "Save PDF" }).click();
    const output = await PDFDocument.load(await downloadResult(page));
    expect(await pageTexts(await output.save())).toEqual(["Page 3", "Page 1"]);
    expect(output.getPage(1).getRotation().angle).toBe(90);
    expect(output.getPage(0).getRotation().angle).toBe(0);
  });

  test("drags a page to a new position", async ({ page }) => {
    await page.goto("/pdf-manager/organize");
    await fileInput(page).setInputFiles(pdfFile("doc.pdf", await textPdf(3)));
    const pages = page.getByRole("list", { name: "Pages" }).getByRole("listitem");
    await pages.nth(2).dragTo(pages.nth(0));
    await page.getByRole("button", { name: "Save PDF" }).click();
    expect(await pageTexts(await downloadResult(page))).toEqual(["Page 3", "Page 1", "Page 2"]);
  });
});

test.describe("crop", () => {
  /** Drags a box across the middle of the page preview, which is how a crop starts. */
  async function drawBox(page: Page) {
    const frame = page.getByRole("img", { name: /^Page 1$/ });
    const box = (await frame.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.8, { steps: 8 });
    await page.mouse.up();
  }

  test("trims the margins typed in, at the exact size", async ({ page }) => {
    await page.goto("/pdf-manager/crop");
    await fileInput(page).setInputFiles(pdfFile("doc.pdf", await textPdf(2)));
    await drawBox(page);
    await page.getByLabel("Top (mm)").fill("20");
    await page.getByLabel("Left (mm)").fill("10");
    await page.getByLabel("Right (mm)").fill("0");
    await page.getByLabel("Bottom (mm)").fill("0");
    await page.getByRole("button", { name: "Copy to all pages" }).click();
    await page.getByRole("button", { name: "Crop PDF" }).click();
    const output = await PDFDocument.load(await downloadResult(page));
    for (const pdfPage of output.getPages()) {
      expect(pdfPage.getWidth() / MM).toBeCloseTo(200, 0);
      expect(pdfPage.getHeight() / MM).toBeCloseTo(277, 0);
    }
  });

  test("crops the displayed top of a rotated page, and only the page with a box", async ({ page }) => {
    await page.goto("/pdf-manager/crop");
    await fileInput(page).setInputFiles(pdfFile("turned.pdf", await textPdf(2, "Page", { rotate: 90 })));
    await drawBox(page);
    for (const [side, value] of [["Top", "20"], ["Right", "0"], ["Bottom", "0"], ["Left", "0"]] as const) {
      await page.getByLabel(`${side} (mm)`).fill(value);
    }
    await page.getByRole("button", { name: "Crop PDF" }).click();
    const output = await PDFDocument.load(await downloadResult(page));
    // Turned 90°, the top on screen is the page's own left edge, so the width shrinks.
    expect(output.getPage(0).getWidth() / MM).toBeCloseTo(190, 0);
    expect(output.getPage(0).getHeight() / MM).toBeCloseTo(297, 0);
    expect(output.getPage(1).getWidth() / MM).toBeCloseTo(210, 0);
  });

  test("drawing a box across the page sets all four margins", async ({ page }) => {
    await page.goto("/pdf-manager/crop");
    await fileInput(page).setInputFiles(pdfFile("doc.pdf", await textPdf(1)));
    await expect(page.getByRole("button", { name: "Crop PDF" })).toBeDisabled();
    await drawBox(page);
    for (const side of ["Top", "Right", "Bottom", "Left"]) {
      await expect(page.getByLabel(`${side} (mm)`)).not.toHaveValue("0");
    }
    await expect(page.getByText("1 of 1 pages cropped.")).toBeVisible();
  });

  test("dragging an edge handle sets that margin", async ({ page }) => {
    await page.goto("/pdf-manager/crop");
    await fileInput(page).setInputFiles(pdfFile("doc.pdf", await textPdf(1)));
    await drawBox(page);
    const handle = page.getByRole("button", { name: /^Bottom edge/ });
    const before = await page.getByLabel("Bottom (mm)").inputValue();
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y - 60, { steps: 5 });
    await page.mouse.up();
    await expect(page.getByLabel("Bottom (mm)")).not.toHaveValue(before);
  });

  test("keeps only the pages that were cropped", async ({ page }) => {
    await page.goto("/pdf-manager/crop");
    await fileInput(page).setInputFiles(pdfFile("doc.pdf", await textPdf(3)));
    await drawBox(page);
    await page.getByLabel("Keep only the pages I cropped").check();
    await page.getByRole("button", { name: "Crop PDF" }).click();
    const output = await PDFDocument.load(await downloadResult(page));
    expect(output.getPageCount()).toBe(1);
  });
});
