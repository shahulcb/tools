import { expect, test } from "@playwright/test";

test("dashboard lists every tool", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Tools", level: 1 })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link")).toHaveCount(10);
  await expect(page.getByRole("main").getByRole("link", { name: /Scanning Tool/ })).toBeVisible();
});

test("command palette finds a tool by keyword and opens it", async ({ page }) => {
  await page.goto("/");
  const search = page.getByPlaceholder(/Search tools/);
  // The shortcut only works after hydration, so retry until the page is interactive.
  await expect(async () => {
    await page.keyboard.press("ControlOrMeta+k");
    await expect(search).toBeFocused({ timeout: 500 });
  }).toPass();
  await search.fill("aadhaar");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/id-(lamination|pvc)$/);
  await expect(search).toBeHidden();
});

test("theme toggle switches and persists across a reload", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: /light and dark theme/ }).click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "dark");
});

test("a renamed file is rejected, because the bytes are read not the name", async ({ page }) => {
  await page.goto("/pdf-signer");
  await page
    .getByLabel("Choose PDF or images")
    .setInputFiles({ name: "fake.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf") });
  await expect(page.getByText(/fake\.pdf isn't a valid file for this tool/)).toBeVisible();
});

test("unknown tool shows the not-found page", async ({ page }) => {
  await page.goto("/not-a-tool");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});
