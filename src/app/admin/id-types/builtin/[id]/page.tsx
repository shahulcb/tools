import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BUILT_IN_ID_TYPES } from "@/features/id-card/config";
import { requireAdmin } from "@/lib/admin/auth";
import { getIdTypeStore } from "@/lib/id-types/mongo";
import { AdminPage } from "../../../admin-page";
import { AdminShell } from "../../../admin-shell";
import { FreshOnVisit } from "../../../fresh-on-visit";
import { IdTypeEditor } from "../../id-type-editor";

export const metadata: Metadata = { title: "Adjust ID type" };

async function AdjustBuiltIn({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  const { id } = await params;
  const type = BUILT_IN_ID_TYPES.find((item) => item.id === id);
  if (!type) notFound();
  const rule = await (await getIdTypeStore()).getOverride(type.id);
  return (
    <AdminShell username={admin.username} current="panel" title={`Adjust “${type.name}”`}>
      <FreshOnVisit>
        <IdTypeEditor builtIn={{ type, rule: rule ? { front: rule.front, back: rule.back } : null }} />
      </FreshOnVisit>
    </AdminShell>
  );
}

export default function AdjustBuiltInPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AdminPage>
      <AdjustBuiltIn params={params} />
    </AdminPage>
  );
}
