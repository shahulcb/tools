import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/auth";
import { AdminPage } from "../admin-page";
import { AdminShell } from "../admin-shell";
import { FreshOnVisit } from "../fresh-on-visit";
import { ChangePasswordForm } from "./change-password-form";
import { ChangeUsernameForm } from "./change-username-form";

export const metadata: Metadata = { title: "Admin settings" };

async function Settings() {
  const admin = await requireAdmin();
  return (
    <AdminShell username={admin.username} current="settings" title="Settings">
      <section aria-labelledby="username-heading" className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-6">
        <div>
          <h2 id="username-heading" className="text-base font-semibold">
            Change username
          </h2>
          <p className="text-sm text-muted-foreground">There is only one admin account. You stay signed in under the new name.</p>
        </div>
        <FreshOnVisit>
          <ChangeUsernameForm />
        </FreshOnVisit>
      </section>

      <section aria-labelledby="password-heading" className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-6">
        <div>
          <h2 id="password-heading" className="text-base font-semibold">
            Change password
          </h2>
          <p className="text-sm text-muted-foreground">
            You will be signed out everywhere, this browser included, and asked to sign in with the new password. Use 12 characters or more.
          </p>
        </div>
        <FreshOnVisit>
          <ChangePasswordForm />
        </FreshOnVisit>
      </section>
    </AdminShell>
  );
}

export default function AdminSettingsPage() {
  return (
    <AdminPage>
      <Settings />
    </AdminPage>
  );
}
