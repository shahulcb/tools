import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isCustomId } from "@/features/id-card/config";
import { requireAdmin } from "@/lib/admin/auth";
import { getIdTypeStore } from "@/lib/id-types/mongo";
import { AdminPage } from "../../admin-page";
import { AdminShell } from "../../admin-shell";
import { FreshOnVisit } from "../../fresh-on-visit";
import { IdTypeEditor } from "../id-type-editor";

export const metadata: Metadata = { title: "Edit ID type" };

async function EditIdType({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  const { id } = await params;
  const type = isCustomId(id) ? await (await getIdTypeStore()).get(id) : null;
  if (!type) notFound();
  return (
    <AdminShell username={admin.username} current="panel" title={`Edit “${type.name}”`}>
      <FreshOnVisit>
        <IdTypeEditor initial={type} />
      </FreshOnVisit>
    </AdminShell>
  );
}

export default function EditIdTypePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AdminPage>
      <EditIdType params={params} />
    </AdminPage>
  );
}
