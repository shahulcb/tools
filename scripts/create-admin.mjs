// Creates the one admin, or sets a new password for it:
//   pnpm admin:create <username>     creates the admin (there can only ever be one)
//   pnpm admin:create --reset        sets a new password, for when the password and the recovery code are both lost
// It asks for the password, hidden as you type, and prints a recovery code ONCE. Write it down: it is the way back in
// if the password is forgotten, and only a hash of it is kept. It needs MONGODB_URI (and optionally MONGODB_DB),
// read from .env.local or the environment.
import { MongoClient } from "mongodb";
import { createAdmin, resetAdminPassword } from "../src/lib/admin/admins.ts";
import { createMongoStore } from "../src/lib/admin/mongo-store.ts";

const args = process.argv.slice(2);
const reset = args.includes("--reset");
const username = args.find((arg) => !arg.startsWith("--"));

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!reset && !username) fail("Usage: pnpm admin:create <username>   (or: pnpm admin:create --reset)");
const uri = process.env.MONGODB_URI?.trim();
if (!uri) fail("MONGODB_URI is not set. Put it in .env.local.");

/** Reads a line without showing it. */
function askHidden(question) {
  return new Promise((resolve) => {
    process.stdout.write(question);
    if (!process.stdin.isTTY) {
      let text = "";
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", (chunk) => (text += chunk));
      process.stdin.on("end", () => resolve(text.split(/\r?\n/)[0]));
      return;
    }
    let typed = "";
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding("utf8");
    const onKey = (key) => {
      for (const character of key) {
        if (character === "\u0003") {
          process.stdout.write("\n");
          process.exit(130);
        }
        if (character === "\r" || character === "\n") {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.off("data", onKey);
          process.stdout.write("\n");
          return resolve(typed);
        }
        if (character === "\u007f" || character === "\b") typed = typed.slice(0, -1);
        else typed += character;
      }
    };
    process.stdin.on("data", onKey);
  });
}

const password = process.env.ADMIN_PASSWORD ?? (await askHidden("Password: "));
if (process.env.ADMIN_PASSWORD === undefined && process.stdin.isTTY && (await askHidden("Type it again: ")) !== password) fail("The two passwords are not the same.");

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15000 });
try {
  await client.connect();
  const store = await createMongoStore(client.db(process.env.MONGODB_DB?.trim() || "counter_tools"));
  const { recoveryCode, username: who } = reset ? await resetAdminPassword(store, password) : { ...(await createAdmin(store, username, password)), username: username.trim().toLowerCase() };
  console.log(reset ? `New password set for ${who}. Every session already open has been ended.` : `Created the admin "${who}". Sign in at /admin/login.`);
  console.log("");
  console.log("  RECOVERY CODE (shown only now - write it down):");
  console.log(`  ${recoveryCode}`);
  console.log("");
  console.log("  It is the way back in if you forget the password: /admin/forgot");
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
} finally {
  await client.close();
}
