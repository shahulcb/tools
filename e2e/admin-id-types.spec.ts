import { join } from "node:path";
import { expect, test, type Browser, type Page, type Request } from "@playwright/test";
import { ADMIN_PASSWORD, ADMIN_USER, E2E_MONGODB_URI } from "./access";

// Needs a real MongoDB, like the rest of the admin tests (see e2e/access.ts).
test.skip(!E2E_MONGODB_URI, "Set E2E_MONGODB_URI to run the admin tests.");
// Every step is a round trip to a cloud database, and a PDF has to be rendered, so give each test room.
test.describe.configure({ mode: "serial", timeout: 180_000 });

const SAMPLE = join(__dirname, "fixtures", "two-cards.pdf");
const NAVY = [20, 40, 120];
const MAROON = [130, 20, 40];
const NAME = "E2E Shop Card";
const RENAMED = "E2E Shop Card Two";

const isNear = (actual: number[], expected: number[]) => actual.every((value, index) => Math.abs(value - expected[index]) <= 4);

/** The colour at the centre of a picture, which shows the right card was cut. */
const centre = (page: Page, name: string) =>
  page.getByRole("img", { name }).evaluate((node) => {
    const canvas = node as HTMLCanvasElement;
    return Array.from(canvas.getContext("2d")!.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data.slice(0, 3));
  });

async function adminPage(browser: Browser) {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await page.goto("/admin/login");
  await page.getByLabel("Username", { exact: true }).fill(ADMIN_USER);
  await page.getByLabel("Password", { exact: true }).fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Admin panel" })).toBeVisible({ timeout: 20_000 });
  return { page, context };
}

/** The card for one added ID type on the Panel page. */
const card = (page: Page, name: string) => page.getByRole("list", { name: "Added ID types" }).getByRole("listitem").filter({ hasText: name });

/** The names in a tool's ID type picker, in order. */
async function pickerNames(page: Page, tool: "id-lamination" | "id-pvc") {
  await page.goto(`/${tool}`);
  const picker = page.getByLabel("Choose ID Type");
  await expect(picker).toBeVisible();
  // The added types arrive a moment after the page, so wait for the list to settle.
  await page.waitForTimeout(1500);
  return picker.locator("option").allTextContents();
}

test.describe("admin ID types", () => {
  let admin: Page;
  let closeAdmin: () => Promise<void>;
  const sent: Request[] = [];

  test.beforeAll(async ({ browser }) => {
    const made = await adminPage(browser);
    admin = made.page;
    closeAdmin = () => made.context.close();
    admin.on("request", (request) => {
      if (request.method() === "POST") sent.push(request);
    });
  });
  test.afterAll(async () => closeAdmin());

  test("is closed to anyone not signed in", async ({ request }) => {
    for (const path of ["/admin/id-types", "/admin/id-types/new"]) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(307);
    }
  });

  test("the ID types are on the Panel page, not in the sidebar, and start empty with the fixed types explained", async () => {
    await admin.goto("/admin");
    await expect(admin.getByRole("heading", { name: "ID types", level: 2 })).toBeVisible();
    await expect(admin.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "ID types" })).toHaveCount(0);
    await expect(admin.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Panel" })).toHaveAttribute("aria-current", "page");
    await expect(admin.getByText("No ID types added yet.")).toBeVisible();
    await expect(admin.getByText(/fixed ID types that can't be changed here/)).toBeVisible();
    await expect(admin.getByRole("link", { name: "New ID type" })).toBeVisible();
  });

  test("the old ID types address leads to the Panel, and the editor belongs to it", async () => {
    await admin.goto("/admin/id-types");
    await expect(admin).toHaveURL(/\/admin$/);
    await admin.goto("/admin/id-types/new");
    await expect(admin.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Panel" })).toHaveAttribute("aria-current", "page");
  });

  test("the New ID type form starts empty every time, even after it was left half filled", async () => {
    await admin.goto("/admin");
    await admin.getByRole("link", { name: "New ID type" }).click();
    await admin.getByLabel("Name", { exact: true }).fill("left half filled");
    await admin.getByLabel("ID PVC Print").uncheck();
    await admin.getByRole("link", { name: "Cancel" }).click();
    await expect(admin).toHaveURL(/\/admin$/);
    await admin.getByRole("link", { name: "New ID type" }).click();
    await expect(admin.getByLabel("Name", { exact: true })).toHaveValue("");
    await expect(admin.getByLabel("ID PVC Print")).toBeChecked();
    await admin.getByRole("link", { name: "Cancel" }).click();
  });

  test("the fixed lists are what they were before, with nothing added", async ({ page }) => {
    const lamination = await pickerNames(page, "id-lamination");
    const pvc = await pickerNames(page, "id-pvc");
    expect(lamination).toHaveLength(22);
    expect(lamination[0]).toBe("NORKA CARE ID");
    expect(pvc).toHaveLength(22);
    expect(pvc.at(-1)).toBe("Other (Auto detect)");
  });

  test("refuses a type with no name, no tool or no front, and one that clashes with a fixed type", async () => {
    await admin.goto("/admin/id-types/new");
    await admin.getByRole("button", { name: "Add ID type" }).click();
    await expect(admin.getByRole("main").getByRole("alert")).toHaveText("Give the ID type a name.");

    await admin.getByLabel("Name", { exact: true }).fill(NAME);
    await admin.getByLabel("ID Lamination").uncheck();
    await admin.getByLabel("ID PVC Print").uncheck();
    await admin.getByRole("button", { name: "Add ID type" }).click();
    await expect(admin.getByRole("main").getByRole("alert")).toHaveText("Choose at least one tool to list it in.");

    await admin.getByLabel("ID Lamination").check();
    await admin.getByRole("button", { name: "Add ID type" }).click();
    await expect(admin.getByRole("main").getByRole("alert")).toHaveText("Mark where the front is.");

    // A name already used by a fixed type is refused by the server, not just by the page.
    await admin.getByLabel("Name", { exact: true }).fill("e aadhaar");
    await admin.getByLabel("Sample document file").setInputFiles(SAMPLE);
    await admin.getByRole("button", { name: "Find the cards for me" }).click();
    await admin.getByRole("button", { name: "Add ID type" }).click();
    await expect(admin.getByRole("main").getByRole("alert")).toContainText('There is already an ID type called "e aadhaar"');
  });

  test("adds a type from a sample: the cards are found, previewed as they will be cut, and saved without the sample", async () => {
    sent.length = 0;
    await admin.goto("/admin/id-types/new");
    await admin.getByLabel("Name", { exact: true }).fill(NAME);
    await admin.getByLabel("ID PVC Print").uncheck();
    await admin.getByLabel("Sample document file").setInputFiles(SAMPLE);
    await expect(admin.getByText(/two-cards\.pdf · 1 page/)).toBeVisible({ timeout: 30_000 });
    await admin.getByRole("button", { name: "Find the cards for me" }).click();

    // What staff will get: the navy front and the maroon back.
    await expect(admin.getByRole("img", { name: "Front as it will be cut" })).toBeVisible();
    await expect(admin.getByRole("img", { name: "Back as it will be cut" })).toBeVisible();
    expect(isNear(await centre(admin, "Front as it will be cut"), NAVY)).toBe(true);
    expect(isNear(await centre(admin, "Back as it will be cut"), MAROON)).toBe(true);

    await admin.getByRole("button", { name: "Add ID type" }).click();
    // Saving returns to the Panel, where the new type is a card.
    await expect(admin).toHaveURL(/\/admin$/);
    const added = card(admin, NAME);
    await expect(added).toHaveCount(1);
    await expect(added).toContainText("ID Lamination");
    await expect(added).not.toContainText("ID PVC Print");
    await expect(added).toContainText("Front and back");

    // The sample never left the browser: nothing sent was big enough to hold it, and none of it looks like a PDF.
    expect(sent.length).toBeGreaterThan(0);
    for (const request of sent) {
      const body = request.postData() ?? "";
      expect(body.length, request.url()).toBeLessThan(20_000);
      expect(body).not.toContain("%PDF");
    }
  });

  test("it is listed in ID Lamination after the fixed types, and not in ID PVC Print", async ({ page }) => {
    const lamination = await pickerNames(page, "id-lamination");
    expect(lamination).toHaveLength(23);
    expect(lamination.at(-1)).toBe(NAME);
    expect(lamination.slice(0, 22)).toHaveLength(22);
    expect(lamination[0]).toBe("NORKA CARE ID");

    const pvc = await pickerNames(page, "id-pvc");
    expect(pvc).toHaveLength(22);
    expect(pvc).not.toContain(NAME);
  });

  test("a file is cut by the rule the admin set", async ({ page }) => {
    await page.goto("/id-lamination");
    await page.waitForTimeout(1500);
    await page.getByLabel("Choose ID Type").selectOption({ label: NAME });
    await page.getByLabel("Choose PDF", { exact: true }).setInputFiles(SAMPLE);
    await expect(page.getByRole("img", { name: "Back of card" })).toBeVisible({ timeout: 30_000 });
    expect(isNear(await centre(page, "Front of card"), NAVY)).toBe(true);
    expect(isNear(await centre(page, "Back of card"), MAROON)).toBe(true);
    // It was chosen on purpose, so it stays chosen.
    await expect(page.getByLabel("Choose ID Type")).toHaveValue(/^custom-/);
  });

  test("the public list holds only names and where to cut", async ({ page }) => {
    const response = await page.request.get("/id-types");
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toContain("no-store");
    const body = await response.json();
    expect(body.types).toHaveLength(1);
    expect(Object.keys(body.types[0]).sort()).toEqual(["back", "front", "id", "name", "tools"]);
    expect(body.types[0].id).toMatch(/^custom-[0-9a-f]{12}$/);
  });

  test("editing renames it and lists it in the other tool too, putting it before 'Other (Auto detect)'", async () => {
    await admin.goto("/admin");
    await admin.getByRole("link", { name: `Edit ${NAME}` }).click();
    await expect(admin.getByLabel("Name", { exact: true })).toHaveValue(NAME);
    await expect(admin.getByLabel("ID Lamination")).toBeChecked();
    await expect(admin.getByLabel("ID PVC Print")).not.toBeChecked();
    // Marking needs a sample, so without one the buttons wait.
    await expect(admin.getByRole("button", { name: "Change the front" })).toBeDisabled();
    await admin.getByLabel("Name", { exact: true }).fill(RENAMED);
    await admin.getByLabel("ID PVC Print").check();
    await admin.getByRole("button", { name: "Save changes" }).click();
    await expect(admin).toHaveURL(/\/admin$/);
    await expect(card(admin, RENAMED)).toContainText("ID Lamination");
    await expect(card(admin, RENAMED)).toContainText("ID PVC Print");
  });

  test("after the edit it is in both tools, and 'Other (Auto detect)' is still last in PVC", async ({ page }) => {
    const pvc = await pickerNames(page, "id-pvc");
    expect(pvc).toHaveLength(23);
    expect(pvc.at(-1)).toBe("Other (Auto detect)");
    expect(pvc.at(-2)).toBe(RENAMED);
    const lamination = await pickerNames(page, "id-lamination");
    expect(lamination.at(-1)).toBe(RENAMED);
    expect(lamination).not.toContain(NAME);
  });

  test("a sample can be opened again to check or change the rule, using the same marking tool staff use", async () => {
    await admin.goto("/admin");
    await admin.getByRole("link", { name: `Edit ${RENAMED}` }).click();
    await admin.getByLabel("Sample document file").setInputFiles(SAMPLE);
    // The saved rule is shown on the new sample at once.
    await expect(admin.getByRole("img", { name: "Front as it will be cut" })).toBeVisible({ timeout: 30_000 });
    expect(isNear(await centre(admin, "Front as it will be cut"), NAVY)).toBe(true);
    await admin.getByRole("button", { name: "Change the front" }).click();
    const dialog = admin.getByRole("dialog", { name: "Crop front side" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/Remember this position/)).toHaveCount(0);
    await dialog.getByRole("button", { name: "Use whole page" }).click();
    await dialog.getByRole("button", { name: "Apply crop" }).click();
    await expect(dialog).toBeHidden();
    // The whole page is no longer just the navy card.
    expect(isNear(await centre(admin, "Front as it will be cut"), NAVY)).toBe(false);
    await admin.getByRole("link", { name: "Cancel" }).click();
    await expect(admin).toHaveURL(/\/admin$/);
    // Cancelling saved nothing: the rule is still the navy card.
    await admin.getByRole("link", { name: `Edit ${RENAMED}` }).click();
    await admin.getByLabel("Sample document file").setInputFiles(SAMPLE);
    await expect(admin.getByRole("img", { name: "Front as it will be cut" })).toBeVisible({ timeout: 30_000 });
    expect(isNear(await centre(admin, "Front as it will be cut"), NAVY)).toBe(true);
  });

  test("deleting removes it from the tools straight away, and leaves the fixed types alone", async ({ page }) => {
    await admin.goto("/admin");
    await admin.getByRole("button", { name: `Delete ${RENAMED}` }).click();
    const dialog = admin.getByRole("dialog");
    await expect(dialog).toContainText(`Delete “${RENAMED}”?`);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(card(admin, RENAMED)).toBeVisible();

    await admin.getByRole("button", { name: `Delete ${RENAMED}` }).click();
    await admin.getByRole("dialog").getByRole("button", { name: "Delete ID type" }).click();
    await expect(admin.getByText("No ID types added yet.")).toBeVisible({ timeout: 20_000 });

    const lamination = await pickerNames(page, "id-lamination");
    const pvc = await pickerNames(page, "id-pvc");
    expect(lamination).toHaveLength(22);
    expect(pvc).toHaveLength(22);
    expect(lamination).not.toContain(RENAMED);
    expect(pvc.at(-1)).toBe("Other (Auto detect)");
  });
});
