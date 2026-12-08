import type { ReactNode } from "react";
import { ToolHeader } from "@/components/tool/tool-header";
import { getTool } from "@/config/tools";
import { OperationNav } from "@/features/pdf-manager/operation-nav";

export default function PdfManagerLayout({ children }: { children: ReactNode }) {
  const tool = getTool("pdf-manager")!;
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <ToolHeader tool={tool} />
      <div className="grid items-start gap-5 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <div className="min-w-0 lg:sticky lg:top-20">
          <OperationNav />
        </div>
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
