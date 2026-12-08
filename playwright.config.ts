import { defineConfig } from "@playwright/test";
import { ADMIN_DATABASE, ADMIN_SESSION_SECRET, BASE_URL, E2E_MONGODB_URI, LAUNCH_SECRET, SESSION_SECRET } from "./e2e/access";

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  use: { baseURL: BASE_URL, storageState: "e2e/.auth/session.json" },
  webServer: {
    command: "pnpm exec next start -p 3100",
    url: `${BASE_URL}/access`,
    reuseExistingServer: true,
    env: {
      LAUNCH_SECRET,
      SESSION_SECRET,
      MAIN_SITE_URL: "https://main-site.example/",
      ADMIN_SESSION_SECRET,
      MONGODB_URI: E2E_MONGODB_URI ?? "",
      MONGODB_DB: ADMIN_DATABASE,
    },
  },
});
