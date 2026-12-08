"use client";

import { Printer as PrinterIcon, Settings } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { controlClass, Field, NumberField } from "@/components/tool/controls";
import { ToolHeader } from "@/components/tool/tool-header";
import { Button } from "@/components/ui/button";
import { getTool } from "@/config/tools";
import { PVC_ID_TYPES } from "@/features/id-card/config";
import { createSidesStore, type Side } from "@/features/id-card/sides-store";
import { useCardWorkflow } from "@/features/id-card/use-card-workflow";
import { applyAdjustments } from "@/lib/image/adjust";
import { rasterToJpeg } from "@/lib/image/canvas";
import type { FileKind } from "@/lib/files/validate";
import { printPagesAtSize } from "@/lib/print";
import { cn } from "@/lib/utils";
import { DEFAULT_PREFERENCE, loadPreference, savePreference, type PrinterPreference } from "./preference";
import { PrinterSettingsDialog } from "./printer-settings-dialog";
import { ALIGNMENTS, computePlacement, previewImageStyle, PRINTERS, printsOneCard, type Alignment, type Printer } from "./placement";

const useSides = createSidesStore(PVC_ID_TYPES[0].id);

/** PVC cards are printed from the office PDF the card was downloaded as. */
const ACCEPTS: FileKind[] = ["pdf"];
/** Brightness and contrast are stored as -100…100, but shown the way the counter reads them. */
const NEUTRAL_LEVEL = 100;
/** Cards are cut to CR80's rounded corners, and the image runs to the trim line. */
const ROUNDED = true;
const BLEED = 0;

export function IdPvcTool() {
  const tool = getTool("id-pvc")!;
  const [preference, setPreference] = useState<PrinterPreference>(DEFAULT_PREFERENCE);
  const [border, setBorder] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Read after mount, because the server has no access to this browser's saved values.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage isn't available during prerendering.
    setPreference(loadPreference());
  }, []);

  const { printer, alignment } = preference;
  const frame = useMemo(() => ({ imageStyle: previewImageStyle({ border, bleed: BLEED }), rounded: ROUNDED }), [border]);
  const { sourceFields, previewButton, fileCropButton, panels, dialogs } = useCardWorkflow(useSides, {
    idTypes: PVC_ID_TYPES,
    tool: "pvc",
    frame,
    accepts: ACCEPTS,
  });
  const { adjustments, front, back, set } = useSides();

  const placement = useMemo(
    () => computePlacement({ printer, alignment, border, bleed: BLEED }),
    [printer, alignment, border],
  );
  const hasCard = Boolean(front || back);

  function storePreference() {
    if (savePreference(preference)) toast.success("Saved as this counter's default printer.");
    else toast.error("Couldn't save the preference in this browser.");
  }

  /**
   * Prints on the printer's own paper, rather than letting the dialog fall back to A4.
   * A sheet takes both sides at once, to be cut from the one sheet; a card printer takes a page each.
   */
  async function printCard() {
    const sides = [front, back].filter((side): side is Side => side !== null);
    const jpegs = await Promise.all(sides.map((side) => rasterToJpeg(applyAdjustments(side.card, adjustments))));
    const { slots, sideBySide, pageWidth, pageHeight } = placement;
    const pages = sideBySide
      ? [jpegs.map((blob, index) => ({ blob, ...slots[index].image }))]
      : jpegs.map((blob) => [{ blob, ...slots[0].image }]);
    await printPagesAtSize(pages, { width: pageWidth, height: pageHeight });
  }

  async function run(task: () => Promise<void>, failure: string) {
    setExporting(true);
    try {
      await task();
    } catch {
      toast.error(failure);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <ToolHeader tool={tool} step={hasCard ? 1 : 0} />

      <section aria-label="Source" className="flex flex-wrap items-end gap-x-4 gap-y-3 rounded-xl border border-border bg-surface p-4">
        {sourceFields}
        {previewButton}
        <div className="ml-auto flex items-center">{fileCropButton}</div>
      </section>

      {panels}

      <section aria-label="Print" className="sticky bottom-3 z-20 flex flex-wrap items-end gap-3 glass rounded-xl border border-border p-4 shadow-lg">
        <Field label="Printer" htmlFor="printer">
          <select
            id="printer"
            value={printer}
            onChange={(event) => setPreference({ ...preference, printer: event.target.value as Printer })}
            className={cn(controlClass, "w-48")}
          >
            {PRINTERS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Alignment" htmlFor="alignment">
          <select
            id="alignment"
            value={alignment}
            disabled={printsOneCard(printer)}
            onChange={(event) => setPreference({ ...preference, alignment: event.target.value as Alignment })}
            className={cn(controlClass, "w-32 disabled:opacity-50")}
          >
            {ALIGNMENTS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="w-24">
          <NumberField label="Border (mm)" value={border} min={0} max={8} onChange={setBorder} />
        </div>
        <div className="w-24">
          <NumberField
            label="Brightness"
            value={adjustments.brightness + NEUTRAL_LEVEL}
            min={0}
            max={200}
            onChange={(level) => set({ adjustments: { ...adjustments, brightness: level - NEUTRAL_LEVEL } })}
          />
        </div>
        <div className="w-24">
          <NumberField
            label="Contrast"
            value={adjustments.contrast + NEUTRAL_LEVEL}
            min={0}
            max={200}
            onChange={(level) => set({ adjustments: { ...adjustments, contrast: level - NEUTRAL_LEVEL } })}
          />
        </div>

        <Button disabled={!hasCard || exporting} onClick={() => void run(printCard, "Couldn't start printing. Try adding the card again.")}>
          <PrinterIcon aria-hidden="true" />
          Print PVC
        </Button>
        <div className="ml-auto flex items-center gap-2 self-center">
          <p role="status" className="text-xs text-muted-foreground">
            Print at 100%, no scaling.
          </p>
          <Button variant="secondary" size="icon" aria-label="Printer settings" onClick={() => setSettingsOpen(true)}>
            <Settings aria-hidden="true" />
          </Button>
        </div>
      </section>

      {dialogs}

      <PrinterSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        preference={preference}
        onPreferenceChange={setPreference}
        onSave={storePreference}
      />
    </div>
  );
}
