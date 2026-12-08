import type { Metadata } from "next";
import { getTool } from "@/config/tools";
import { ScanningTool } from "@/features/scanning-tool/scanning-tool";

const tool = getTool("scanning-tool");

export const metadata: Metadata = { title: tool?.name, description: tool?.description };

export default function ScanningToolPage() {
  return <ScanningTool />;
}
