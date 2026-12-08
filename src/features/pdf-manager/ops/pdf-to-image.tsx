"use client";

import { HardDrive, Play } from "lucide-react";
import { useState } from "react";
import { Check, controlClass, Field } from "@/components/tool/controls";
import { Dropzone } from "@/components/tool/dropzone";
import { Button } from "@/components/ui/button";
import { baseName, type OutputFile } from "@/lib/download";
import { parseRanges } from "@/lib/pdf/ranges";
import { pagesToImages, type ImageFormat } from "@/lib/pdf/to-images";
import { PdfSummary } from "../pdf-summary";
import { OptionGroup, Panel, Result } from "../shared";
import { useSinglePdf } from "../use-single-pdf";

const RESOLUTIONS: { dpi: number; label: string }[] = [
  { dpi: 72, label: "72 DPI - screen" },
  { dpi: 100, label: "100 DPI - small files" },
  { dpi: 150, label: "150 DPI - good" },
  { dpi: 200, label: "200 DPI - sharp" },
  { dpi: 300, label: "300 DPI - printing" },
];

export function PdfToImageOperation() {
  const { pdf, load, reset, task, passwordDialog } = useSinglePdf();
  const [format, setFormat] = useState<ImageFormat>("jpeg");
  const [dpi, setDpi] = useState("150");
  const [pagesText, setPagesText] = useState("");
  const [limitOn, setLimitOn] = useState(false);
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState<"KB" | "MB">("KB");
  const [result, setResult] = useState<OutputFile[] | null>(null);

  const parsed = Number(amount);
  const maxBytes =
    limitOn && amount.trim() !== "" && Number.isFinite(parsed) && parsed > 0
      ? Math.round(parsed * (unit === "MB" ? 1024 * 1024 : 1024))
      : null;
  // A size limit means re-encoding as JPEG, since PNG has no quality dial.
  const effectiveFormat: ImageFormat = maxBytes ? "jpeg" : format;

  async function convert() {
    if (!pdf) return;
    await task.run("Saving pages as images…", async (progress) => {
      const text = pagesText.trim();
      const pages =
        text === "" || text.toLowerCase() === "all"
          ? Array.from({ length: pdf.pageCount }, (_, i) => i)
          : [...new Set(parseRanges(text, pdf.pageCount).flat())];
      const images = await pagesToImages(pdf.renderer, pages, effectiveFormat, Number(dpi), (done) => progress(done / pages.length), maxBytes);
      const extension = effectiveFormat === "png" ? "png" : "jpg";
      const name = baseName(pdf.file.name);
      setResult(
        images.map((bytes, index) => ({
          name: `${name}-page-${pages[index] + 1}.${extension}`,
          bytes,
          type: effectiveFormat === "png" ? "image/png" : "image/jpeg",
        })),
      );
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

  return (
    <div className="flex flex-col gap-4">
      <PdfSummary pdf={pdf} onRemove={clear} />
      <Panel>
        <div className="grid gap-4 sm:grid-cols-3">
          <OptionGroup
            label="Image format"
            value={format}
            onChange={(value) => { setFormat(value); setResult(null); }}
            options={[{ value: "jpeg", label: "JPG" }, { value: "png", label: "PNG" }]}
          />
          <Field label="Quality (resolution)" htmlFor="image-dpi">
            <select id="image-dpi" value={dpi} onChange={(event) => { setDpi(event.target.value); setResult(null); }} className={controlClass}>
              {RESOLUTIONS.map((option) => (
                <option key={option.dpi} value={option.dpi}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Pages" htmlFor="image-pages">
            <input
              id="image-pages"
              value={pagesText}
              placeholder="all (or e.g. 1-3, 5)"
              onChange={(event) => { setPagesText(event.target.value); setResult(null); }}
              className={controlClass}
            />
          </Field>
        </div>

        <div className="flex flex-col gap-3 rounded-xl border border-border bg-subtle/50 p-3">
          <p className="flex items-center gap-2 text-sm font-medium">
            <HardDrive className="size-4 text-muted-foreground" aria-hidden="true" />
            Image size limit
          </p>
          <Check label="Limit the size of each image" checked={limitOn} onChange={(value) => { setLimitOn(value); setResult(null); }} />
          <p className="-mt-2 text-xs text-muted-foreground">Each picture is saved as JPG and compressed until it fits.</p>
          {limitOn && (
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Maximum size" htmlFor="image-limit">
                <input
                  id="image-limit"
                  type="text"
                  inputMode="decimal"
                  placeholder="e.g. 200"
                  value={amount}
                  onChange={(event) => { setAmount(event.target.value.replace(/[^\d.]/g, "")); setResult(null); }}
                  className={`${controlClass} w-28`}
                />
              </Field>
              <select aria-label="Image size unit" value={unit} onChange={(event) => setUnit(event.target.value as "KB" | "MB")} className={controlClass}>
                <option value="KB">KB</option>
                <option value="MB">MB</option>
              </select>
            </div>
          )}
        </div>
      </Panel>
      {task.progress}
      {result ? (
        <Result files={result} zipName={`${baseName(pdf.file.name)}-images.zip`} onReset={clear} />
      ) : (
        <Button className="self-start" disabled={task.busy} onClick={() => void convert()}>
          <Play aria-hidden="true" />
          Convert to images
        </Button>
      )}
      {passwordDialog}
    </div>
  );
}
