import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const fixture = (name: string) => join(__dirname, "fixtures", name);

async function loadCards(page: Page) {
  await page.getByLabel("Choose PDF", { exact: true }).setInputFiles(fixture("two-cards.pdf"));
  await expect(page.getByRole("img", { name: "Back of card" })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/id-pvc");
});

test("Print PVC waits for a card, and is the only export", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Print PVC" })).toBeDisabled();
  for (const gone of ["PDF", "PNG"]) {
    await expect(page.getByRole("button", { name: gone, exact: true })).toHaveCount(0);
  }
});

test("switching to a sheet printer enables alignment", async ({ page }) => {
  await loadCards(page);
  await expect(page.getByLabel("Alignment")).toBeDisabled();
  await page.getByLabel("Printer", { exact: true }).selectOption("canon");
  await expect(page.getByLabel("Alignment")).toBeEnabled();
});

test("a border shrinks the image inside the card", async ({ page }) => {
  await loadCards(page);
  const front = page.getByRole("img", { name: "Front of card" });
  const before = (await front.boundingBox())!;
  await page.getByLabel(/^Border/).fill("4");
  await expect.poll(async () => (await front.boundingBox())!.width).toBeLessThan(before.width);
});

test("cards preview with CR80 rounded corners", async ({ page }) => {
  await loadCards(page);
  const frame = page.getByRole("img", { name: "Front of card" }).locator("..");
  await expect(frame).toHaveCSS("border-top-left-radius", /%/);
});

/** The printed page size, as the browser was asked for it. */
async function printedPageRule(page: Page) {
  return page.locator("iframe").last().evaluate((node) => {
    const style = (node as HTMLIFrameElement).contentDocument?.querySelector("style");
    return /@page\{size:([^;}]+)/.exec(style?.textContent ?? "")?.[1] ?? "";
  });
}

test("a card printer prints on card-sized paper, not A4", async ({ page }) => {
  await loadCards(page);
  await page.getByRole("button", { name: "Print PVC" }).click();
  await expect.poll(() => printedPageRule(page)).toBe("85.6mm 54mm");
});

test("a sheet printer prints on the sheet's own paper", async ({ page }) => {
  await loadCards(page);
  await page.getByLabel("Printer", { exact: true }).selectOption("dragonL");
  await page.getByRole("button", { name: "Print PVC" }).click();
  await expect.poll(() => printedPageRule(page)).toBe("297mm 210mm");
});

/** How many pages were printed, and how many images sit on each. */
function printedPages(page: Page) {
  return page.locator("iframe").last().evaluate((node) =>
    Array.from((node as HTMLIFrameElement).contentDocument?.querySelectorAll(".page") ?? []).map(
      (element) => element.querySelectorAll("img").length,
    ),
  );
}

test("a card printer prints one side per page", async ({ page }) => {
  await loadCards(page);
  await page.getByRole("button", { name: "Print PVC" }).click();
  await expect.poll(() => printedPages(page)).toEqual([1, 1]);
});

test("a sheet printer prints front and back side by side on one sheet", async ({ page }) => {
  await loadCards(page);
  await page.getByLabel("Printer", { exact: true }).selectOption("canon");
  await page.getByRole("button", { name: "Print PVC" }).click();
  await expect.poll(() => printedPages(page)).toEqual([2]);

  // Both cards sit on the same row, the back to the right of the front.
  const boxes = await page.locator("iframe").last().evaluate((node) =>
    Array.from((node as HTMLIFrameElement).contentDocument?.images ?? []).map((image) => ({
      left: image.style.left,
      top: image.style.top,
    })),
  );
  expect(boxes[0].top).toBe(boxes[1].top);
  expect(parseFloat(boxes[1].left)).toBeGreaterThan(parseFloat(boxes[0].left));
});

test("shares password handling and crop with the lamination tool", async ({ page }) => {
  await page.getByLabel("Choose PDF", { exact: true }).setInputFiles(fixture("two-cards-encrypted.pdf"));
  const dialog = page.getByRole("dialog", { name: "This PDF is password protected" });
  await dialog.getByLabel("Password").fill("ABCD1990");
  await dialog.getByRole("button", { name: "Open PDF" }).click();
  await expect(page.getByRole("img", { name: "Back of card" })).toBeVisible();
  await page.getByRole("button", { name: "Crop" }).first().click();
  await expect(page.getByRole("dialog", { name: "Crop front side" })).toBeVisible();
});

test("a card open here doesn't appear in the lamination tool", async ({ page }) => {
  await loadCards(page);
  await page.getByRole("link", { name: "ID Lamination" }).click();
  await expect(page).toHaveURL(/id-lamination/);
  await expect(page.getByText("Add front side")).toBeVisible();
});

test("the picker offers the PVC ID types, and brightness reads 100 at neutral", async ({ page }) => {
  const picker = page.getByLabel("Choose ID Type");
  await expect(picker).toHaveValue("abha");
  await expect(picker.locator("option")).toHaveCount(22);
  await expect(picker.locator("option").last()).toHaveText("Other (Auto detect)");
  // E Aadhaar and E Shram New belong to lamination only.
  await expect(picker.locator('option[value="aadhaar"]')).toHaveCount(0);
  await expect(picker.locator('option[value="eshram"]')).toHaveText("E Shram UAN");

  await expect(page.getByLabel("Brightness")).toHaveValue("100");
  await expect(page.getByLabel("Contrast")).toHaveValue("100");
});

test("refuses an image, as only PDFs can be printed here", async ({ page }) => {
  await page.getByLabel("Choose PDF", { exact: true }).setInputFiles(fixture("single-card.png"));
  await expect(page.getByText("single-card.png isn't a valid file for this tool. Use PDF.")).toBeVisible();
});

test("Other (Auto detect) never offers to remember a crop", async ({ page }) => {
  await loadCards(page);
  await page.getByLabel("Choose ID Type").selectOption("auto");
  await page.getByRole("button", { name: "File Crop" }).click();
  const dialog = page.getByRole("dialog", { name: "Crop front side" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/^Remember this position/)).toHaveCount(0);
});

test("the settings dialog holds only the printer, the alignment and Save preference", async ({ page }) => {
  await page.getByRole("button", { name: "Printer settings" }).click();
  const dialog = page.getByRole("dialog", { name: "Printer settings" });
  await expect(dialog.getByRole("combobox")).toHaveCount(2);
  for (const gone of ["X offset (mm)", "Y offset (mm)", "Printer name"]) {
    await expect(dialog.getByLabel(gone)).toHaveCount(0);
  }
  await expect(dialog.getByRole("button", { name: "Print test card" })).toHaveCount(0);
  await expect(dialog.getByText("Saved printers")).toHaveCount(0);

  await expect(dialog.getByLabel("Choose Printer").locator("option")).toHaveText([
    "Card Printer",
    "Canon G6000 Series",
    "Epson Tray",
    "Dragon Sheet (Portrait)",
    "Dragon Sheet (Landscape)",
  ]);
  await expect(dialog.getByLabel("Choose Alignment").locator("option")).toHaveText(["Center", "Left", "Right"]);

  await dialog.getByLabel("Choose Printer").selectOption("dragonL");
  await dialog.getByLabel("Choose Alignment").selectOption("right");
  // The dialog and the print bar are the same choice.
  await expect(page.getByLabel("Printer", { exact: true })).toHaveValue("dragonL");
  await dialog.getByRole("button", { name: "Save preference" }).click();
  await expect(page.getByText("Saved as this counter's default printer.")).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Printer", { exact: true })).toHaveValue("dragonL");
  await expect(page.getByLabel("Alignment")).toHaveValue("right");
});

