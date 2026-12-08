import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { grainyPicture, threeItemScan } from "./drawn-scan";
import { stubScanAgent } from "./scan-agent";

const MM = 72 / 25.4;
const fixture = (name: string) => join(__dirname, "fixtures", name);

async function addPictures(page: Page, names: string[]) {
  await page.getByLabel("Choose pictures").setInputFiles(names.map(fixture));
  await expect(page.getByRole("status").filter({ hasText: /scans?\s·/ })).toBeVisible();
}

async function pdfFrom(page: Page) {
  const promise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  return PDFDocument.load(await readFile(await (await promise).path()));
}

test.beforeEach(async ({ page }) => page.goto("/scanning-tool"));

test("each scan from the device is its own page in the list", async ({ page }) => {
  const agent = await stubScanAgent(page);
  await page.getByRole("button", { name: "Scan from device" }).click();
  await expect(page.getByText("1 page scanned.")).toBeVisible();
  await page.getByRole("button", { name: "Scan from device" }).click();
  await expect(page.getByRole("status").filter({ hasText: "2 scans · 2 sheets" })).toBeVisible();
  expect(agent.scans).toHaveLength(2);
  expect((await pdfFrom(page)).getPageCount()).toBe(2);
});

test("shows whether the scan agent is running, and offers it for download when it isn't", async ({ page }) => {
  await stubScanAgent(page);
  await page.reload();
  await expect(page.getByText("Scanner agent running · Epson DS-1630")).toBeVisible();

  await page.unroute(/.*/);
  await stubScanAgent(page, { fail: true });
  await page.reload();
  await expect(page.getByText("Scanner agent not running")).toBeVisible();
  await expect(page.getByRole("link", { name: "Download agent" })).toHaveAttribute("href", "/agent/download");
});

test("gives each scan its own page unless told otherwise", async ({ page }) => {
  await addPictures(page, ["card.jpg", "single-card.png", "astronaut.png"]);
  await expect(page.getByRole("status").filter({ hasText: "3 sheets" })).toBeVisible();
  expect((await pdfFrom(page)).getPageCount()).toBe(3);
});

test("puts several scans together on one A4 sheet when asked", async ({ page }) => {
  await addPictures(page, ["card.jpg", "single-card.png", "astronaut.png"]);
  await page.getByText("Several on one page").click();
  await expect(page.getByRole("status").filter({ hasText: "1 sheet" })).toBeVisible();
  const pdf = await pdfFrom(page);
  expect(pdf.getPageCount()).toBe(1);
  expect(pdf.getPage(0).getWidth() / MM).toBeCloseTo(210, 0);
  expect(pdf.getPage(0).getHeight() / MM).toBeCloseTo(297, 0);
});

test("a count per page spills onto a second sheet", async ({ page }) => {
  await addPictures(page, ["card.jpg", "single-card.png", "astronaut.png"]);
  await page.getByText("Several on one page").click();
  await page.getByLabel("Scans per page").selectOption("2");
  await expect(page.getByRole("status").filter({ hasText: "2 sheets" })).toBeVisible();
  expect((await pdfFrom(page)).getPageCount()).toBe(2);
});

test("landscape paper turns the sheet on its side", async ({ page }) => {
  await addPictures(page, ["card.jpg"]);
  await page.getByLabel("Orientation").selectOption("landscape");
  const pdf = await pdfFrom(page);
  expect(pdf.getPage(0).getWidth() / MM).toBeCloseTo(297, 0);
  expect(pdf.getPage(0).getHeight() / MM).toBeCloseTo(210, 0);
});

test("the grid is reported, and follows the paper", async ({ page }) => {
  await addPictures(page, ["card.jpg", "single-card.png"]);
  await page.getByText("Several on one page").click();
  await page.getByLabel("Scans per page").selectOption("4");
  // Which grid is chosen depends on the scans' shape; layout.test.ts covers that choice.
  const grid = page.getByRole("status").filter({ hasText: /\d+ × \d+ on A4 portrait/ });
  await expect(grid).toBeVisible();

  await page.getByLabel("Paper").selectOption("a5");
  await expect(page.getByRole("status").filter({ hasText: /on A5 portrait/ })).toBeVisible();
  await page.getByLabel("Orientation").selectOption("landscape");
  await expect(page.getByRole("status").filter({ hasText: /on A5 landscape/ })).toBeVisible();
});

test("scans can be cleared", async ({ page }) => {
  await addPictures(page, ["card.jpg"]);
  await page.getByRole("button", { name: "Clear all" }).click();
  await expect(page.getByText(/Scan from the scanner, or drop pictures here/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Download PDF" })).toBeDisabled();
});

const startsWith = (bytes: Uint8Array, ...signature: number[]) => signature.every((value, index) => bytes[index] === value);

test.describe("scanning a card, front then back", () => {
  test("front and back land on separate pages, and download as a two-page PDF", async ({ page }) => {
    await stubScanAgent(page);
    await page.getByRole("button", { name: "Scan from device" }).click();
    await expect(page.getByRole("status").filter({ hasText: "1 scan · 1 sheet" })).toBeVisible();
    await page.getByRole("button", { name: "Scan from device" }).click();
    await expect(page.getByRole("status").filter({ hasText: "2 scans · 2 sheets" })).toBeVisible();
    expect((await pdfFrom(page)).getPageCount()).toBe(2);
  });

  test("Individual download lists each scan, and Download asks for the format", async ({ page }) => {
    await addPictures(page, ["card.jpg", "single-card.png"]);
    await page.getByRole("button", { name: "Individual download" }).click();
    const dialog = page.getByRole("dialog", { name: "Individual download" });
    await expect(dialog.getByRole("list", { name: "Scanned images" }).getByRole("listitem")).toHaveCount(2);
    await expect(dialog.getByText("Scan 1", { exact: true })).toBeVisible();
    await expect(dialog.getByText("Scan 2", { exact: true })).toBeVisible();

    await dialog.getByRole("button", { name: "Download scan 1" }).click();
    const formats = dialog.getByRole("group", { name: "Format for scan 1" });
    await expect(formats.getByRole("button")).toHaveText(["PDF", "JPG", "PNG", "WebP", "Cancel"]);
    await formats.getByRole("button", { name: "Cancel" }).click();
    await expect(formats).toBeHidden();
    await expect(dialog.getByRole("button", { name: "Download scan 1" })).toBeVisible();
  });

  test("each scan downloads on its own, in the format picked for it", async ({ page }) => {
    await addPictures(page, ["card.jpg", "single-card.png"]);
    await page.getByRole("button", { name: "Individual download" }).click();
    const dialog = page.getByRole("dialog", { name: "Individual download" });

    const pdfPromise = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Download scan 1" }).click();
    await dialog.getByRole("group", { name: "Format for scan 1" }).getByRole("button", { name: "PDF" }).click();
    const pdf = await pdfPromise;
    expect(pdf.suggestedFilename()).toBe("scan-1.pdf");
    expect((await PDFDocument.load(new Uint8Array(await readFile(await pdf.path())))).getPageCount()).toBe(1);

    for (const [index, format, name, signature] of [
      [2, "PNG", "scan-2.png", [0x89, 0x50, 0x4e, 0x47]],
      [1, "JPG", "scan-1.jpg", [0xff, 0xd8]],
      [2, "WebP", "scan-2.webp", [0x52, 0x49, 0x46, 0x46]],
    ] as const) {
      const promise = page.waitForEvent("download");
      await dialog.getByRole("button", { name: `Download scan ${index}` }).click();
      await dialog.getByRole("group", { name: `Format for scan ${index}` }).getByRole("button", { name: format }).click();
      const download = await promise;
      expect(download.suggestedFilename()).toBe(name);
      expect(startsWith(new Uint8Array(await readFile(await download.path())), ...signature)).toBe(true);
    }
  });

  test("Individual download sits beside the arrangement options and waits for a scan", async ({ page }) => {
    const button = page.getByRole("button", { name: "Individual download" });
    await expect(button).toBeDisabled();
    await addPictures(page, ["card.jpg"]);
    await expect(button).toBeEnabled();
    // Beside the two arrangement choices, not buried in the list.
    const choice = (await page.getByText("One page each").boundingBox())!;
    const beside = (await button.boundingBox())!;
    expect(Math.abs(beside.y - choice.y)).toBeLessThan(60);
  });

  test("the whole list still downloads as one PDF", async ({ page }) => {
    await addPictures(page, ["card.jpg", "single-card.png"]);
    expect((await pdfFrom(page)).getPageCount()).toBe(2);
  });
});

test.describe("several documents on the glass at once", () => {
  async function scanThreeItems(page: Page) {
    await stubScanAgent(page, { scan: { bytes: threeItemScan(), type: "image/png" } });
    await page.getByRole("button", { name: "Scan from device" }).click();
    await expect(page.getByText("3 items found, each on its own page.")).toBeVisible();
  }

  test("one scan of a card, a card and a photo becomes three separate pages, in order", async ({ page }) => {
    await scanThreeItems(page);
    await expect(page.getByRole("status").filter({ hasText: "3 scans · 3 sheets" })).toBeVisible();
    const pages = page.getByRole("list", { name: "Pages in order" }).getByRole("listitem");
    await expect(pages.filter({ hasText: "Page 1" })).toContainText("item 1 of 3");
    await expect(pages.filter({ hasText: "Page 3" })).toContainText("item 3 of 3");
    expect((await pdfFrom(page)).getPageCount()).toBe(3);
  });

  test("each separated item is cut to its own border", async ({ page }) => {
    await scanThreeItems(page);
    await page.getByRole("button", { name: "Individual download" }).click();
    const dialog = page.getByRole("dialog", { name: "Individual download" });
    await dialog.getByRole("button", { name: "Download scan 3" }).click();
    const promise = page.waitForEvent("download");
    await dialog.getByRole("group", { name: "Format for scan 3" }).getByRole("button", { name: "PNG" }).click();
    const png = new Uint8Array(await readFile(await (await promise).path()));
    // A PNG stores its size in bytes 16 to 23. The photo was 140 by 180 pixels.
    const view = new DataView(png.buffer, png.byteOffset);
    expect(Math.abs(view.getUint32(16) - 140)).toBeLessThanOrEqual(4);
    expect(Math.abs(view.getUint32(20) - 180)).toBeLessThanOrEqual(4);
  });

  test("Undo split brings the whole scan back", async ({ page }) => {
    await scanThreeItems(page);
    await expect(page.getByText("Scan 1 was split into 3 items")).toBeVisible();
    await page.getByRole("button", { name: "Undo split" }).click();
    await expect(page.getByRole("status").filter({ hasText: "1 scan · 1 sheet" })).toBeVisible();
    await expect(page.getByText("Scan 1 was split into 3 items")).toBeHidden();
  });

  test("with Auto-split off the scan stays as one page", async ({ page }) => {
    await page.getByLabel("Auto-split documents").uncheck();
    await stubScanAgent(page, { scan: { bytes: threeItemScan(), type: "image/png" } });
    await page.getByRole("button", { name: "Scan from device" }).click();
    await expect(page.getByText("1 page scanned.")).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "1 scan · 1 sheet" })).toBeVisible();
  });

  test("several on one page puts the items together at their real size", async ({ page }) => {
    await scanThreeItems(page);
    await page.getByText("Several on one page").click();
    await expect(page.getByRole("status").filter({ hasText: "At real size on A4 portrait, 1 sheet." })).toBeVisible();
    await expect(page.getByLabel("Scans per page")).toHaveCount(0);
    expect((await pdfFrom(page)).getPageCount()).toBe(1);
  });

  test("a scan that is one item stays one page", async ({ page }) => {
    await stubScanAgent(page);
    await page.getByRole("button", { name: "Scan from device" }).click();
    await expect(page.getByText("1 page scanned.")).toBeVisible();
  });
});

test.describe("individual download at a chosen file size", () => {
  async function openDialogWithPicture(page: Page) {
    await page.getByLabel("Choose pictures").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: grainyPicture() });
    await expect(page.getByRole("status").filter({ hasText: /1 scan/ })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Individual download" }).click();
    return page.getByRole("dialog", { name: "Individual download" });
  }

  async function save(page: Page, format: string) {
    const dialog = page.getByRole("dialog", { name: "Individual download" });
    await dialog.getByRole("button", { name: "Download scan 1" }).click();
    const promise = page.waitForEvent("download", { timeout: 60_000 });
    await dialog.getByRole("group", { name: "Format for scan 1" }).getByRole("button", { name: format, exact: true }).click();
    const download = await promise;
    return { name: download.suggestedFilename(), bytes: new Uint8Array(await readFile(await download.path())) };
  }

  const KB = 1024;

  test("offers the original size first, and says what each choice does", async ({ page }) => {
    const dialog = await openDialogWithPicture(page);
    const choice = dialog.getByLabel("Largest file");
    await expect(choice).toHaveValue("original");
    await expect(choice.locator("option")).toHaveText(["Original size", "50 KB", "100 KB", "200 KB", "300 KB", "500 KB", "1 MB", "2 MB", "Custom…"]);
    await expect(dialog.getByText("Each file is saved as it is, at full quality.")).toBeVisible();
    await choice.selectOption("200");
    await expect(dialog.getByText(/no bigger than 200 KB/)).toBeVisible();
    await expect(dialog.getByText(/PNG can't be compressed/)).toBeVisible();
  });

  test("a JPG, a WebP and a PDF each come out under the size chosen, and are real files", async ({ page }) => {
    const dialog = await openDialogWithPicture(page);
    await dialog.getByLabel("Largest file").selectOption("300");

    const jpg = await save(page, "JPG");
    expect(jpg.name).toBe("scan-1.jpg");
    expect(startsWith(jpg.bytes, 0xff, 0xd8)).toBe(true);
    expect(jpg.bytes.length).toBeLessThanOrEqual(300 * KB);
    // It doesn't throw away room it was given: the file is not far below the limit.
    expect(jpg.bytes.length).toBeGreaterThan(150 * KB);

    const webp = await save(page, "WebP");
    expect(webp.name).toBe("scan-1.webp");
    expect(startsWith(webp.bytes, 0x52, 0x49, 0x46, 0x46)).toBe(true);
    expect(webp.bytes.length).toBeLessThanOrEqual(300 * KB);

    const pdf = await save(page, "PDF");
    expect(pdf.name).toBe("scan-1.pdf");
    expect(pdf.bytes.length).toBeLessThanOrEqual(300 * KB);
    const document = await PDFDocument.load(pdf.bytes);
    expect(document.getPageCount()).toBe(1);
    // Making the picture smaller doesn't change the page it sits on: still A4.
    expect(document.getPage(0).getWidth()).toBeCloseTo(595.28, 0);
  });

  test("a PNG is made smaller by lowering its resolution, and still comes out under the size chosen", async ({ page }) => {
    const dialog = await openDialogWithPicture(page);
    const original = await save(page, "PNG");
    expect(original.bytes.length).toBeGreaterThan(1024 * KB);

    await dialog.getByLabel("Largest file").selectOption("1024");
    const limited = await save(page, "PNG");
    expect(startsWith(limited.bytes, 0x89, 0x50, 0x4e, 0x47)).toBe(true);
    expect(limited.bytes.length).toBeLessThanOrEqual(1024 * KB);
    // Its width is in bytes 16 to 19 of a PNG: lower than the 1400 it started at.
    const width = new DataView(limited.bytes.buffer, limited.bytes.byteOffset).getUint32(16);
    expect(width).toBeLessThan(1400);
    expect(width).toBeGreaterThanOrEqual(600);
  });

  test("the original size is larger than a limited one, and a limit it already meets leaves the picture alone", async ({ page }) => {
    const dialog = await openDialogWithPicture(page);
    const full = await save(page, "JPG");
    await dialog.getByLabel("Largest file").selectOption("100");
    const small = await save(page, "JPG");
    expect(full.bytes.length).toBeGreaterThan(small.bytes.length);
    expect(small.bytes.length).toBeLessThanOrEqual(100 * KB);

    // A limit bigger than the file is no reason to change it: same bytes as the unlimited download.
    await dialog.getByLabel("Largest file").selectOption("2048");
    const roomy = await save(page, "JPG");
    expect(roomy.bytes.length).toBeLessThanOrEqual(2048 * KB);
    expect(Math.abs(roomy.bytes.length - full.bytes.length)).toBeLessThan(full.bytes.length * 0.15);
  });

  test("a typed size works in KB and in MB", async ({ page }) => {
    const dialog = await openDialogWithPicture(page);
    await dialog.getByLabel("Largest file").selectOption("custom");
    await dialog.getByLabel("Size", { exact: true }).fill("120");
    const kb = await save(page, "JPG");
    expect(kb.bytes.length).toBeLessThanOrEqual(120 * KB);

    await dialog.getByLabel("Size unit").selectOption("MB");
    await dialog.getByLabel("Size", { exact: true }).fill("0.25");
    const mb = await save(page, "JPG");
    expect(mb.bytes.length).toBeLessThanOrEqual(0.25 * 1024 * KB);
    expect(mb.bytes.length).toBeGreaterThan(kb.bytes.length);
  });

  test("a size that can't be met is refused with the reason, and nothing is saved", async ({ page }) => {
    const dialog = await openDialogWithPicture(page);
    await dialog.getByLabel("Largest file").selectOption("50");
    await dialog.getByRole("button", { name: "Download scan 1" }).click();
    let downloaded = false;
    page.once("download", () => (downloaded = true));
    await dialog.getByRole("group", { name: "Format for scan 1" }).getByRole("button", { name: "PNG", exact: true }).click();
    await expect(page.getByText(/Couldn't get scan 1 under 50 KB as PNG: the smallest it can be is about/)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(/or another format/)).toBeVisible();
    expect(downloaded).toBe(false);
  });

  test("a typed size that isn't usable says so, and the formats can't be chosen until it is fixed", async ({ page }) => {
    const dialog = await openDialogWithPicture(page);
    await dialog.getByLabel("Largest file").selectOption("custom");
    const amount = dialog.getByLabel("Size", { exact: true });
    await amount.fill("");
    await expect(dialog.getByRole("alert")).toHaveText("Type the size you want.");
    await amount.fill("5");
    await expect(dialog.getByRole("alert")).toContainText("readable");
    await amount.fill("99");
    await dialog.getByLabel("Size unit").selectOption("MB");
    await expect(dialog.getByRole("alert")).toContainText("most you can ask for is 50 MB");

    await dialog.getByRole("button", { name: "Download scan 1" }).click();
    await expect(dialog.getByRole("group", { name: "Format for scan 1" }).getByRole("button", { name: "PDF", exact: true })).toBeDisabled();
    await amount.fill("2");
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    await expect(dialog.getByRole("group", { name: "Format for scan 1" }).getByRole("button", { name: "PDF", exact: true })).toBeEnabled();
  });

  test("asking for a format shows the limit it will keep to", async ({ page }) => {
    const dialog = await openDialogWithPicture(page);
    await dialog.getByLabel("Largest file").selectOption("200");
    await dialog.getByRole("button", { name: "Download scan 1" }).click();
    await expect(dialog.getByRole("group", { name: "Format for scan 1" })).toContainText("Download as (up to 200 KB)");
  });

  test("the size chosen is remembered the next time", async ({ page }) => {
    let dialog = await openDialogWithPicture(page);
    await dialog.getByLabel("Largest file").selectOption("custom");
    await dialog.getByLabel("Size", { exact: true }).fill("75");
    await page.reload();
    dialog = await openDialogWithPicture(page);
    await expect(dialog.getByLabel("Largest file")).toHaveValue("custom");
    await expect(dialog.getByLabel("Size", { exact: true })).toHaveValue("75");
  });
});
