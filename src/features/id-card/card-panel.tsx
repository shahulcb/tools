"use client";

import { Crop, FileUp, RotateCw, X } from "lucide-react";
import { useCallback, type CSSProperties } from "react";
import { useFileIntake } from "@/components/tool/dropzone";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { describeKinds, type FileKind } from "@/lib/files/validate";
import type { Adjustments } from "@/lib/image/adjust";
import { applyAdjustments } from "@/lib/image/adjust";
import { paintRaster } from "@/lib/image/canvas";
import { cn } from "@/lib/utils";
import type { Side } from "./sides-store";

interface CardPanelProps {
  name: string;
  accepts: FileKind[];
  side: Side | null;
  adjustments: Adjustments;
  loading: boolean;
  onFile: (file: File) => void;
  onCrop: () => void;
  onRotate: () => void;
  onClear: () => void;
  /** Shows how the card will print, for tools that change its border or corners. */
  frame?: PanelFrame;
}

export interface PanelFrame {
  imageStyle: CSSProperties;
  /** True CR80 corner radius: 3.18 mm on an 85.6 × 54 mm card, as percentages of each axis. */
  rounded: boolean;
}

export function CardPanel({ name, accepts, side, adjustments, loading, onFile, onCrop, onRotate, onClear, frame }: CardPanelProps) {
  const { inputId, dragging, dragProps, inputProps } = useFileIntake({
    accepts,
    multiple: false,
    onFiles: ([file]) => onFile(file),
  });

  const card = side?.card;
  // A ref callback, because the canvas can mount later than the card arrives, after the loading state ends.
  const paint = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      if (canvas && card) paintRaster(canvas, applyAdjustments(card, adjustments));
    },
    [card, adjustments],
  );

  return (
    <section aria-label={`${name} side`} className="flex min-w-0 flex-col gap-2">
      <div className="flex h-8 items-center justify-between gap-2">
        <h2 className="text-sm font-medium">{name}</h2>
        {side && (
          <div className="flex items-center gap-0.5">
            <Button variant="ghost" className="h-8 px-2" onClick={onCrop}>
              <Crop aria-hidden="true" />
              Crop
            </Button>
            <Button variant="ghost" size="icon" className="size-8" aria-label={`Rotate ${name.toLowerCase()} 90 degrees`} onClick={onRotate}>
              <RotateCw aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="icon" className="size-8" aria-label={`Remove ${name.toLowerCase()}`} onClick={onClear}>
              <X aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>

      <div
        {...dragProps}
        className={cn(
          "relative aspect-[85.6/54] overflow-hidden rounded-xl transition-colors",
          dragging && "ring-2 ring-accent-strong ring-offset-2 ring-offset-background",
        )}
      >
        {loading ? (
          <Skeleton className="size-full rounded-xl" />
        ) : side ? (
          <div
            style={frame?.rounded ? { borderRadius: "3.71% / 5.89%" } : undefined}
            className={cn("relative size-full overflow-hidden border border-border bg-white", !frame?.rounded && "rounded-xl")}
          >
            <canvas
              ref={paint}
              role="img"
              aria-label={`${name} of card`}
              style={frame?.imageStyle}
              className={cn("block", frame ? "absolute" : "size-full")}
            />
          </div>
        ) : (
          <>
            <input {...inputProps} aria-label={`Add ${name.toLowerCase()} side`} />
            <label
              htmlFor={inputId}
              className={cn(
                "flex size-full cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-4 text-center transition-colors [input:focus-visible+&]:outline-2 [input:focus-visible+&]:-outline-offset-2 [input:focus-visible+&]:outline-accent-strong",
                dragging ? "border-accent-strong bg-accent-soft" : "border-border-strong bg-surface hover:bg-subtle/60",
              )}
            >
              <FileUp className="size-5 text-muted-foreground" aria-hidden="true" />
              <span className="text-sm font-medium">Add {name.toLowerCase()} side</span>
              <span className="text-xs text-muted-foreground">Drop a {describeKinds(accepts)} here, or click to browse</span>
            </label>
          </>
        )}
      </div>
    </section>
  );
}
