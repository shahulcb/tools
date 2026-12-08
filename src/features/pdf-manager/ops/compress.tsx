"use client";

import { HardDrive, Play } from "lucide-react";
import { useState } from "react";
import { Slider } from "@/components/tool/controls";
import { Dropzone } from "@/components/tool/dropzone";
import { Button } from "@/components/ui/button";
import { baseName, type OutputFile } from "@/lib/download";
import { compressPdf, compressToLimit, levelFromStrength } from "@/lib/pdf/compress";
import { formatBytes } from "@/lib/utils";
import { PdfSummary } from "../pdf-summary";
import { Panel, pdfOutput, Result } from "../shared";
import { SizeLimitFields } from "../size-limit";
import { useSinglePdf } from "../use-single-pdf";

export function CompressOperation() {
  const { pdf, load, reset, task, passwordDialog } = useSinglePdf();
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState<"KB" | "MB">("KB");
  const [strength, setStrength] = useState(60);
  const [preserveText, setPreserveText] = useState(true);
  const [result, setResult] = useState<{ files: OutputFile[]; before: number; after: number; note: string } | null>(null);

  const parsed = Number(amount);
  const maxBytes =
    amount.trim() !== "" && Number.isFinite(parsed) && parsed > 0
      ? Math.round(parsed * (unit === "MB" ? 1024 * 1024 : 1024))
      : null;

  async function compress() {
    if (!pdf) return;
    await task.run("Compressing…", async (progress) => {
      const name = `${baseName(pdf.file.name)}-compressed.pdf`;
      if (maxBytes !== null) {
        const fitted = await compressToLimit(pdf.bytes, maxBytes, { preserveText }, (step, total) => progress(step / total));
        const note = fitted.fits
          ? fitted.rasterised
            ? "To fit, pages were turned into pictures, so text can't be selected."
            : `Fits under the ${formatBytes(maxBytes)} limit.`
          : `Couldn't get under ${formatBytes(maxBytes)}. This is the smallest version.`;
        setResult({ files: [pdfOutput(name, fitted.bytes)], before: pdf.file.size, after: fitted.bytes.length, note });
        return;
      }
      const bytes = await compressPdf(pdf.bytes, levelFromStrength(strength, preserveText), (fraction) => progress(fraction));
      setResult({ files: [pdfOutput(name, bytes)], before: pdf.file.size, after: bytes.length, note: "" });
    });
  }

  function clear() {
    reset();
    setResult(null);
  }

  if (!pdf) {
    return (
      <div className="flex flex-col gap-4">
        <Dropzone accepts={["pdf"]} multiple={false} onFiles={([file]) => void load(file)} />
        {task.progress}
        {passwordDialog}
      </div>
    );
  }

  const saved = result ? 1 - result.after / result.before : 0;

  return (
    <div className="flex flex-col gap-4">
      <PdfSummary pdf={pdf} onRemove={clear} />
      <Panel>
        <p className="flex items-center gap-2 text-sm font-medium">
          <HardDrive className="size-4 text-muted-foreground" aria-hidden="true" />
          Compression settings
        </p>
        <SizeLimitFields
          amount={amount}
          unit={unit}
          preserveText={preserveText}
          onAmount={(value) => { setAmount(value); setResult(null); }}
          onUnit={setUnit}
          onPreserveText={(value) => { setPreserveText(value); setResult(null); }}
        />
        <div className="border-t border-border pt-3">
          <Slider
            label="Compression level (used when no maximum size is set)"
            value={strength}
            min={0}
            max={100}
            unit="%"
            disabled={maxBytes !== null}
            onChange={(value) => { setStrength(value); setResult(null); }}
          />
          <p className="mt-1 text-xs text-muted-foreground">Higher = smaller file, lower quality.</p>
        </div>
      </Panel>
      {task.progress}
      {result ? (
        <Result
          files={result.files}
          zipName="compressed.zip"
          onReset={clear}
          summary={
            saved > 0.01 ? (
              <span>
                {formatBytes(result.before)} → <strong className="text-foreground">{formatBytes(result.after)}</strong>, {Math.round(saved * 100)}% smaller. {result.note}
              </span>
            ) : (
              `This PDF is already compact, so it couldn't be made much smaller. ${result.note || "Try a stronger setting."}`
            )
          }
        />
      ) : (
        <Button className="self-start" disabled={task.busy} onClick={() => void compress()}>
          <Play aria-hidden="true" />
          Compress
        </Button>
      )}
      {passwordDialog}
    </div>
  );
}
