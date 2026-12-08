import { redirect } from "next/navigation";

/** The ID types are on the Panel page now. This keeps an old link or bookmark working. */
export default function AdminIdTypesPage() {
  redirect("/admin");
}
