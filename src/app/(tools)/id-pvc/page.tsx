import type { Metadata } from "next";
import { getTool } from "@/config/tools";
import { IdPvcTool } from "@/features/id-pvc/id-pvc-tool";

const tool = getTool("id-pvc");

export const metadata: Metadata = { title: tool?.name, description: tool?.description };

export default function IdPvcPage() {
  return <IdPvcTool />;
}
