import type { Metadata } from "next";
import { getTool } from "@/config/tools";
import { PscPhotoTool } from "@/features/psc-photo/psc-photo-tool";

const tool = getTool("psc-photo");

export const metadata: Metadata = { title: tool?.name, description: tool?.description };

export default function PscPhotoPage() {
  return <PscPhotoTool />;
}
