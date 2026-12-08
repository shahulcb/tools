import type { Metadata } from "next";
import type { BuiltInOverride, CustomIdType } from "@/features/id-card/custom-types";
import { requireAdmin } from "@/lib/admin/auth";
import { getIdTypeStore } from "@/lib/id-types/mongo";
import { AdminPage } from "./admin-page";
import { AdminShell } from "./admin-shell";
import { IdTypeCards } from "./id-types/id-type-cards";

export const metadata: Metadata = { title: "Admin" };

/** Reads who is signed in and the ID types, so it sits behind a boundary and the page around it can load first. */
async function Panel() {
  const admin = await requireAdmin();
  let types: CustomIdType[] = [];
  let overrides: BuiltInOverride[] = [];
  let problem: string | null = null;
  try {
    const store = await getIdTypeStore();
    [types, overrides] = await Promise.all([store.list(), store.listOverrides()]);
  } catch (error) {
    console.error("Couldn't list the added ID types:", error);
    problem = "Couldn't reach the database, so the ID types can't be shown.";
  }
  return (
    <AdminShell username={admin.username} current="panel" title="Admin panel">
      <IdTypeCards types={types} adjusted={overrides.map((item) => item.id)} problem={problem} />
    </AdminShell>
  );
}

export default function AdminHomePage() {
  return (
    <AdminPage>
      <Panel />
    </AdminPage>
  );
}
