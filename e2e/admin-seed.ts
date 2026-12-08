import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { MongoClient } from "mongodb";
import { createAdmin } from "../src/lib/admin/admins";
import { createMongoStore } from "../src/lib/admin/mongo-store";
import { ADMIN_DATABASE, ADMIN_PASSWORD, ADMIN_RECOVERY_FILE, ADMIN_USER, E2E_MONGODB_URI } from "./access";

/** Starts the admin tests from a clean slate: the test database emptied, one fresh admin, and its recovery code saved. */
export async function seedAdmin() {
  if (!E2E_MONGODB_URI) return;
  const client = new MongoClient(E2E_MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
  try {
    await client.connect();
    const db = client.db(ADMIN_DATABASE);
    await db.dropDatabase();
    const { recoveryCode } = await createAdmin(await createMongoStore(db), ADMIN_USER, ADMIN_PASSWORD);
    mkdirSync(dirname(ADMIN_RECOVERY_FILE), { recursive: true });
    writeFileSync(ADMIN_RECOVERY_FILE, JSON.stringify({ recoveryCode }));
  } finally {
    await client.close();
  }
}
