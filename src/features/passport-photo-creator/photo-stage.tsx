"use client";

import { Camera, CloudUpload } from "lucide-react";
import { useCallback, useRef, type KeyboardEvent, type PointerEvent } from "react";
import { useFileIntake } from "@/components/tool/dropzone";
import { Button } from "@/components/ui/button";
import type { FileKind } from "@/lib/files/validate";
import { cn } from "@/lib/utils";
import { guideGeometry, type PhotoSize } from "./geometry";

const ACCEPTS: FileKind[] = ["jpeg", "png", "webp"];
const ARROW_STEP_MM = 0.25;

interface PhotoStageProps {
  photo: HTMLCanvasElement | null;
  size: PhotoSize;
  showGuides: boolean;
  /** Shows a checkerboard behind the photo, so a see-through background is visible as such. */
  transparent?: boolean;
  busyLabel: string | null;
  onFile: (file: File) => void;
  onWebcam: () => void;
  onPan: (dxMm: number, dyMm: number) => void;
}

const CHECKERBOARD = "repeating-conic-gradient(#d4d4d8 0% 25%, #fff 0% 50%) 0 0 / 12px 12px";

export function PhotoStage({ photo, size, showGuides, transparent = false, busyLabel, onFile, onWebcam, onPan }: PhotoStageProps) {
  const dragFrom = useRef<{ x: number; y: number } | null>(null);
  const { inputId, dragging, dragProps, inputProps } = useFileIntake({
    accepts: ACCEPTS,
    multiple: false,
    paste: true,
    onFiles: ([file]) => onFile(file),
  });

  const paint = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      if (!canvas || !photo) return;
      canvas.width = photo.width;
      canvas.height = photo.height;
      canvas.getContext("2d")?.drawImage(photo, 0, 0);
    },
    [photo],
  );

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!dragFrom.current) return;
    const mmPerPixel = size.widthMm / event.currentTarget.getBoundingClientRect().width;
    onPan((event.clientX - dragFrom.current.x) * mmPerPixel, (event.clientY - dragFrom.current.y) * mmPerPixel);
    dragFrom.current = { x: event.clientX, y: event.clientY };
  }

  function onKeyDown(event: KeyboardEvent) {
    const step = event.shiftKey ? ARROW_STEP_MM * 4 : ARROW_STEP_MM;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    onPan(move[0], move[1]);
  }

  const guides = guideGeometry(size);
  const aspectRatio = `${size.widthMm} / ${size.heightMm}`;

  if (!photo) {
    return (
      <div className="flex flex-col gap-3">
        <div className="relative" style={{ aspectRatio }}>
          <input {...inputProps} aria-label="Choose a photo" />
          <label
            htmlFor={inputId}
            {...dragProps}
            className={cn(
              "flex size-full cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-4 text-center transition-colors [input:focus-visible+&]:outline-2 [input:focus-visible+&]:outline-offset-2 [input:focus-visible+&]:outline-accent-strong",
              dragging ? "border-accent-strong bg-accent-soft" : "border-border-strong bg-surface hover:bg-subtle/60",
            )}
          >
            <CloudUpload className="size-5 text-muted-foreground" aria-hidden="true" />
            <span className="text-sm font-medium">{busyLabel ?? "Choose a photo"}</span>
            {!busyLabel && <span className="text-xs text-muted-foreground">Drop, paste or click to browse</span>}
          </label>
        </div>
        <Button variant="secondary" onClick={onWebcam}>
          <Camera aria-hidden="true" />
          Use webcam
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div
        {...dragProps}
        role="group"
        tabIndex={0}
        aria-label="Photo position. Drag, or use arrow keys, to move the picture."
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          dragFrom.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerMove={onPointerMove}
        onPointerUp={() => {
          dragFrom.current = null;
        }}
        onKeyDown={onKeyDown}
        style={{ aspectRatio, background: transparent ? CHECKERBOARD : undefined }}
        className={cn(
          "relative cursor-move touch-none overflow-hidden rounded-sm bg-white shadow-sm ring-1 ring-black/10",
          dragging && "ring-2 ring-accent-strong",
        )}
      >
        <canvas ref={paint} role="img" aria-label="Finished photo" className="block size-full" />
        {showGuides && (
          <svg
            viewBox={`0 0 ${size.widthMm} ${size.heightMm}`}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 size-full"
            data-testid="photo-guides"
          >
            <g fill="none" stroke="#4f46e5" strokeWidth={0.2} vectorEffect="non-scaling-stroke">
              <ellipse {...guides.outer} />
              {guides.inner && <ellipse {...guides.inner} strokeDasharray="0.8 0.6" />}
              <line x1={guides.centreX} x2={guides.centreX} y1={0} y2={size.heightMm} strokeDasharray="0.5 0.8" />
              <line x1={0} x2={size.widthMm} y1={guides.eyeLineY} y2={guides.eyeLineY} stroke="#db2777" />
            </g>
          </svg>
        )}
        {busyLabel && (
          <div role="status" className="absolute inset-x-0 bottom-0 bg-black/70 px-3 py-2 text-center text-xs text-white">
            <div className="mb-1.5 h-0.5 animate-pulse rounded bg-white motion-reduce:animate-none" />
            {busyLabel}
          </div>
        )}
      </div>
      <div className="flex gap-2">
        <input {...inputProps} aria-label="Choose another photo" />
        <Button variant="secondary" className="flex-1" asChild>
          <label htmlFor={inputId} className="cursor-pointer">
            <CloudUpload aria-hidden="true" />
            Replace
          </label>
        </Button>
        <Button variant="secondary" className="flex-1" onClick={onWebcam}>
          <Camera aria-hidden="true" />
          Webcam
        </Button>
      </div>
    </div>
  );
}
