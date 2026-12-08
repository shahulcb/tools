import type { Metadata } from "next";
import { getTool } from "@/config/tools";
import { ApplicationFormsTool } from "@/features/application-forms/application-forms-tool";

const tool = getTool("application-forms");

export const metadata: Metadata = { title: tool?.name, description: tool?.description };

export default function ApplicationFormsPage() {
  return <ApplicationFormsTool />;
}
