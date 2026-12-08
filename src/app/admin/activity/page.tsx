import { CircleCheck, CircleX, Info } from "lucide-react";
import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/auth";
import { describeDevice } from "@/lib/admin/device";
import { ACTIVITY_KEEP_DAYS, getStore } from "@/lib/admin/mongo-store";
import type { ActivityType } from "@/lib/admin/store";
import { cn } from "@/lib/utils";
import { AdminPage } from "../admin-page";
import { AdminShell } from "../admin-shell";
import { LocalTime } from "./local-time";

export const metadata: Metadata = { title: "Login activity" };

const SHOWN = 100;

/** How each kind of entry reads, and whether it deserves a second look. */
const EVENTS: Record<ActivityType, { label: string; tone: "good" | "bad" | "neutral" }> = {
  login_success: { label: "Signed in", tone: "good" },
  login_failed: { label: "Wrong username or password", tone: "bad" },
  login_locked: { label: "Locked after too many wrong tries", tone: "bad" },
  logout: { label: "Signed out", tone: "neutral" },
  password_changed: { label: "Password changed", tone: "neutral" },
  username_changed: { label: "Username changed", tone: "neutral" },
  password_recovered: { label: "Password reset with the recovery code", tone: "neutral" },
  recovery_failed: { label: "Wrong recovery code", tone: "bad" },
};

const ICONS = { good: CircleCheck, bad: CircleX, neutral: Info } as const;

async function Activity() {
  const admin = await requireAdmin();
  const entries = await (await getStore()).listActivity(SHOWN);

  return (
    <AdminShell username={admin.username} current="activity" title="Login activity">
      <p className="text-sm text-muted-foreground">
        Every sign-in, successful or not, and changes to the account. The latest {SHOWN} are shown, and entries are kept for {ACTIVITY_KEEP_DAYS} days. The
        address is the one your host reports for the visitor, so treat it as a clue, not proof.
      </p>
      {entries.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border-strong p-8 text-center text-sm text-muted-foreground">No activity yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border bg-surface">
          <table aria-label="Login activity" className="w-full min-w-[40rem] text-left text-sm">
            <thead className="border-b border-border text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">When</th>
                <th scope="col" className="px-4 py-3 font-medium">What happened</th>
                <th scope="col" className="px-4 py-3 font-medium">Username</th>
                <th scope="col" className="px-4 py-3 font-medium">IP address</th>
                <th scope="col" className="px-4 py-3 font-medium">Device</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry, index) => {
                const event = EVENTS[entry.type];
                const Icon = ICONS[event.tone];
                return (
                  <tr key={`${entry.at}-${index}`} className="border-b border-border last:border-0">
                    <td className="whitespace-nowrap px-4 py-3">
                      <LocalTime iso={new Date(entry.at).toISOString()} />
                    </td>
                    <td className="px-4 py-3">
                      <span className={cn("flex items-center gap-2 font-medium", event.tone === "good" && "text-success", event.tone === "bad" && "text-danger")}>
                        <Icon className="size-4 shrink-0" aria-hidden="true" />
                        {event.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{entry.username || "—"}</td>
                    <td className="px-4 py-3 font-mono text-xs">{entry.ip}</td>
                    <td className="px-4 py-3 text-muted-foreground" title={entry.userAgent}>
                      {describeDevice(entry.userAgent)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </AdminShell>
  );
}

export default function AdminActivityPage() {
  return (
    <AdminPage>
      <Activity />
    </AdminPage>
  );
}
