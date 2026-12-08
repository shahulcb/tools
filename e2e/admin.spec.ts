import { readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { ADMIN_PASSWORD, ADMIN_RECOVERY_FILE, ADMIN_USER, E2E_MONGODB_URI } from "./access";

// The admin area needs a real MongoDB, so these tests run only when E2E_MONGODB_URI points at one (see e2e/access.ts).
test.skip(!E2E_MONGODB_URI, "Set E2E_MONGODB_URI to run the admin tests.");
// The admin area has its own sign-in, so these tests don't use the tools session the rest of the suite arrives with.
test.use({ storageState: { cookies: [], origins: [] } });
// Every step is a round trip to a cloud database, so a test with several sign-ins needs more than the default 30 seconds.
test.describe.configure({ timeout: 120_000 });

/** The message under the form. Next.js has a hidden alert of its own for screen readers, so look only inside the form. */
const problem = (page: Page) => page.locator("form").getByRole("alert");

async function signIn(page: Page, username = ADMIN_USER, password = ADMIN_PASSWORD) {
  await page.goto("/admin/login");
  await page.getByLabel("Username", { exact: true }).fill(username);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Signs in and waits until the panel is showing, so a test can carry straight on to another page without cancelling it. */
async function signedIn(page: Page, username = ADMIN_USER, password = ADMIN_PASSWORD) {
  await signIn(page, username, password);
  await expect(page.getByRole("heading", { name: "Admin panel" })).toBeVisible({ timeout: 15_000 });
}

/** Signs out and waits until it has finished, so the next step doesn't cancel it half way. */
async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/login$/);
}

const recoveryCode = (): string => JSON.parse(readFileSync(ADMIN_RECOVERY_FILE, "utf8")).recoveryCode;
const saveRecoveryCode = (code: string) => writeFileSync(ADMIN_RECOVERY_FILE, JSON.stringify({ recoveryCode: code }));

async function recover(page: Page, { username = ADMIN_USER, code, password, confirm = password }: { username?: string; code: string; password: string; confirm?: string }) {
  await page.goto("/admin/forgot");
  await page.getByLabel("Username", { exact: true }).fill(username);
  await page.getByLabel("Recovery code").fill(code);
  await page.getByLabel("New password", { exact: true }).fill(password);
  await page.getByLabel("Type it again").fill(confirm);
  await page.getByRole("button", { name: "Set new password" }).click();
}

test.describe("signing in", () => {
  test("the panel is closed to anyone not signed in, and sends them to the sign-in page", async ({ page }) => {
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/login$/);
    await expect(page.getByRole("heading", { name: "Admin sign in" })).toBeVisible();
  });

  test("a visitor with no admin cookie is redirected at once, before any page is built", async ({ request }) => {
    const response = await request.get("/admin", { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(new URL(response.headers()["location"], "http://placeholder").pathname).toBe("/admin/login");
  });

  test("a wrong password is refused, with the same message as a name that doesn't exist", async ({ page }) => {
    await signIn(page, ADMIN_USER, "definitely the wrong password");
    await expect(problem(page)).toHaveText("Wrong username or password.");
    await expect(page).toHaveURL(/\/admin\/login$/);

    await signIn(page, "nobody-by-this-name", ADMIN_PASSWORD);
    await expect(problem(page)).toHaveText("Wrong username or password.");
  });

  test("a wrong password keeps the username in the box, and clears the password", async ({ page }) => {
    await signIn(page, ADMIN_USER, "definitely the wrong password");
    await expect(problem(page)).toBeVisible();
    await expect(page.getByLabel("Username")).toHaveValue(ADMIN_USER);
    await expect(page.getByLabel("Password")).toHaveValue("");
  });

  test("signing in opens the admin panel showing who is signed in", async ({ page }) => {
    await signIn(page);
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole("heading", { name: "Admin panel" })).toBeVisible();
    await expect(page.getByText(`Signed in as ${ADMIN_USER}`)).toBeVisible();
    await expect(page.getByRole("heading", { name: "ID types", level: 2 })).toBeVisible();
  });

  test("the username is not case sensitive", async ({ page }) => {
    await signIn(page, ADMIN_USER.toUpperCase());
    await expect(page.getByRole("heading", { name: "Admin panel" })).toBeVisible();
  });

  test("the session cookie can't be read by scripts, isn't sent from other sites, and only goes to /admin", async ({ page, context }) => {
    await signIn(page);
    await expect(page.getByRole("heading", { name: "Admin panel" })).toBeVisible();
    const cookie = (await context.cookies()).find((item) => item.name === "admin_session")!;
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe("Strict");
    expect(cookie.path).toBe("/admin");
    expect(await page.evaluate(() => document.cookie)).not.toContain("admin_session");
  });

  test("admin pages are never cached or framed", async ({ page }) => {
    const response = await page.goto("/admin/login");
    expect(response!.headers()["cache-control"]).toContain("no-store");
    expect(response!.headers()["x-frame-options"]).toBe("DENY");
  });

  test("someone already signed in skips the sign-in page", async ({ page }) => {
    await signIn(page);
    await expect(page.getByRole("heading", { name: "Admin panel" })).toBeVisible();
    await page.goto("/admin/login");
    await expect(page).toHaveURL(/\/admin$/);
  });

  test("signing out closes the panel again", async ({ page }) => {
    await signIn(page);
    await expect(page.getByRole("heading", { name: "Admin panel" })).toBeVisible();
    await signOut(page);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/login$/);
  });

  test("a forged or tampered cookie is treated as signed out", async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "admin_session", value: "not.a.real.token", url: `${baseURL}/admin` }]);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/login$/);
  });

  test("five wrong tries lock a name, and say how long to wait", async ({ page }) => {
    const name = `lock-${Math.random().toString(36).slice(2, 10)}`;
    for (let attempt = 1; attempt <= 5; attempt++) {
      await signIn(page, name, "wrong password number " + attempt);
      // Wait for each answer, or the next page load would cancel the request before it is counted.
      await expect(problem(page)).toBeVisible({ timeout: 15_000 });
    }
    await expect(problem(page)).toContainText("Too many wrong tries. Try again in 15 minutes.");
    // Even a perfectly good password for a locked name is not tried.
    await signIn(page, name, ADMIN_PASSWORD);
    await expect(problem(page)).toContainText("Too many wrong tries");
  });

  test("the tools themselves are unaffected: they still need the main website", async ({ page }) => {
    await page.goto("/id-lamination");
    await expect(page).toHaveURL(/\/access/);
  });
});

test.describe("forgot password", () => {
  // These change the one admin and put it back, so they run one after another.
  test.describe.configure({ mode: "serial" });

  test("the sign-in page links to it", async ({ page }) => {
    await page.goto("/admin/login");
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await expect(page).toHaveURL(/\/admin\/forgot$/);
    await expect(page.getByRole("heading", { name: "Forgot password" })).toBeVisible();
  });

  test("it is open to someone who isn't signed in", async ({ request }) => {
    expect((await request.get("/admin/forgot", { maxRedirects: 0 })).status()).toBe(200);
  });

  test("a wrong recovery code, and a wrong username, get the same answer", async ({ page }) => {
    await recover(page, { code: "AAAAA-AAAAA-AAAAA-AAAAA", password: "a brand new passphrase 42" });
    await expect(problem(page)).toHaveText("That username and recovery code don't match.");
    await recover(page, { username: "someone-else", code: recoveryCode(), password: "a brand new passphrase 42" });
    await expect(problem(page)).toHaveText("That username and recovery code don't match.");
    // Nothing changed: the real password still works.
    await signIn(page);
    await expect(page.getByRole("heading", { name: "Admin panel" })).toBeVisible();
  });

  test("a weak or mismatched new password is refused before the code is used", async ({ page }) => {
    await recover(page, { code: recoveryCode(), password: "short" });
    await expect(problem(page)).toContainText("at least 12");
    await recover(page, { code: recoveryCode(), password: "a brand new passphrase 42", confirm: "something else entirely" });
    await expect(problem(page)).toHaveText("The two passwords are not the same.");
  });

  test("the right code sets a new password, shows a new recovery code once, and the old password stops working", async ({ page }) => {
    const first = recoveryCode();
    await recover(page, { code: first.toLowerCase().replace(/-/g, ""), password: "a brand new passphrase 42" });
    const shown = await page.getByTestId("recovery-code").innerText();
    expect(shown).toMatch(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/);
    expect(shown).not.toBe(first);
    saveRecoveryCode(shown);

    await signIn(page, ADMIN_USER, ADMIN_PASSWORD);
    await expect(problem(page)).toHaveText("Wrong username or password.");
    await signIn(page, ADMIN_USER, "a brand new passphrase 42");
    await expect(page.getByRole("heading", { name: "Admin panel" })).toBeVisible();

    // The code that was just used no longer works.
    await recover(page, { code: first, password: "yet another passphrase 77" });
    await expect(problem(page)).toHaveText("That username and recovery code don't match.");
  });

  test("it puts the original password back, so the other tests are unaffected", async ({ page }) => {
    await recover(page, { code: recoveryCode(), password: ADMIN_PASSWORD });
    saveRecoveryCode(await page.getByTestId("recovery-code").innerText());
    await signIn(page);
    await expect(page.getByRole("heading", { name: "Admin panel" })).toBeVisible();
  });
});

const usernameSection = (page: Page) => page.getByRole("region", { name: "Change username" });
const passwordSection = (page: Page) => page.getByRole("region", { name: "Change password" });

test.describe("the settings page", () => {
  test.describe.configure({ mode: "serial" });
  const RENAMED = "renamed-admin";
  const NEW_PASSWORD = "a brand new passphrase 42";

  test("is closed to anyone not signed in, and is where the account is changed", async ({ page, request }) => {
    const response = await request.get("/admin/settings", { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    await signedIn(page);
    await page.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/admin\/settings$/);
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Settings" })).toHaveAttribute("aria-current", "page");
    await expect(usernameSection(page)).toBeVisible();
    await expect(passwordSection(page)).toBeVisible();
  });

  test("the panel no longer holds the username form", async ({ page }) => {
    await signIn(page);
    await expect(page.getByRole("heading", { name: "Admin panel" })).toBeVisible();
    await expect(page.getByLabel("New username")).toHaveCount(0);
  });

  test("changing the username needs the current password", async ({ page }) => {
    await signedIn(page);
    await page.goto("/admin/settings");
    await usernameSection(page).getByLabel("New username").fill(RENAMED);
    await usernameSection(page).getByLabel("Current password").fill("not the password");
    await usernameSection(page).getByRole("button", { name: "Change username" }).click();
    await expect(problem(page)).toHaveText("That password isn't right.");
    await expect(page.getByText(`Signed in as ${ADMIN_USER}`)).toBeVisible();
  });

  test("refuses a username that isn't allowed, and the one it already has", async ({ page }) => {
    await signedIn(page);
    await page.goto("/admin/settings");
    await usernameSection(page).getByLabel("New username").fill("no spaces allowed");
    await usernameSection(page).getByLabel("Current password").fill(ADMIN_PASSWORD);
    await usernameSection(page).getByRole("button", { name: "Change username" }).click();
    await expect(problem(page)).toContainText("lowercase letters");

    await usernameSection(page).getByLabel("New username").fill(ADMIN_USER);
    await usernameSection(page).getByLabel("Current password").fill(ADMIN_PASSWORD);
    await usernameSection(page).getByRole("button", { name: "Change username" }).click();
    await expect(problem(page)).toContainText("already your username");
  });

  test("renames the one admin, keeps them signed in, and the old name stops working", async ({ page }) => {
    await signedIn(page);
    await page.goto("/admin/settings");
    await usernameSection(page).getByLabel("New username").fill(RENAMED);
    await usernameSection(page).getByLabel("Current password").fill(ADMIN_PASSWORD);
    await usernameSection(page).getByRole("button", { name: "Change username" }).click();
    await expect(page.getByRole("status").filter({ hasText: `Username changed to ${RENAMED}.` })).toBeVisible();
    await expect(page.getByText(`Signed in as ${RENAMED}`)).toBeVisible();

    await page.reload();
    await expect(page.getByText(`Signed in as ${RENAMED}`)).toBeVisible();

    await signOut(page);
    await signIn(page, ADMIN_USER, ADMIN_PASSWORD);
    await expect(problem(page)).toHaveText("Wrong username or password.");
    await signIn(page, RENAMED, ADMIN_PASSWORD);
    await expect(page.getByText(`Signed in as ${RENAMED}`)).toBeVisible();
  });

  test("it puts the original username back, so the other tests are unaffected", async ({ page }) => {
    await signedIn(page, RENAMED);
    await page.goto("/admin/settings");
    await usernameSection(page).getByLabel("New username").fill(ADMIN_USER);
    await usernameSection(page).getByLabel("Current password").fill(ADMIN_PASSWORD);
    await usernameSection(page).getByRole("button", { name: "Change username" }).click();
    await expect(page.getByText(`Signed in as ${ADMIN_USER}`)).toBeVisible();
  });

  test("a password typed but never sent does not reappear when you leave the page and come back", async ({ page }) => {
    await signedIn(page);
    await page.getByRole("link", { name: "Settings" }).click();
    await passwordSection(page).getByLabel("Current password").fill("half typed secret");
    await passwordSection(page).getByLabel("New password", { exact: true }).fill("another half typed secret");
    await page.getByRole("link", { name: "Panel" }).click();
    await expect(page.getByRole("heading", { name: "Admin panel" })).toBeVisible();
    await page.getByRole("link", { name: "Settings" }).click();
    await expect(passwordSection(page).getByLabel("Current password")).toHaveValue("");
    await expect(passwordSection(page).getByLabel("New password", { exact: true })).toHaveValue("");
  });

  test("changing the password refuses a wrong current password, a weak one, a mismatch and an unchanged one", async ({ page }) => {
    await signedIn(page);
    await page.goto("/admin/settings");
    const form = passwordSection(page);
    const submit = form.getByRole("button", { name: "Change password and sign out" });

    await form.getByLabel("Current password").fill("not the password");
    await form.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
    await form.getByLabel("Type the new password again").fill(NEW_PASSWORD);
    await submit.click();
    await expect(problem(page)).toHaveText("That password isn't right.");

    await form.getByLabel("Current password").fill(ADMIN_PASSWORD);
    await form.getByLabel("New password", { exact: true }).fill("short");
    await form.getByLabel("Type the new password again").fill("short");
    await submit.click();
    await expect(problem(page)).toContainText("at least 12");

    await form.getByLabel("Current password").fill(ADMIN_PASSWORD);
    await form.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
    await form.getByLabel("Type the new password again").fill("something else entirely");
    await submit.click();
    await expect(problem(page)).toHaveText("The two new passwords are not the same.");

    await form.getByLabel("Current password").fill(ADMIN_PASSWORD);
    await form.getByLabel("New password", { exact: true }).fill(ADMIN_PASSWORD);
    await form.getByLabel("Type the new password again").fill(ADMIN_PASSWORD);
    await submit.click();
    await expect(problem(page)).toContainText("different from your current one");

    // None of those signed anyone out.
    await expect(page.getByText(`Signed in as ${ADMIN_USER}`)).toBeVisible();
  });

  test("changing the password signs out everywhere, tells you why, and only the new password works", async ({ page, browser }) => {
    // A second browser, signed in at the same time.
    const other = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const second = await other.newPage();
    await signIn(second);
    await expect(second.getByRole("heading", { name: "Admin panel" })).toBeVisible();

    await signedIn(page);
    await page.goto("/admin/settings");
    const form = passwordSection(page);
    await form.getByLabel("Current password").fill(ADMIN_PASSWORD);
    await form.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
    await form.getByLabel("Type the new password again").fill(NEW_PASSWORD);
    await form.getByRole("button", { name: "Change password and sign out" }).click();

    // This browser is signed out, on the sign-in page, with the reason.
    await expect(page).toHaveURL(/\/admin\/login\?notice=password-changed$/);
    await expect(page.getByRole("status").filter({ hasText: "Your password was changed and you were signed out." })).toBeVisible();
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/login$/);

    // The other browser is signed out too.
    await second.goto("/admin");
    await expect(second).toHaveURL(/\/admin\/login$/);
    await other.close();

    await signIn(page, ADMIN_USER, ADMIN_PASSWORD);
    await expect(problem(page)).toHaveText("Wrong username or password.");
    await signIn(page, ADMIN_USER, NEW_PASSWORD);
    await expect(page.getByRole("heading", { name: "Admin panel" })).toBeVisible();
  });

  test("it puts the original password back, so the other tests are unaffected", async ({ page }) => {
    await signedIn(page, ADMIN_USER, NEW_PASSWORD);
    await page.goto("/admin/settings");
    const form = passwordSection(page);
    await form.getByLabel("Current password").fill(NEW_PASSWORD);
    await form.getByLabel("New password", { exact: true }).fill(ADMIN_PASSWORD);
    await form.getByLabel("Type the new password again").fill(ADMIN_PASSWORD);
    await form.getByRole("button", { name: "Change password and sign out" }).click();
    await expect(page).toHaveURL(/\/admin\/login\?notice=password-changed$/);
    await signIn(page);
    await expect(page.getByRole("heading", { name: "Admin panel" })).toBeVisible();
  });
});

test.describe("login activity", () => {
  const row = (page: Page, text: string | RegExp) => page.getByRole("table", { name: "Login activity" }).getByRole("row").filter({ hasText: text });

  test("is closed to anyone not signed in", async ({ request }) => {
    const response = await request.get("/admin/activity", { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(new URL(response.headers()["location"], "http://placeholder").pathname).toBe("/admin/login");
  });

  test("is reached from the navigation, and records a sign-in with its time, address and device", async ({ page }) => {
    await signedIn(page);
    await page.getByRole("link", { name: "Login activity" }).click();
    await expect(page).toHaveURL(/\/admin\/activity$/);
    await expect(page.getByRole("heading", { name: "Login activity" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Login activity" })).toHaveAttribute("aria-current", "page");

    const newest = page.getByRole("table", { name: "Login activity" }).getByRole("row").nth(1);
    await expect(newest).toContainText("Signed in");
    await expect(newest).toContainText(ADMIN_USER);
    await expect(newest.getByRole("cell").nth(0).locator("time")).toHaveAttribute("datetime", /^\d{4}-\d\d-\d\dT/);
    // An address (or "unknown" when the host gives none) and a readable device.
    await expect(newest.getByRole("cell").nth(3)).toHaveText(/\S/);
    await expect(newest.getByRole("cell").nth(4)).toHaveText(/Chrome on (macOS|Windows|Linux)/);
  });

  test("records a wrong password with the name typed, and never the password", async ({ page }) => {
    const typed = `typo-${Math.random().toString(36).slice(2, 8)}`;
    const wrong = `wrong-${Math.random().toString(36).slice(2, 10)}-secret`;
    await signIn(page, typed, wrong);
    await expect(problem(page)).toBeVisible();
    await signedIn(page);
    await page.goto("/admin/activity");
    await expect(row(page, typed)).toContainText("Wrong username or password");
    expect(await page.content()).not.toContain(wrong);
  });

  test("writes a lock down once, when it starts, and not for every try after it", async ({ page }) => {
    const name = `lock-${Math.random().toString(36).slice(2, 8)}`;
    for (let attempt = 1; attempt <= 7; attempt++) {
      await signIn(page, name, `wrong password number ${attempt}`);
      await expect(problem(page)).toBeVisible({ timeout: 15_000 });
    }
    await signedIn(page);
    await page.goto("/admin/activity");
    await expect(row(page, name).filter({ hasText: "Wrong username or password" })).toHaveCount(4);
    await expect(row(page, name).filter({ hasText: "Locked after too many wrong tries" })).toHaveCount(1);
    await expect(row(page, name)).toHaveCount(5);
  });

  test("shows the newest first, and records signing out", async ({ page }) => {
    await signIn(page);
    await expect(page.getByRole("heading", { name: "Admin panel" })).toBeVisible();
    await signOut(page);
    await signedIn(page);
    await page.goto("/admin/activity");
    const rows = page.getByRole("table", { name: "Login activity" }).getByRole("row");
    await expect(rows.nth(1)).toContainText("Signed in");
    await expect(rows.nth(2)).toContainText("Signed out");
  });

  test("records changes to the account: the username, the password and a recovery", async ({ page }) => {
    await signedIn(page);
    await page.goto("/admin/activity");
    // The settings tests above changed the username and the password, and the recovery tests used the code.
    await expect(row(page, "Username changed").first()).toBeVisible();
    await expect(row(page, "Password changed").first()).toBeVisible();
    await expect(row(page, "Password reset with the recovery code").first()).toBeVisible();
    await expect(row(page, "Wrong recovery code").first()).toBeVisible();
  });
});

test.describe("the admin layout", () => {
  test("a wide screen shows a sidebar with the pages, the account and Sign out, and the sidebar stays put when the page scrolls", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await signedIn(page);
    const nav = page.getByRole("navigation", { name: "Admin" });
    await expect(nav.getByRole("link")).toHaveText(["Panel", "Login activity", "Settings"]);
    await expect(nav.getByRole("link", { name: "Panel" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("button", { name: "Open navigation" })).toBeHidden();
    await expect(page.getByText(`Signed in as ${ADMIN_USER}`)).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();

    // The sidebar is fixed to the window, so it is still all there after scrolling a long page.
    await page.goto("/admin/settings");
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(page.getByRole("navigation", { name: "Admin" })).toBeInViewport();
    await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeInViewport();
  });

  test("each page marks itself in the sidebar", async ({ page }) => {
    await signedIn(page);
    for (const [path, label] of [["/admin/activity", "Login activity"], ["/admin/settings", "Settings"], ["/admin", "Panel"]] as const) {
      await page.goto(path);
      await expect(page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: label })).toHaveAttribute("aria-current", "page");
    }
    // A page inside a section keeps its section marked: adding an ID type belongs to the Panel.
    await page.goto("/admin/id-types/new");
    await expect(page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Panel" })).toHaveAttribute("aria-current", "page");
  });

  test("a phone keeps the pages in a menu, which closes after choosing one", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await signedIn(page);
    await expect(page.getByRole("navigation", { name: "Admin" })).toBeHidden();
    await page.getByRole("button", { name: "Open navigation" }).click();
    const menu = page.getByRole("dialog", { name: "Admin navigation" });
    await expect(menu.getByRole("navigation", { name: "Admin" }).getByRole("link")).toHaveText(["Panel", "Login activity", "Settings"]);
    await expect(menu.getByText(`Signed in as ${ADMIN_USER}`)).toBeVisible();
    await expect(menu.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
    await menu.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/admin\/settings$/);
    await expect(menu).toBeHidden();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  });

  test("the menu on a phone can be closed without choosing anything, and can sign out", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await signedIn(page);
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page.getByRole("button", { name: "Close navigation" }).click();
    await expect(page.getByRole("dialog", { name: "Admin navigation" })).toBeHidden();
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page.getByRole("dialog", { name: "Admin navigation" }).getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/login$/);
  });

  test("no page needs sideways scrolling on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await signedIn(page);
    for (const path of ["/admin", "/admin/id-types/new", "/admin/activity", "/admin/settings"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, path).toBeLessThanOrEqual(0);
    }
  });

  test("there is a way past the navigation for keyboard users", async ({ page }) => {
    await signedIn(page);
    await expect(page.getByRole("link", { name: "Skip to content" })).toHaveAttribute("href", "#admin-main");
    await expect(page.getByRole("main")).toHaveAttribute("id", "admin-main");
  });
});

test.describe("only one admin", () => {
  test("the panel has no way to add another admin", async ({ page }) => {
    await signIn(page);
    await expect(page.getByRole("heading", { name: "Admin panel" })).toBeVisible();
    await expect(page.getByRole("button", { name: /add (an )?admin|create (an )?admin|new admin/i })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /add (an )?admin|create (an )?admin|new admin/i })).toHaveCount(0);
    expect((await page.request.get("/admin/create")).status()).toBe(404);
  });
});
