import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => page.goto("/application-forms"));

test("lists every form from the Akshaya web forms set", async ({ page }) => {
  await expect(page.getByRole("status")).toContainText("75 of 75 forms");
  await expect(page.getByRole("list", { name: "Application forms" }).getByRole("listitem")).toHaveCount(75);
  await expect(page.getByRole("heading", { name: "INCOME AFFIDAVIT" })).toBeVisible();
});

test("searches by English name", async ({ page }) => {
  await page.getByLabel("Search forms").fill("scholarship");
  const items = page.getByRole("list", { name: "Application forms" }).getByRole("listitem");
  await expect(items).toHaveCount(5);
  await expect(page.getByRole("heading", { name: "AYYANKALI SCHOLARSHIP" })).toBeVisible();
});

test("searches the Malayalam description", async ({ page }) => {
  await page.getByLabel("Search forms").fill("സത്യവാങ്മൂലം");
  const items = page.getByRole("list", { name: "Application forms" }).getByRole("listitem");
  await expect(items.first()).toBeVisible();
  const count = await items.count();
  expect(count).toBeGreaterThan(3);
  expect(count).toBeLessThan(75);
});

test("says so when nothing matches", async ({ page }) => {
  await page.getByLabel("Search forms").fill("zzzznothing");
  await expect(page.getByText(/No form matches .zzzznothing.\./)).toBeVisible();
});

test("marks the one DOCX form apart from the PDFs", async ({ page }) => {
  await page.getByLabel("Search forms").fill("One and the Same");
  const items = page.getByRole("list", { name: "Application forms" }).getByRole("listitem");
  await expect(items).toHaveCount(2);
  await expect(items.filter({ hasText: "docx" })).toHaveCount(1);
});

test("shows which forms still have no file attached", async ({ page }) => {
  await expect(page.getByRole("status")).toContainText("no files added yet");
  await expect(page.getByText("File not added yet").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Download" })).toHaveCount(0);
});
