import { expect, test, type Page } from "@playwright/test";
import { BASE_URL, launchToken, RETURN_URL } from "./access";

// These tests start signed out.
test.use({ storageState: { cookies: [], origins: [] } });

/** What the main website does: a form that posts the token to /launch. */
async function arriveFromMainSite(page: Page, token: string, to?: string) {
  await page.setContent(`
    <form method="post" action="${BASE_URL}/launch">
      <input type="hidden" name="token" value="${token}">
      ${to ? `<input type="hidden" name="to" value="${to}">` : ""}
      <button>Open Tools</button>
    </form>`);
  await page.getByRole("button", { name: "Open Tools" }).click();
}

test("opening the tools directly is blocked", async ({ page }) => {
  for (const path of ["/", "/pdf-manager/merge", "/not-a-tool"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/access$/);
    await expect(page.getByRole("heading", { name: "Open Tools from your main website" })).toBeVisible();
    await expect(page.getByText("these tools only open from your main website")).toBeVisible();
  }
});

test("arriving from the main website opens the tools with its branding", async ({ page }) => {
  await arriveFromMainSite(page, await launchToken());
  await expect(page).toHaveURL(`${BASE_URL}/`);
  await expect(page.getByRole("heading", { name: "Tools", level: 1 })).toBeVisible();

  const home = page.getByRole("link", { name: "Test Centre tools home" });
  await expect(home).toContainText("Test Centre");
  const logo = home.locator("img");
  await expect(logo).toHaveAttribute("src", /^\/brand\/logo\?v=\d+$/);
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  await expect(page.getByText("Counter One")).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to Test Centre" })).toBeVisible();

  // The session carries over to other pages and reloads.
  await page.goto("/pdf-manager/merge");
  await expect(page.getByRole("heading", { name: "PDF Manager" })).toBeVisible();
});

test("the main website can open a specific tool, but not another site", async ({ page }) => {
  await arriveFromMainSite(page, await launchToken(), "/psc-photo");
  await expect(page).toHaveURL(`${BASE_URL}/psc-photo`);

  await page.goto(`/launch?token=${await launchToken()}&to=//evil.example`);
  await expect(page).toHaveURL(`${BASE_URL}/`);
});

test("an expired or forged link is refused with a clear message", async ({ page }) => {
  await arriveFromMainSite(page, await launchToken(undefined, { age: 300, lifetime: 60 }));
  await expect(page).toHaveURL(/\/access\?reason=expired$/);
  await expect(page.getByText("That link expired before it opened.")).toBeVisible();

  await arriveFromMainSite(page, await launchToken(undefined, { secret: "not-the-main-sites-secret-0123456789abcd" }));
  await expect(page).toHaveURL(/\/access\?reason=invalid$/);
  await expect(page.getByText("We couldn't confirm the link came from your main website.")).toBeVisible();

  await page.goto("/");
  await expect(page).toHaveURL(/\/access$/);
});

test("a tampered session cookie ends the session", async ({ page, context }) => {
  await arriveFromMainSite(page, await launchToken());
  await expect(page).toHaveURL(`${BASE_URL}/`);
  const [session] = (await context.cookies()).filter((cookie) => cookie.name === "tools_session");
  expect(session.httpOnly).toBe(true);
  await context.addCookies([{ ...session, value: `${session.value.slice(0, -4)}AAAA` }]);

  await page.goto("/");
  await expect(page).toHaveURL(/\/access\?reason=ended$/);
  await expect(page.getByText("Your session has ended.")).toBeVisible();
});

test("back to the main website goes to its return address", async ({ page }) => {
  // Signed out: falls back to MAIN_SITE_URL.
  let response = await page.request.get("/leave", { maxRedirects: 0 });
  expect(response.headers().location).toBe("https://main-site.example/");

  await arriveFromMainSite(page, await launchToken());
  await expect(page).toHaveURL(`${BASE_URL}/`);
  response = await page.request.get("/leave", { maxRedirects: 0 });
  expect(response.headers().location).toBe(RETURN_URL);
});
