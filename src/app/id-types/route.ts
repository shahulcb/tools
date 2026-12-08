import { connection } from "next/server";
import { hasDatabase } from "@/lib/admin/mongo-store";
import { getIdTypeStore } from "@/lib/id-types/mongo";

/**
 * The ID types an admin added, for the tools to list beside their fixed ones, and the new cutting an admin set for fixed ones. Only names, where each is listed and where
 * to cut: no documents, nothing about any customer. Like the tools themselves it needs a session from the main website,
 * because the proxy covers it. With no database set up it answers with an empty list, so the tools work without one.
 */
export async function GET() {
  // The list changes when an admin edits it, so it is never prepared in advance or kept.
  await connection();
  const headers = { "Cache-Control": "no-store" };
  if (!hasDatabase()) return Response.json({ types: [], overrides: [] }, { headers });
  try {
    const store = await getIdTypeStore();
    const [types, overrides] = await Promise.all([store.list(), store.listOverrides()]);
    return Response.json(
      {
        types: types.map(({ id, name, tools, front, back }) => ({ id, name, tools, front, back })),
        overrides: overrides.map(({ id, front, back }) => ({ id, front, back })),
      },
      { headers },
    );
  } catch (error) {
    console.error("Couldn't read the added ID types:", error);
    return Response.json({ types: [], overrides: [] }, { status: 503, headers });
  }
}
