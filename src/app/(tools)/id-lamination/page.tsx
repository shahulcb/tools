import type { Metadata } from "next";
import { getTool } from "@/config/tools";
import { IdLaminationTool } from "@/features/id-lamination/id-lamination-tool";

const tool = getTool("id-lamination");

export const metadata: Metadata = { title: tool?.name, description: tool?.description };

export default function IdLaminationPage() {
  return <IdLaminationTool />;
}
