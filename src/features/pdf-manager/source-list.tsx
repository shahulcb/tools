"use client";

import { Reorder, useDragControls } from "framer-motion";
import { ArrowDown, ArrowUp, FileText, GripVertical, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { imageFileToCanvas } from "@/lib/image/canvas";
import { detectKind } from "@/lib/files/validate";
import { openPdf } from "@/lib/pdf/open";
import { PdfRenderer, type AskPassword } from "@/lib/pdf/render";
import { formatBytes } from "@/lib/utils";

export interface Source {
  id: string;
  name: string;
  size: number;
  thumbnail: string | null;
  kind: "pdf" | "image";
  pageCount: number;
  bytes?: Uint8Array;
  canvas?: HTMLCanvasElement;
  /** PNG images stay lossless when added to the PDF. */
  lossless: boolean;
}

const THUMB_WIDTH = 96;

function thumbnailOf(canvas: HTMLCanvasElement): string {
  const scale = THUMB_WIDTH / canvas.width;
  const small = document.createElement("canvas");
  small.width = THUMB_WIDTH;
  small.height = Math.max(1, Math.round(canvas.height * scale));
  small.getContext("2d")?.drawImage(canvas, 0, 0, small.width, small.height);
  return small.toDataURL("image/jpeg", 0.75);
}

/** Opens PDFs (asking for passwords) and images, ready for merging. */
export async function loadSource(file: File, askPassword: AskPassword): Promise<Source> {
  const kind = detectKind(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  const base = { id: crypto.randomUUID(), name: file.name, size: file.size };
  if (kind === "pdf") {
    const opened = await openPdf(file, askPassword);
    let thumbnail: string | null = null;
    let renderer: PdfRenderer | null = null;
    try {
      renderer = await PdfRenderer.open(opened.bytes);
      thumbnail = thumbnailOf(await renderer.render(0, { width: THUMB_WIDTH * 2 }));
    } catch {
      // The preview is only a convenience. The file still merges without it.
    } finally {
      await renderer?.destroy();
    }
    return { ...base, kind: "pdf", pageCount: opened.pageCount, bytes: opened.bytes, thumbnail, lossless: false };
  }
  const canvas = await imageFileToCanvas(file);
  return { ...base, kind: "image", pageCount: 1, canvas, thumbnail: thumbnailOf(canvas), lossless: kind === "png" };
}

function SourceItem({
  source,
  index,
  count,
  onMove,
  onRemove,
}: {
  source: Source;
  index: number;
  count: number;
  onMove: (from: number, to: number) => void;
  onRemove: () => void;
}) {
  const controls = useDragControls();
  return (
    <Reorder.Item
      value={source}
      dragListener={false}
      dragControls={controls}
      className="flex items-center gap-3 rounded-lg border border-border bg-background p-2 text-sm"
    >
      <button
        type="button"
        aria-label={`Drag to move ${source.name}`}
        onPointerDown={(event) => controls.start(event)}
        className="flex h-10 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground hover:bg-subtle active:cursor-grabbing"
      >
        <GripVertical className="size-4" aria-hidden="true" />
      </button>
      <span className="w-5 shrink-0 text-center text-xs tabular-nums text-muted-foreground">{index + 1}</span>
      {source.thumbnail ? (
        // eslint-disable-next-line @next/next/no-img-element -- Local data URL, not optimisable.
        <img src={source.thumbnail} alt="" className="h-12 w-10 shrink-0 rounded border border-border bg-white object-contain" />
      ) : (
        <FileText className="size-10 shrink-0 text-muted-foreground" aria-hidden="true" />
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{source.name}</span>
        <span className="text-xs text-muted-foreground">
          {source.kind === "pdf" ? `${source.pageCount} ${source.pageCount === 1 ? "page" : "pages"}` : "Image"} · {formatBytes(source.size)}
        </span>
      </span>
      <Button variant="ghost" size="icon" className="size-8" disabled={index === 0} aria-label={`Move ${source.name} up`} onClick={() => onMove(index, index - 1)}>
        <ArrowUp aria-hidden="true" />
      </Button>
      <Button variant="ghost" size="icon" className="size-8" disabled={index === count - 1} aria-label={`Move ${source.name} down`} onClick={() => onMove(index, index + 1)}>
        <ArrowDown aria-hidden="true" />
      </Button>
      <Button variant="ghost" size="icon" className="size-8" aria-label={`Remove ${source.name}`} onClick={onRemove}>
        <X aria-hidden="true" />
      </Button>
    </Reorder.Item>
  );
}

export function SourceList({ sources, onChange }: { sources: Source[]; onChange: (sources: Source[]) => void }) {
  function move(from: number, to: number) {
    const next = [...sources];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
  }
  return (
    <Reorder.Group axis="y" values={sources} onReorder={onChange} aria-label="Files in order" className="flex flex-col gap-2">
      {sources.map((source, index) => (
        <SourceItem
          key={source.id}
          source={source}
          index={index}
          count={sources.length}
          onMove={move}
          onRemove={() => onChange(sources.filter((item) => item.id !== source.id))}
        />
      ))}
    </Reorder.Group>
  );
}
