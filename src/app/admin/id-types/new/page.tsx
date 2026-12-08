import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/auth";
import { AdminPage } from "../../admin-page";
import { AdminShell } from "../../admin-shell";
import { FreshOnVisit } from "../../fresh-on-visit";
import { IdTypeEditor } from "../id-type-editor";

export const metadata: Metadata = { title: "New ID type" };

async function NewIdType() {
  const admin = await requireAdmin();
  return (
    <AdminShell username={admin.username} current="panel" title="New ID type">
      <FreshOnVisit>
        <IdTypeEditor />
      </FreshOnVisit>
    </AdminShell>
  );
}

export default function NewIdTypePage() {
  return (
    <AdminPage>
      <NewIdType />
    </AdminPage>
  );
}
