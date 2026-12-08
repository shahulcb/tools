"use client";

import { Download, Eye, Plus, Printer } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Check, controlClass, Field } from "@/components/tool/controls";
import { ToolHeader } from "@/components/tool/tool-header";
import { Button } from "@/components/ui/button";
import { getTool } from "@/config/tools";
import type { FileKind } from "@/lib/files/validate";
import { LAMINATION_ID_TYPES } from "@/features/id-card/config";
import { useCardWorkflow } from "@/features/id-card/use-card-workflow";
import { applyAdjustments, type Adjustments } from "@/lib/image/adjust";
import { rasterToJpeg } from "@/lib/image/canvas";
import type { Raster } from "@/lib/image/quad";
import { downloadBlob, printPdf } from "@/lib/print";
import { cn } from "@/lib/utils";
import { POUCHES } from "./config";
import { buildSheetPdf } from "./export";
import { computeLayout } from "./layout";
import { SheetPreview } from "./sheet-preview";
import { useLamination, useLaminationSides, type SheetImage } from "./store";

/** Lamination starts from the office PDF the card was downloaded as, so photos are turned away. */
const ACCEPTS: FileKind[] = ["pdf"];

/** Space between cards, in mm, so the cut between them doesn't clip either one. */
const CARD_GAP = 2;

async function toSheetImage(card: Raster, adjustments: Adjustments): Promise<SheetImage> {
  const blob = await rasterToJpeg(applyAdjustments(card, adjustments));
  return { blob, url: URL.createObjectURL(blob) };
}

export function IdLaminationTool() {
  const tool = getTool("id-lamination")!;
  const { onA4, pouchId, cutMarks, sheet, set, addToSheet, removeFromSheet, clearSheet } = useLamination();
  const { sourceFields, previewButton, fileCropButton, panels, dialogs } = useCardWorkflow(useLaminationSides, { idTypes: LAMINATION_ID_TYPES, tool: "lamination", accepts: ACCEPTS });
  const sides = useLaminationSides();
  const { adjustments, autoCrop, front, back } = sides;

  const [previewOpen, setPreviewOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const pouch = POUCHES.find((option) => option.id === pouchId) ?? POUCHES[0];
  const layout = useMemo(
    () => {
      // Side by side suits most pouches. Larger ones only fit on A4 one above the other.
      const sideBySide = computeLayout({ pouch: pouch.size, arrangement: "side-by-side", gap: CARD_GAP, onA4 });
      return sideBySide.capacity > 0
        ? sideBySide
        : computeLayout({ pouch: pouch.size, arrangement: "top-bottom", gap: CARD_GAP, onA4 });
    },
    [pouch, onA4],
  );

  async function addCard() {
    const primary = front ?? back;
    if (!primary) return;
    // A card with only one side goes in the front slot.
    const [frontImage, backImage] = await Promise.all([
      toSheetImage(primary.card, adjustments),
      front && back ? toSheetImage(back.card, adjustments) : null,
    ]);
    addToSheet({ id: crypto.randomUUID(), front: frontImage, back: backImage });
    sides.clearSide("front");
    sides.clearSide("back");
    toast.success("Added to the sheet. Upload the next card.");
  }

  async function makePdf(): Promise<Blob> {
    const items = await Promise.all(
      sheet.map(async (item) => ({
        front: new Uint8Array(await item.front.blob.arrayBuffer()),
        back: item.back ? new Uint8Array(await item.back.blob.arrayBuffer()) : null,
      })),
    );
    const bytes = await buildSheetPdf(items, layout, { cutMarks });
    return new Blob([bytes.slice().buffer], { type: "application/pdf" });
  }

  async function exportPdf(action: (pdf: Blob) => void) {
    setExporting(true);
    try {
      action(await makePdf());
    } catch {
      toast.error("Couldn't create the PDF. Remove the last card and try again.");
    } finally {
      setExporting(false);
    }
  }

  const fits = layout.capacity > 0;
  const onThisPage = sheet.length === 0 || !fits ? 0 : ((sheet.length - 1) % layout.capacity) + 1;
  const sheetCount = fits ? Math.ceil(sheet.length / layout.capacity) : 0;
  const step = sheet.length > 0 ? 2 : front || back ? 1 : 0;
  const sheetLabel = onA4 ? "A4" : "sheet";

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <ToolHeader tool={tool} step={step} />

      <section aria-label="Source" className="flex flex-wrap items-end gap-x-4 gap-y-3 rounded-xl border border-border bg-surface p-4">
        {sourceFields}
        {previewButton}
        <div className="ml-auto flex flex-wrap items-center gap-x-5 gap-y-1">
          <Check label="Convert to A4" checked={onA4} onChange={(value) => set({ onA4: value })} />
          <Check label="Auto crop" checked={autoCrop} onChange={(value) => sides.set({ autoCrop: value })} />
          <Check label="Cut marks" checked={cutMarks} onChange={(value) => set({ cutMarks: value })} />
          {fileCropButton}
        </div>
      </section>

      {panels}


      <section
        aria-label="Sheet"
        className="sticky bottom-3 z-20 flex flex-wrap items-end gap-3 glass rounded-xl border border-border p-4 shadow-lg"
      >
        <Field label="Pouch Size" htmlFor="pouch">
          <select
            id="pouch"
            value={pouchId}
            onChange={(event) => set({ pouchId: event.target.value })}
            className={cn(controlClass, "w-44")}
          >
            {POUCHES.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>

        <Button disabled={(!front && !back) || !fits} onClick={() => void addCard()}>
          <Plus aria-hidden="true" />
          Add to {sheetLabel} ({onThisPage}/{layout.capacity})
        </Button>
        <Button variant="secondary" disabled={sheet.length === 0 || !fits} onClick={() => setPreviewOpen(true)}>
          <Eye aria-hidden="true" />
          Preview {sheetLabel}
        </Button>
        <Button variant="secondary" disabled={sheet.length === 0 || !fits || exporting} onClick={() => void exportPdf(printPdf)}>
          <Printer aria-hidden="true" />
          Print {sheetLabel}
        </Button>
        <Button
          variant="secondary"
          disabled={sheet.length === 0 || !fits || exporting}
          onClick={() => void exportPdf((pdf) => downloadBlob(pdf, "id-cards.pdf"))}
        >
          <Download aria-hidden="true" />
          Download PDF
        </Button>
        {sheet.length > 0 && (
          <Button variant="ghost" onClick={clearSheet}>
            Clear sheet
          </Button>
        )}

        <p role="status" className={cn("ml-auto self-center text-xs", fits ? "text-muted-foreground" : "font-medium text-danger")}>
          {fits
            ? `${sheet.length} ${sheet.length === 1 ? "card" : "cards"}${sheetCount > 1 ? ` on ${sheetCount} sheets` : ""}. Print at 100%, no scaling.`
            : "This pouch is too large for the page."}
        </p>
      </section>

      {dialogs}

      <SheetPreview
        open={previewOpen && sheet.length > 0}
        onOpenChange={setPreviewOpen}
        items={sheet}
        layout={layout}
        showCuts={cutMarks}
        onRemove={removeFromSheet}
      />
    </div>
  );
}
