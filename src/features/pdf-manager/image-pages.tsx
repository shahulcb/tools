"use client";

import { ChevronLeft, ChevronRight, Plus, RotateCcw, RotateCw, X } from "lucide-react";
import { useCallback, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent } from "react";
import { useFileIntake } from "@/components/tool/dropzone";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import type { FileKind } from "@/lib/files/validate";
import { cn } from "@/lib/utils";
import { clampCrop, dragCrop, FULL_CROP, isFullCrop, renderEdit, turn, turnCrop, type CropHandle, type CropRect, type PageEdit } from "./page-edit";

export interface ImagePage {
  id: string;
  name: string;
  /** The picture as added. Edits are always made from this, so they can be undone. */
  original: HTMLCanvasElement;
  edit: PageEdit;
  /** The original with the edit applied. */
  canvas: HTMLCanvasElement;
  thumbnail: string;
  lossless: boolean;
}

const THUMB_WIDTH = 240;
const PREVIEW_MAX = 1000;
const KEY_STEP = 0.01;

export function thumbnailOf(canvas: HTMLCanvasElement): string {
  const scale = Math.min(1, THUMB_WIDTH / canvas.width);
  const small = document.createElement("canvas");
  small.width = Math.max(1, Math.round(canvas.width * scale));
  small.height = Math.max(1, Math.round(canvas.height * scale));
  const context = small.getContext("2d");
  if (context) {
    context.fillStyle = "#fff";
    context.fillRect(0, 0, small.width, small.height);
    context.drawImage(canvas, 0, 0, small.width, small.height);
  }
  return small.toDataURL("image/jpeg", 0.8);
}

export function makePage(name: string, original: HTMLCanvasElement, lossless: boolean): ImagePage {
  return { id: crypto.randomUUID(), name, original, edit: { rotation: 0, crop: null }, canvas: original, thumbnail: thumbnailOf(original), lossless };
}

export function withEdit(page: ImagePage, edit: PageEdit): ImagePage {
  const plain = edit.rotation === 0 && isFullCrop(edit.crop);
  const canvas = plain ? page.original : renderEdit(page.original, edit);
  return { ...page, edit: plain ? { rotation: 0, crop: null } : edit, canvas, thumbnail: thumbnailOf(canvas) };
}

interface PageGridProps {
  pages: ImagePage[];
  accepts: FileKind[];
  onChange: (pages: ImagePage[]) => void;
  onEdit: (index: number) => void;
  onFiles: (files: File[]) => void;
}

/** Thumbnails in page order. Drag to reorder, or use the arrow buttons. Click one to crop or rotate it. */
export function PageGrid({ pages, accepts, onChange, onEdit, onFiles }: PageGridProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const { inputId, dragging, dragProps, inputProps } = useFileIntake({ accepts, multiple: true, onFiles });

  function move(from: number, to: number) {
    if (to < 0 || to >= pages.length || from === to) return;
    const next = [...pages];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
  }

  const isReorder = (event: DragEvent) => dragIndex !== null && !event.dataTransfer.types.includes("Files");

  return (
    <ol aria-label="Pages in order" className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-4">
      {pages.map((page, index) => (
        <li
          key={page.id}
          draggable
          onDragStart={(event) => {
            setDragIndex(index);
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", page.id);
          }}
          onDragOver={(event) => {
            if (!isReorder(event)) return;
            event.preventDefault();
            setOverIndex(index);
          }}
          onDrop={(event) => {
            if (!isReorder(event)) return;
            event.preventDefault();
            move(dragIndex!, index);
            setDragIndex(null);
            setOverIndex(null);
          }}
          onDragEnd={() => {
            setDragIndex(null);
            setOverIndex(null);
          }}
          className={cn(
            "group relative flex aspect-[3/4] cursor-grab flex-col overflow-hidden rounded-xl border bg-white shadow-sm transition active:cursor-grabbing",
            dragIndex === index ? "opacity-40" : "",
            overIndex === index && dragIndex !== index ? "border-accent-strong ring-2 ring-accent-strong" : "border-border",
          )}
        >
          <button
            type="button"
            onClick={() => onEdit(index)}
            aria-label={`Page ${index + 1}, ${page.name}. Crop or rotate.`}
            className="flex flex-1 items-center justify-center p-2 outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-accent-strong"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- Local data URL, not optimisable. */}
            <img src={page.thumbnail} alt="" draggable={false} className="max-h-full max-w-full object-contain" />
          </button>
          <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-black/75 px-2 py-0.5 text-xs font-semibold text-white">
            Page {index + 1}
          </span>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove page ${index + 1}`}
            onClick={() => onChange(pages.filter((item) => item.id !== page.id))}
            className="absolute right-2 top-2 size-7 rounded-full bg-black/70 text-white hover:bg-black hover:text-white"
          >
            <X aria-hidden="true" />
          </Button>
          <div className="flex items-center justify-between gap-1 border-t border-border bg-surface px-1 py-1">
            <Button variant="ghost" size="icon" className="size-7" disabled={index === 0} aria-label={`Move page ${index + 1} earlier`} onClick={() => move(index, index - 1)}>
              <ChevronLeft aria-hidden="true" />
            </Button>
            <span className="min-w-0 truncate text-[11px] text-muted-foreground" title={page.name}>
              {page.name}
            </span>
            <Button variant="ghost" size="icon" className="size-7" disabled={index === pages.length - 1} aria-label={`Move page ${index + 1} later`} onClick={() => move(index, index + 1)}>
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
        </li>
      ))}
      <li className="aspect-[3/4]">
        <input {...inputProps} aria-label="Add more images" />
        <label
          htmlFor={inputId}
          {...dragProps}
          className={cn(
            "flex size-full cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed text-sm font-medium text-muted-foreground transition-colors [input:focus-visible+&]:outline-2 [input:focus-visible+&]:outline-accent-strong",
            dragging ? "border-accent-strong bg-accent-soft text-accent-strong" : "border-border-strong hover:bg-subtle/60",
          )}
        >
          <Plus className="size-7" aria-hidden="true" />
          Add more
        </label>
      </li>
    </ol>
  );
}

interface EditDialogProps {
  page: ImagePage;
  pageNumber: number;
  onApply: (edit: PageEdit) => void;
  onClose: () => void;
}

const HANDLES: { id: Exclude<CropHandle, "move">; label: string; cursor: string }[] = [
  { id: "nw", label: "Top-left corner", cursor: "cursor-nwse-resize" },
  { id: "ne", label: "Top-right corner", cursor: "cursor-nesw-resize" },
  { id: "se", label: "Bottom-right corner", cursor: "cursor-nwse-resize" },
  { id: "sw", label: "Bottom-left corner", cursor: "cursor-nesw-resize" },
];

/** Turn the picture in quarter steps and drag a box to keep only part of it. Mount only while open. */
export function PageEditDialog({ page, pageNumber, onApply, onClose }: EditDialogProps) {
  const [rotation, setRotation] = useState(page.edit.rotation);
  const [crop, setCrop] = useState<CropRect>(page.edit.crop ?? FULL_CROP);
  const frameRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ handle: CropHandle; x: number; y: number } | null>(null);

  // Turning a large photo is slow, so it is only redone when the rotation changes, not on every drag step.
  const turned = useMemo(() => renderEdit(page.original, { rotation, crop: null }), [page.original, rotation]);
  const paint = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      if (!canvas) return;
      const scale = Math.min(1, PREVIEW_MAX / Math.max(turned.width, turned.height));
      canvas.width = Math.round(turned.width * scale);
      canvas.height = Math.round(turned.height * scale);
      canvas.getContext("2d")?.drawImage(turned, 0, 0, canvas.width, canvas.height);
    },
    [turned],
  );

  function rotate(clockwise: boolean) {
    setRotation((value) => turn(value, clockwise));
    setCrop((value) => turnCrop(value, clockwise));
  }

  function start(event: PointerEvent, handle: CropHandle) {
    event.stopPropagation();
    frameRef.current?.setPointerCapture(event.pointerId);
    drag.current = { handle, x: event.clientX, y: event.clientY };
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    const box = frameRef.current?.getBoundingClientRect();
    if (!current || !box) return;
    const dx = (event.clientX - current.x) / box.width;
    const dy = (event.clientY - current.y) / box.height;
    setCrop((value) => dragCrop(value, current.handle, dx, dy));
    drag.current = { ...current, x: event.clientX, y: event.clientY };
  }

  function onHandleKey(event: KeyboardEvent, handle: CropHandle) {
    const step = event.shiftKey ? KEY_STEP * 5 : KEY_STEP;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    setCrop((value) => dragCrop(value, handle, move[0], move[1]));
  }

  const percent = (value: number) => `${value * 100}%`;
  const ratio = turned.width / turned.height;

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Crop or rotate page ${pageNumber}`}
      description="Drag the box or its corners to keep part of the picture. Arrow keys move a focused corner or the box."
      className="max-w-3xl"
    >
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => rotate(false)}>
          <RotateCcw aria-hidden="true" />
          Rotate left
        </Button>
        <Button variant="secondary" onClick={() => rotate(true)}>
          <RotateCw aria-hidden="true" />
          Rotate right
        </Button>
        <Button variant="ghost" disabled={isFullCrop(crop)} onClick={() => setCrop(FULL_CROP)}>
          Reset crop
        </Button>
      </div>
      <div
        ref={frameRef}
        className="relative mx-auto w-full touch-none select-none"
        style={{ maxWidth: `min(100%, calc((100dvh - 18rem) * ${ratio}))`, aspectRatio: `${ratio}` }}
        onPointerMove={onPointerMove}
        onPointerUp={() => {
          drag.current = null;
        }}
      >
        <canvas ref={paint} aria-hidden="true" className="block size-full rounded-sm bg-white" />
        <div
          role="group"
          tabIndex={0}
          aria-label="Crop box. Use arrow keys to move it."
          onPointerDown={(event) => start(event, "move")}
          onKeyDown={(event) => onHandleKey(event, "move")}
          className="absolute cursor-move border-2 border-white shadow-[0_0_0_9999px_rgb(0_0_0/0.5)] outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent-strong"
          style={{ left: percent(crop.x), top: percent(crop.y), width: percent(crop.width), height: percent(crop.height) }}
        >
          {HANDLES.map((handle) => (
            <span
              key={handle.id}
              role="button"
              tabIndex={0}
              aria-label={`${handle.label}. Use arrow keys to resize. The box is ${Math.round(crop.width * 100)}% wide and ${Math.round(crop.height * 100)}% tall.`}
              onPointerDown={(event) => start(event, handle.id)}
              onKeyDown={(event) => {
                event.stopPropagation();
                onHandleKey(event, handle.id);
              }}
              className={cn(
                "absolute size-4 rounded-sm border-2 border-accent-strong bg-white focus-visible:outline-2 focus-visible:outline-accent-strong",
                handle.cursor,
                handle.id.includes("n") ? "-top-2" : "-bottom-2",
                handle.id.includes("w") ? "-left-2" : "-right-2",
              )}
            />
          ))}
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={() => onApply({ rotation, crop: isFullCrop(crop) ? null : clampCrop(crop) })}>Apply</Button>
      </div>
    </Dialog>
  );
}
