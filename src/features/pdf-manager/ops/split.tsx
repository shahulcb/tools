"use client";

import { Play } from "lucide-react";
import { useMemo, useState } from "react";
import { controlClass, Field } from "@/components/tool/controls";
import { Dropzone } from "@/components/tool/dropzone";
import { Button } from "@/components/ui/button";
import { baseName, type OutputFile } from "@/lib/download";
import { splitPdf } from "@/lib/pdf/edit";
import { formatRanges, parseRanges } from "@/lib/pdf/ranges";
import { initialPages, PageGrid } from "../page-grid";
import { PdfSummary } from "../pdf-summary";
import { OptionGroup, Panel, pdfOutput, Result } from "../shared";
import { useSizeLimit } from "../size-limit";
import { useSinglePdf } from "../use-single-pdf";

type Mode = "chosen" | "ranges" | "everyN" | "each";

export function SplitOperation() {
  const { pdf, thumbnails, load, reset, task, passwordDialog } = useSinglePdf();
  const [mode, setMode] = useState<Mode>("chosen");
  const [ranges, setRanges] = useState("");
  const [everyN, setEveryN] = useState("2");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<{ files: OutputFile[]; note: string } | null>(null);
  const limit = useSizeLimit();
  const pages = useMemo(() => initialPages(pdf?.pageCount ?? 0), [pdf]);

  const clickedText = formatRanges([...selected].map((key) => Number(key.slice(1))));
  const chunk = Math.max(1, Math.round(Number(everyN) || 0));

  /** The page groups each output file is built from. */
  function groupsFor(pageCount: number): number[][] {
    if (mode === "each") return pages.map((page) => [page.source]);
    if (mode === "everyN") {
      const all = Array.from({ length: pageCount }, (_, index) => index);
      const out: number[][] = [];
      for (let i = 0; i < all.length; i += chunk) out.push(all.slice(i, i + chunk));
      return out;
    }
    if (mode === "ranges") return parseRanges(ranges, pageCount);
    // One PDF holding the pages typed in the box, or the ones clicked when it's empty.
    return [parseRanges(ranges.trim() === "" ? clickedText : ranges, pageCount).flat()];
  }

  async function split() {
    if (!pdf) return;
    await task.run("Splitting…", async (progress) => {
      const name = baseName(pdf.file.name);
      const groups = groupsFor(pdf.pageCount);
      const outputs = await splitPdf(pdf.bytes, groups);
      const notes: string[] = [];
      const files: OutputFile[] = [];
      for (const [index, bytes] of outputs.entries()) {
        const group = groups[index];
        const label = group.length === 1 ? `page-${group[0] + 1}` : `pages-${group[0] + 1}-${group[group.length - 1] + 1}`;
        const fitted = await limit.fit(bytes, progress);
        if (fitted.note) notes.push(fitted.note);
        files.push(pdfOutput(mode === "chosen" ? `${name}-selected.pdf` : `${name}-${label}.pdf`, fitted.bytes));
      }
      setResult({ files, note: notes[0] ?? "" });
    });
  }

  function clear() {
    reset();
    setResult(null);
    setSelected(new Set());
    setRanges("");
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

  const ready =
    mode === "each"
      ? pdf.pageCount > 1
      : mode === "everyN"
        ? chunk >= 1 && pdf.pageCount > 0
        : mode === "ranges"
          ? ranges.trim() !== ""
          : ranges.trim() !== "" || selected.size > 0;

  return (
    <div className="flex flex-col gap-4">
      <PdfSummary pdf={pdf} onRemove={clear} />
      <Panel>
        <OptionGroup
          label="How to split"
          value={mode}
          onChange={(value) => { setMode(value); setResult(null); }}
          options={[
            { value: "chosen", label: "One PDF with the pages I choose" },
            { value: "ranges", label: "A separate PDF for each range" },
            { value: "everyN", label: "Every N pages" },
            { value: "each", label: "Every page separately" },
          ]}
        />
        {(mode === "chosen" || mode === "ranges") && (
          <Field label="Pages / ranges" htmlFor="ranges">
            <input
              id="ranges"
              value={ranges}
              placeholder="e.g. 1-3, 5, 8-10"
              onChange={(event) => { setRanges(event.target.value); setResult(null); }}
              className={controlClass}
            />
          </Field>
        )}
        {mode === "chosen" && (
          <p className="-mt-2 text-xs text-muted-foreground">
            Use commas for several ranges. Leave empty to use the pages you clicked above.
            {selected.size > 0 && ranges.trim() === "" && ` Clicked: ${clickedText}.`}
          </p>
        )}
        {mode === "ranges" && (
          <p className="-mt-2 text-xs text-muted-foreground">
            Use commas for several ranges. This PDF has {pdf.pageCount} pages.
          </p>
        )}
        {mode === "everyN" && (
          <Field label="Pages in each part" htmlFor="every-n">
            <input
              id="every-n"
              type="text"
              inputMode="numeric"
              value={everyN}
              onChange={(event) => { setEveryN(event.target.value.replace(/\D/g, "")); setResult(null); }}
              className={controlClass}
            />
          </Field>
        )}
        {limit.node}
      </Panel>
      <PageGrid
        pages={pages}
        thumbnails={thumbnails}
        selected={mode === "chosen" ? selected : undefined}
        onToggle={
          mode === "chosen"
            ? (key) => {
                setResult(null);
                setSelected((previous) => {
                  const next = new Set(previous);
                  if (next.has(key)) next.delete(key);
                  else next.add(key);
                  return next;
                });
              }
            : undefined
        }
      />
      {task.progress}
      {result ? (
        <Result files={result.files} zipName={`${baseName(pdf.file.name)}-split.zip`} summary={result.note} onReset={clear} />
      ) : (
        <Button className="self-start" disabled={!ready || task.busy} onClick={() => void split()}>
          <Play aria-hidden="true" />
          Split PDF
        </Button>
      )}
      {passwordDialog}
    </div>
  );
}
