import type { Metadata } from "next";
import { getTool } from "@/config/tools";
import { PdfSignerTool } from "@/features/pdf-signer/pdf-signer-tool";

const tool = getTool("pdf-signer");

export const metadata: Metadata = { title: tool?.name, description: tool?.description };

export default function PdfSignerPage() {
  return <PdfSignerTool />;
}
