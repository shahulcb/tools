import { FileText, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/lib/utils";
import type { LoadedPdf } from "./use-single-pdf";

export function PdfSummary({ pdf, onRemove }: { pdf: LoadedPdf; onRemove: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-background px-3 py-2 text-sm">
      <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate font-medium">{pdf.file.name}</span>
      <span className="shrink-0 text-muted-foreground tabular-nums">
        {pdf.pageCount} {pdf.pageCount === 1 ? "page" : "pages"} · {formatBytes(pdf.file.size)}
        {pdf.wasEncrypted ? " · was protected" : ""}
      </span>
      <Button variant="ghost" size="icon" className="size-7" aria-label={`Remove ${pdf.file.name}`} onClick={onRemove}>
        <X aria-hidden="true" />
      </Button>
    </div>
  );
}
