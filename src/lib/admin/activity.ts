import { headers } from "next/headers";
import { getStore } from "./mongo-store.ts";
import type { ActivityType } from "./store.ts";

const MAX_NAME = 64;
const MAX_AGENT = 300;
/** What an address can look like: IPv4, IPv6, with the dots, colons and digits only. Anything else is not trusted. */
const ADDRESS = /^[0-9a-fA-F:.]{2,45}$/;

/**
 * Where a request came from, as the host reports it. Behind a host such as Vercel the first forwarded address is the
 * visitor's; on a laptop there is none. A visitor can make up these headers on a host that doesn't set them itself, so
 * this helps an admin spot something odd but is not proof.
 */
export async function clientInfo(): Promise<{ ip: string; userAgent: string }> {
  const list = await headers();
  const forwarded = list.get("x-forwarded-for")?.split(",")[0].trim() || list.get("x-real-ip")?.trim() || "";
  return { ip: ADDRESS.test(forwarded) ? forwarded : "unknown", userAgent: (list.get("user-agent") ?? "").slice(0, MAX_AGENT) };
}

/**
 * Adds a line to the login activity list. Keeping the list is never allowed to get in the way of signing in, so a
 * database error here is only logged. `username` is cut short and is stored as text only, never a password.
 */
export async function recordActivity(type: ActivityType, username: string): Promise<void> {
  try {
    const { ip, userAgent } = await clientInfo();
    await (await getStore()).addActivity({ at: Date.now(), type, username: username.slice(0, MAX_NAME), ip, userAgent });
  } catch (error) {
    console.error("Couldn't record admin activity:", error);
  }
}
