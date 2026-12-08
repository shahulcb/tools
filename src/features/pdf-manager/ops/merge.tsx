"use client";

import { Play } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PdfCancelledError } from "@/lib/pdf/render";
import { Dropzone } from "@/components/tool/dropzone";
import { Button } from "@/components/ui/button";
import type { OutputFile } from "@/lib/download";
import { mergeSources } from "@/lib/pdf/edit";
import { OptionGroup, Panel, pdfOutput, Result, usePasswordPrompt, useQueue, useTask } from "../shared";
import { useSizeLimit } from "../size-limit";
import { loadSource, SourceList, type Source } from "../source-list";

export function MergeOperation() {
  const [sources, setSources] = useState<Source[]>([]);
  const [imageSize, setImageSize] = useState<"a4" | "image">("a4");
  const [result, setResult] = useState<{ files: OutputFile[]; summary: string } | null>(null);
  const limit = useSizeLimit();
  const task = useTask();
  const password = usePasswordPrompt();
  const enqueue = useQueue();

  async function add(files: File[]) {
    setResult(null);
    await task.run("Reading files…", async (progress) => {
      const loaded: Source[] = [];
      for (const [index, file] of files.entries()) {
        progress(index / files.length, `Reading ${file.name}…`);
        try {
          loaded.push(await loadSource(file, password.askPassword));
        } catch (error) {
          if (files.length === 1) throw error;
          // With several files, keep the rest and say which one was left out.
          if (!(error instanceof PdfCancelledError)) toast.error(`Couldn't read ${file.name}, so it was left out.`);
        }
      }
      setSources((previous) => [...previous, ...loaded]);
    });
  }

  async function merge() {
    await task.run("Merging…", async (progress) => {
      const merged = await mergeSources(
        sources.map((source) =>
          source.kind === "pdf"
            ? { kind: "pdf" as const, bytes: source.bytes! }
            : { kind: "image" as const, canvas: source.canvas!, lossless: source.lossless },
        ),
        { pageSize: imageSize, orientation: "auto", marginMm: imageSize === "a4" ? 10 : 0, quality: 0.92 },
        (done) => progress(done / sources.length),
      );
      const pages = sources.reduce((sum, source) => sum + source.pageCount, 0);
      const fitted = await limit.fit(merged, progress);
      setResult({ files: [pdfOutput("merged.pdf", fitted.bytes)], summary: `${pages} pages. ${fitted.note}`.trim() });
    });
  }

  const canMerge = sources.length >= 2 || sources.some((source) => source.kind === "image");

  return (
    <div className="flex flex-col gap-4">
      <Dropzone accepts={["pdf", "jpeg", "png", "webp"]} multiple onFiles={(files) => void enqueue(() => add(files))} />
      {sources.length > 0 && <SourceList sources={sources} onChange={(next) => { setSources(next); setResult(null); }} />}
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
        {limit.node}
      </Panel>
      {task.progress}
      {result ? (
        <Result files={result.files} zipName="merged.zip" summary={result.summary} onReset={() => { setSources([]); setResult(null); }} />
      ) : (
        <Button className="self-start" disabled={!canMerge || task.busy} onClick={() => void merge()}>
          <Play aria-hidden="true" />
          Merge files
        </Button>
      )}
      {!canMerge && sources.length === 1 && <p className="text-xs text-muted-foreground">Add at least one more file to merge.</p>}
      {password.dialog}
    </div>
  );
}
