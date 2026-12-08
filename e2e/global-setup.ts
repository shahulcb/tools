import { request } from "@playwright/test";
import { BASE_URL, launchToken } from "./access";
import { seedAdmin } from "./admin-seed";

export const STORAGE_STATE = "e2e/.auth/session.json";

/** Arrive once the way a real user does, from the main website, and share that session with every test. */
export default async function globalSetup() {
  await seedAdmin();
  const context = await request.newContext({ baseURL: BASE_URL });
  const response = await context.post("/launch", { form: { token: await launchToken() } });
  if (!response.url().endsWith("/")) throw new Error(`Launch failed, landed on ${response.url()}`);
  await context.storageState({ path: STORAGE_STATE });
  await context.dispose();
}
