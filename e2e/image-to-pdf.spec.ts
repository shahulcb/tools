import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { downloaded } from "./pdf-helpers";
import { stubScanAgent } from "./scan-agent";

const fixture = (name: string) => join(__dirname, "fixtures", name);
const fileInput = (page: Page) => page.locator('input[type="file"]').first();

test.use({
  permissions: ["camera"],
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});

test.describe("image to PDF", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/pdf-manager/image-to-pdf");
  });

  async function addImages(page: Page, names: string[]) {
    await fileInput(page).setInputFiles(names.map(fixture));
    await expect(page.getByText(`${names.length} ${names.length === 1 ? "image" : "images"}`)).toBeVisible();
  }

  async function convert(page: Page) {
    await page.getByRole("button", { name: "Convert to PDF" }).click();
    const promise = page.waitForEvent("download");
    await page.getByRole("region", { name: "Result" }).getByRole("button", { name: /^Download/ }).first().click();
    const download = await promise;
    return { name: download.suggestedFilename(), bytes: await downloaded(download) };
  }

  const pageLabels = (page: Page) => page.getByRole("list", { name: "Pages in order" }).getByRole("button", { name: /^Page \d+,/ });

  test("makes one PDF from several images, with the chosen paper", async ({ page }) => {
    await addImages(page, ["single-card.png", "card.jpg"]);
    await page.getByLabel("PDF page size").selectOption("letter");
    const { name, bytes } = await convert(page);
    expect(name).toBe("images-to-pdf.pdf");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(2);
    // Both images are wider than tall, so the pages turn to landscape.
    expect(pdf.getPage(1).getWidth()).toBe(792);
  });

  test("keeps under the size limit and uses the chosen file name", async ({ page }) => {
    await addImages(page, ["astronaut.png", "card.jpg"]);
    await page.getByLabel("Max size per page").selectOption("50");
    await expect(page.getByTestId("target-size")).toContainText("50 KB × 2 pages = ~100 KB");
    await page.getByLabel("Output file name").fill("my scan");
    const { name, bytes } = await convert(page);
    expect(name).toBe("my scan.pdf");
    expect(bytes.length).toBeLessThanOrEqual(100 * 1024);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2);
    await expect(page.getByText("Within the 100 KB target.")).toBeVisible();
  });

  test("reorders, removes and clears pages", async ({ page }) => {
    await addImages(page, ["single-card.png", "card.jpg", "astronaut.png"]);
    await expect(pageLabels(page).first()).toHaveAccessibleName(/single-card\.png/);
    await page.getByRole("button", { name: "Move page 1 later" }).click();
    await expect(pageLabels(page).first()).toHaveAccessibleName(/card\.jpg/);

    // Dragging a thumbnail onto another moves it there.
    const tiles = page.getByRole("list", { name: "Pages in order" }).getByRole("listitem");
    await tiles.filter({ has: page.getByRole("button", { name: /astronaut/ }) }).dragTo(tiles.first());
    await expect(pageLabels(page).first()).toHaveAccessibleName(/astronaut\.png/);

    await page.getByRole("button", { name: "Remove page 1" }).click();
    await expect(page.getByText("2 images")).toBeVisible();
    await page.getByRole("button", { name: "Clear all" }).click();
    await expect(page.getByText("Drop files here, or click to browse")).toBeVisible();
    await expect(page.getByRole("button", { name: "Convert to PDF" })).toBeDisabled();
  });

  test("rotates and crops a page", async ({ page }) => {
    await addImages(page, ["card.jpg"]);
    await page.getByLabel("PDF page size").selectOption("image");
    await page.getByLabel("Max size per page").selectOption("0");
    const plain = (await PDFDocument.load((await convert(page)).bytes)).getPage(0);
    const [width, height] = [plain.getWidth(), plain.getHeight()];
    expect(width).toBeGreaterThan(height);
    await page.getByRole("button", { name: "Start again" }).click();

    await addImages(page, ["card.jpg"]);
    await page.getByRole("button", { name: /^Page 1,/ }).click();
    await page.getByRole("button", { name: "Rotate right" }).click();
    // Each Shift+arrow press moves the corner 5% of the width, so this trims 20% from the left.
    await page.getByRole("button", { name: /^Top-left corner/ }).focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+ArrowRight");
    await page.getByRole("button", { name: "Apply" }).click();
    const edited = (await PDFDocument.load((await convert(page)).bytes)).getPage(0);
    // Turned on its side, then 20% trimmed from the new width.
    expect(edited.getHeight()).toBeCloseTo(width, -1);
    expect(edited.getWidth()).toBeCloseTo(height * 0.8, -1);
  });

  test("scans a page with the camera", async ({ page }) => {
    await page.getByRole("button", { name: "Scan from camera" }).click();
    const capture = page.getByRole("button", { name: "Capture" });
    await expect(capture).toBeEnabled({ timeout: 15_000 });
    await capture.click();
    await expect(page.getByText("1 image")).toBeVisible();
    await expect(page.locator("video")).toHaveCount(0);
    expect((await PDFDocument.load((await convert(page)).bytes)).getPageCount()).toBe(1);
  });
});

test.describe("standalone page", () => {
  async function add(page: Page, names: string[]) {
    await fileInput(page).setInputFiles(names.map(fixture));
    await expect(page.getByText(`${names.length} ${names.length === 1 ? "image" : "images"}`)).toBeVisible();
  }

  test("is its own tool, not a PDF Manager page", async ({ page }) => {
    await page.goto("/image-to-pdf");
    await expect(page.getByRole("heading", { name: "Image to PDF", level: 1 })).toBeVisible();
    // The PDF Manager operation rail belongs to PDF Manager, not here.
    await expect(page.getByRole("link", { name: "Merge PDFs & images" })).toHaveCount(0);
    await expect(page.getByText(/never uploaded to a server/)).toBeVisible();
  });

  test("makes a PDF from the standalone page", async ({ page }) => {
    await page.goto("/image-to-pdf");
    await add(page, ["single-card.png", "card.jpg"]);
    await page.getByRole("button", { name: "Convert to PDF" }).click();
    const promise = page.waitForEvent("download");
    await page.getByRole("region", { name: "Result" }).getByRole("button", { name: /^Download/ }).first().click();
    const pdf = await PDFDocument.load(await downloaded(await promise));
    expect(pdf.getPageCount()).toBe(2);
  });

  test("the PDF Manager operation is still there and unchanged", async ({ page }) => {
    await page.goto("/pdf-manager/image-to-pdf");
    await expect(page.getByRole("heading", { name: "Image to PDF" })).toBeVisible();
    await add(page, ["card.jpg"]);
    await expect(page.getByRole("button", { name: "Convert to PDF" })).toBeEnabled();
  });
});

test.describe("scan from device", () => {
  test("offers Scan from device, and no camera", async ({ page }) => {
    await page.goto("/image-to-pdf");
    await expect(page.getByRole("button", { name: "Scan from device" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Scan from camera" })).toHaveCount(0);
    await expect(page.getByText(/Needs a scan agent installed once/)).toBeVisible();
  });

  test("each scan from the agent is added to the list as its own page", async ({ page }) => {
    await stubScanAgent(page);
    await page.goto("/image-to-pdf");
    await page.getByRole("button", { name: "Scan from device" }).click();
    await expect(page.getByText("1 image", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Scan from device" }).click();
    await expect(page.getByText("2 images")).toBeVisible();

    await page.getByRole("button", { name: "Convert to PDF" }).click();
    const promise = page.waitForEvent("download");
    await page.getByRole("region", { name: "Result" }).getByRole("button", { name: /^Download/ }).first().click();
    const pdf = await PDFDocument.load(await downloaded(await promise));
    expect(pdf.getPageCount()).toBe(2);
  });

  test("scans with no settings at all, by finding the agent itself", async ({ page }) => {
    // Nothing is saved and nothing is typed: the agent is found on one of the usual ports.
    await stubScanAgent(page);
    await page.goto("/image-to-pdf");
    await page.getByRole("button", { name: "Scan from device" }).click();
    await expect(page.getByText("1 page scanned.")).toBeVisible();
  });

  test("says so when no agent is installed, and opens the settings", async ({ page }) => {
    await stubScanAgent(page, { fail: true });
    await page.goto("/image-to-pdf");
    await page.getByRole("button", { name: "Scan from device" }).click();
    await expect(page.getByText(/No scanner agent is running/)).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Scanner settings" })).toBeVisible();
  });

  test("settings test the connection, list scanners and are remembered", async ({ page }) => {
    await stubScanAgent(page);
    await page.goto("/image-to-pdf");
    await page.getByText("What's this?").click();
    const dialog = page.getByRole("dialog", { name: "Scanner settings" });
    await expect(dialog).toBeVisible();

    await dialog.getByLabel("Agent address").fill("http://127.0.0.1:9999");
    await dialog.getByRole("button", { name: "Test connection" }).click();
    await expect(dialog.getByText("Connected. 1 scanner found.")).toBeVisible();
    await expect(dialog.getByLabel("Scanner")).toHaveValue("0");

    await dialog.getByLabel("Resolution").selectOption("600");
    await dialog.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Scanner settings saved.")).toBeVisible();

    await page.reload();
    await page.getByText("What's this?").click();
    await expect(page.getByRole("dialog", { name: "Scanner settings" }).getByLabel("Agent address")).toHaveValue("http://127.0.0.1:9999");
    await expect(page.getByRole("dialog", { name: "Scanner settings" }).getByLabel("Resolution")).toHaveValue("600");
  });

  test("PDF Manager still scans from the camera, not a device", async ({ page }) => {
    await page.goto("/pdf-manager/image-to-pdf");
    await expect(page.getByRole("button", { name: "Scan from camera" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Scan from device" })).toHaveCount(0);
  });
});
