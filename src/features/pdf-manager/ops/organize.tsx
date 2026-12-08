"use client";

import { FilePlus2, Plus, RotateCcw, RotateCw, Save, Trash2, Undo2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Dropzone, useFileIntake } from "@/components/tool/dropzone";
import { Button } from "@/components/ui/button";
import { baseName, type OutputFile } from "@/lib/download";
import type { FileKind } from "@/lib/files/validate";
import { detectKind } from "@/lib/files/validate";
import { imageFileToCanvas } from "@/lib/image/canvas";
import { blankPagePdf, mergeSources, organizePdf, type MergeSource } from "@/lib/pdf/edit";
import { initialPages, PageGrid, type GridPage } from "../page-grid";
import { PdfSummary } from "../pdf-summary";
import { OptionGroup, Panel, pdfOutput, Result, useQueue } from "../shared";
import { useSizeLimit } from "../size-limit";
import { useSinglePdf } from "../use-single-pdf";

const ACCEPTS: FileKind[] = ["pdf", "jpeg", "png", "webp"];

export function OrganizeOperation() {
  const { pdf, thumbnails, load, reset, task, passwordDialog } = useSinglePdf();
  const [pages, setPages] = useState<GridPage[]>([]);
  const [imageSize, setImageSize] = useState<"a4" | "image">("a4");
  const [result, setResult] = useState<OutputFile[] | null>(null);
  const limit = useSizeLimit();
  const enqueue = useQueue();

  // Pages reset whenever a different document arrives, including after adding more files.
  const [loadedFor, setLoadedFor] = useState<typeof pdf>(null);
  if (pdf !== loadedFor) {
    setLoadedFor(pdf);
    setPages(initialPages(pdf?.pageCount ?? 0));
    setResult(null);
  }

  /** Turns whatever was dropped into PDF bytes, so images and PDFs can be mixed freely. */
  async function toSources(files: File[]): Promise<MergeSource[]> {
    const sources: MergeSource[] = [];
    for (const file of files) {
      try {
        const kind = detectKind(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
        if (kind === "pdf") sources.push({ kind: "pdf", bytes: new Uint8Array(await file.arrayBuffer()) });
        else sources.push({ kind: "image", canvas: await imageFileToCanvas(file), lossless: kind === "png" });
      } catch {
        toast.error(`Couldn't read ${file.name}, so it was left out.`);
      }
    }
    return sources;
  }

  /** Replaces the working document. The page order on screen is applied first, so edits aren't lost. */
  async function rebuild(extra: MergeSource[], name: string) {
    const current: MergeSource[] = pdf
      ? [{ kind: "pdf", bytes: await organizePdf(pdf.bytes, pages.map((page) => ({ source: page.source, rotation: page.rotation }))) }]
      : [];
    const bytes = await mergeSources([...current, ...extra], {
      pageSize: imageSize,
      orientation: "auto",
      marginMm: imageSize === "a4" ? 10 : 0,
      quality: 0.92,
    });
    await load(new File([bytes.slice().buffer as ArrayBuffer], name, { type: "application/pdf" }));
  }

  async function add(files: File[]) {
    await task.run("Reading files…", async () => {
      const sources = await toSources(files);
      if (sources.length === 0) return;
      await rebuild(sources, pdf?.file.name ?? files[0].name);
    });
  }

  async function addBlank() {
    if (!pdf) return;
    await task.run("Adding a blank page…", async () => {
      // A blank page matches the last page, so it prints on the same paper.
      const last = await pdf.renderer.pageSize(pdf.pageCount - 1).catch(() => ({ width: 595.28, height: 841.89 }));
      await rebuild([{ kind: "pdf", bytes: await blankPagePdf(last.width, last.height) }], pdf.file.name);
    });
  }

  async function save() {
    if (!pdf) return;
    await task.run("Saving…", async (progress) => {
      const bytes = await organizePdf(pdf.bytes, pages.map((page) => ({ source: page.source, rotation: page.rotation })));
      const fitted = await limit.fit(bytes, progress);
      setResult([pdfOutput(`${baseName(pdf.file.name)}-organized.pdf`, fitted.bytes)]);
    });
  }

  function change(next: GridPage[]) {
    setPages(next);
    setResult(null);
  }

  const toolbarIntake = useFileIntake({ accepts: ACCEPTS, multiple: true, onFiles: (files) => void enqueue(() => add(files)) });

  if (!pdf) {
    return (
      <div className="flex flex-col gap-4">
        <Dropzone accepts={ACCEPTS} multiple onFiles={(files) => void enqueue(() => add(files))} />
        <Panel>
          <OptionGroup
            label="Images become pages of size"
            value={imageSize}
            onChange={setImageSize}
            options={[
              { value: "a4", label: "A4 (fit the picture)" },
              { value: "image", label: "Same size as the picture" },
            ]}
          />
        </Panel>
        {task.progress}
        {passwordDialog}
      </div>
    );
  }

  const changed = pages.length !== pdf.pageCount || pages.some((page, index) => page.source !== index || page.rotation % 360 !== 0);

  return (
    <div className="flex flex-col gap-4">
      <PdfSummary pdf={pdf} onRemove={reset} />
      <div className="flex flex-wrap items-center gap-2">
        <input {...toolbarIntake.inputProps} aria-label="Add more PDFs or images" />
        <Button variant="secondary" asChild>
          <label htmlFor={toolbarIntake.inputId} className="cursor-pointer">
            <Plus aria-hidden="true" />
            Add PDFs / images
          </label>
        </Button>
        <Button variant="secondary" disabled={task.busy} onClick={() => void addBlank()}>
          <FilePlus2 aria-hidden="true" />
          Add blank page
        </Button>
        <Button variant="secondary" onClick={() => change(pages.map((page) => ({ ...page, rotation: page.rotation - 90 })))}>
          <RotateCcw aria-hidden="true" />
          Rotate all left
        </Button>
        <Button variant="secondary" onClick={() => change(pages.map((page) => ({ ...page, rotation: page.rotation + 90 })))}>
          <RotateCw aria-hidden="true" />
          Rotate all right
        </Button>
        <Button variant="ghost" disabled={!changed} onClick={() => change(initialPages(pdf.pageCount))}>
          <Undo2 aria-hidden="true" />
          Undo all changes
        </Button>
        <Button variant="ghost" className="text-danger hover:bg-danger/10 hover:text-danger" onClick={reset}>
          <Trash2 aria-hidden="true" />
          Start over
        </Button>
        <span className="ml-auto text-sm text-muted-foreground" role="status">
          {pages.length} of {pdf.pageCount} pages kept
        </span>
      </div>
      <PageGrid pages={pages} thumbnails={thumbnails} onChange={change} />
      <Panel>
        <OptionGroup
          label="Images become pages of size"
          value={imageSize}
          onChange={setImageSize}
          options={[
            { value: "a4", label: "A4 (fit the picture)" },
            { value: "image", label: "Same size as the picture" },
          ]}
        />
        <p className="-mt-2 text-xs text-muted-foreground">Applies to images added from here on.</p>
        {limit.node}
      </Panel>
      {task.progress}
      {result ? (
        <Result files={result} zipName="organized.zip" onReset={reset} />
      ) : (
        <Button className="self-start" disabled={task.busy} onClick={() => void save()}>
          <Save aria-hidden="true" />
          Save PDF
        </Button>
      )}
      {passwordDialog}
    </div>
  );
}
