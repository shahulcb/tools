import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { currentAdmin } from "./admins.ts";
import { getStore } from "./mongo-store.ts";
import { ADMIN_COOKIE, readAdminSessionConfig, readAdminSessionToken } from "./session";

export interface CurrentAdmin {
  username: string;
}

/**
 * Who is signed in to the admin panel right now, or null. It reads the cookie, then asks the database, so an admin who
 * was switched off or changed their password is out at once. Every admin page and action goes through this, close to
 * what it protects, instead of relying on a layout. It reads the request, so call it inside a <Suspense> boundary.
 */
export const getCurrentAdmin = cache(async (): Promise<CurrentAdmin | null> => {
  // Who is signed in is only known when a request arrives, so never work it out while preparing a page in advance.
  await connection();
  const config = readAdminSessionConfig();
  if (!config) return null;
  const session = await readAdminSessionToken((await cookies()).get(ADMIN_COOKIE)?.value, config);
  if (!session) return null;
  const admin = await currentAdmin(await getStore());
  if (!admin || admin.sessionVersion !== session.version || admin.username !== session.username) return null;
  return { username: admin.username };
});

/** The signed-in admin, or a redirect to the sign-in page. */
export async function requireAdmin(): Promise<CurrentAdmin> {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/admin/login");
  return admin;
}
