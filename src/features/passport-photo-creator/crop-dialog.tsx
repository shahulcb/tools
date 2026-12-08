"use client";

import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { toSource, type Framing, type PhotoSize } from "./geometry";

const PREVIEW_MAX = 1000;
/** Smallest box side, in source pixels, so a stray drag can't shrink it to nothing. */
const MIN_BOX = 24;

interface CropDialogProps {
  source: HTMLCanvasElement;
  framing: Framing;
  size: PhotoSize;
  onApply: (framing: Framing) => void;
  onClose: () => void;
}

type Drag = { kind: "move"; from: { x: number; y: number } } | { kind: "resize" };

/** Shows the whole picture with a box the shape of the photo. Whatever is inside the box becomes the photo. */
export function CropDialog({ source, framing, size, onApply, onClose }: CropDialogProps) {
  const [draft, setDraft] = useState(framing);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);

  const paint = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      if (!canvas) return;
      const ratio = Math.min(1, PREVIEW_MAX / Math.max(source.width, source.height));
      canvas.width = Math.round(source.width * ratio);
      canvas.height = Math.round(source.height * ratio);
      const context = canvas.getContext("2d");
      if (!context) return;
      context.imageSmoothingQuality = "high";
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
    },
    [source],
  );

  const corners = [
    { x: 0, y: 0 },
    { x: size.widthMm, y: 0 },
    { x: size.widthMm, y: size.heightMm },
    { x: 0, y: size.heightMm },
  ].map((corner) => toSource(corner, draft, size));
  const points = corners.map((corner) => `${corner.x},${corner.y}`).join(" ");
  const halfDiagonalMm = Math.hypot(size.widthMm, size.heightMm) / 2;
  const minScale = size.widthMm / Math.max(source.width, source.height) / 4;
  const maxScale = Math.min(size.widthMm, size.heightMm) / MIN_BOX;
  const handle = Math.max(source.width, source.height) / 60;

  function toImage(event: PointerEvent) {
    const matrix = svgRef.current?.getScreenCTM();
    if (!matrix) return null;
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  }

  function withScale(scale: number): Framing {
    return { ...draft, scale: Math.min(maxScale, Math.max(minScale, scale)) };
  }

  function onPointerMove(event: PointerEvent<SVGSVGElement>) {
    const current = drag.current;
    const point = current && toImage(event);
    if (!current || !point) return;
    if (current.kind === "move") {
      setDraft((value) => ({ ...value, cx: value.cx + point.x - current.from.x, cy: value.cy + point.y - current.from.y }));
      drag.current = { kind: "move", from: { x: point.x, y: point.y } };
    } else {
      const distance = Math.max(MIN_BOX / 2, Math.hypot(point.x - draft.cx, point.y - draft.cy));
      setDraft(withScale(halfDiagonalMm / distance));
    }
  }

  function start(event: PointerEvent<SVGElement>, kind: Drag["kind"]) {
    event.stopPropagation();
    const point = toImage(event);
    if (!point) return;
    svgRef.current?.setPointerCapture(event.pointerId);
    drag.current = kind === "move" ? { kind, from: { x: point.x, y: point.y } } : { kind };
  }

  function onKeyDown(event: KeyboardEvent) {
    const step = (Math.max(source.width, source.height) / 200) * (event.shiftKey ? 5 : 1);
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[event.key]) {
      event.preventDefault();
      setDraft((value) => ({ ...value, cx: value.cx + moves[event.key][0], cy: value.cy + moves[event.key][1] }));
    } else if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      setDraft(withScale(draft.scale * 1.05));
    } else if (event.key === "-") {
      event.preventDefault();
      setDraft(withScale(draft.scale / 1.05));
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Manual crop"
      description="Drag the box to move it and drag a corner to resize it. It keeps the photo's shape. Arrow keys move it, and + and − resize it."
      className="max-w-3xl"
    >
      <div className="relative mx-auto w-full" style={{ maxWidth: `min(100%, calc((100dvh - 16rem) * ${source.width / source.height}))` }}>
        <canvas ref={paint} aria-hidden="true" className="block h-auto w-full rounded-sm" />
        <svg
          ref={svgRef}
          viewBox={`0 0 ${source.width} ${source.height}`}
          role="group"
          tabIndex={0}
          aria-label="Crop box. Use arrow keys to move it, and plus or minus to resize it."
          className="absolute inset-0 size-full touch-none overflow-hidden outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent-strong"
          onPointerMove={onPointerMove}
          onPointerUp={() => {
            drag.current = null;
          }}
          onKeyDown={onKeyDown}
        >
          <path
            d={`M0,0H${source.width}V${source.height}H0Z M${points.replaceAll(" ", " L")}Z`}
            fillRule="evenodd"
            fill="rgb(0 0 0 / 0.55)"
            pointerEvents="none"
          />
          <polygon
            points={points}
            fill="transparent"
            stroke="#fff"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
            className="cursor-move"
            onPointerDown={(event) => start(event, "move")}
          />
          {corners.map((corner, index) => (
            <rect
              key={index}
              data-testid="crop-handle"
              x={corner.x - handle / 2}
              y={corner.y - handle / 2}
              width={handle}
              height={handle}
              fill="#fff"
              stroke="#4f46e5"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
              className={index % 2 === 0 ? "cursor-nwse-resize" : "cursor-nesw-resize"}
              onPointerDown={(event) => start(event, "resize")}
            />
          ))}
        </svg>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={() => onApply(draft)}>Apply crop</Button>
      </div>
    </Dialog>
  );
}
