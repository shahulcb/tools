"use client";

import { ShieldCheck } from "lucide-react";
import { ToolHeader } from "@/components/tool/tool-header";
import { getTool } from "@/config/tools";
import { ImageToPdfOperation } from "@/features/pdf-manager/ops/image-to-pdf";

/**
 * Image to PDF on its own page. It shares the operation with PDF Manager, so the two stay
 * identical rather than drifting apart.
 */
export function ImageToPdfTool() {
  const tool = getTool("image-to-pdf")!;
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <ToolHeader tool={tool} />
      <ImageToPdfOperation capture="device" />
      <p className="flex items-center justify-center gap-2 rounded-xl border border-border bg-surface p-4 text-sm text-muted-foreground">
        <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
        Your images are never uploaded to a server — everything is processed and converted in this browser.
      </p>
    </div>
  );
}
