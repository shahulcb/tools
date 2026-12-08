import type { ReactNode } from "react";
import { AdminFrame, type AdminPageId } from "./admin-frame";

export type { AdminPageId };

/** The frame every signed-in admin page shares: the sidebar, the top bar, and the page's own title. */
export function AdminShell({ username, current, title, children }: { username: string; current: AdminPageId; title: string; children: ReactNode }) {
  return (
    <AdminFrame username={username} current={current}>
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      {children}
    </AdminFrame>
  );
}
