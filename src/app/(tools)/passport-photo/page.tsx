import type { Metadata } from "next";
import { getTool } from "@/config/tools";
import { PassportPhotoTool } from "@/features/passport-photo/passport-photo-tool";

const tool = getTool("passport-photo");

export const metadata: Metadata = { title: tool?.name, description: tool?.description };

export default function PassportPhotoPage() {
  return <PassportPhotoTool />;
}
