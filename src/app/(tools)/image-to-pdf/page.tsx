import type { Metadata } from "next";
import { getTool } from "@/config/tools";
import { ImageToPdfTool } from "@/features/image-to-pdf/image-to-pdf-tool";

const tool = getTool("image-to-pdf");

export const metadata: Metadata = { title: tool?.name, description: tool?.description };

export default function ImageToPdfPage() {
  return <ImageToPdfTool />;
}
