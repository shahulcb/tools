import type { Metadata } from "next";
import { getTool } from "@/config/tools";
import { PassportPhotoCreatorTool } from "@/features/passport-photo-creator/creator-tool";

const tool = getTool("passport-photo-creator");

export const metadata: Metadata = { title: tool?.name, description: tool?.description };

export default function PassportPhotoCreatorPage() {
  return <PassportPhotoCreatorTool />;
}
