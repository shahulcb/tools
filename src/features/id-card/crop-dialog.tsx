"use client";

import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { FULL_QUAD, type Point, type Quad } from "@/lib/image/quad";
import type { Side } from "./sides-store";

const CORNER_NAMES = ["Top left", "Top right", "Bottom right", "Bottom left"];
const MAX_DISPLAY_WIDTH = 1400;

function clamp(value: number) {
  return Math.min(1, Math.max(0, value));
}

interface CropDialogProps {
  sideName: string;
  side: Side;
  idTypeName: string | null;
  onApply: (result: { pageIndex: number; quad: Quad; remember: boolean }) => void;
  onClose: () => void;
}

/** Mount with a new key per opening. Dragging four corners handles both plain crops and skewed photos. */
export function CropDialog({ sideName, side, idTypeName, onApply, onClose }: CropDialogProps) {
  const [pageIndex, setPageIndex] = useState(side.pageIndex);
  const [quad, setQuad] = useState<Quad>(side.quad);
  const [remember, setRemember] = useState(true);
  const frameRef = useRef<HTMLDivElement>(null);
  const page = side.pages[pageIndex];

  // A ref callback, because the dialog's portal mounts this canvas after the component's first effects run.
  const drawPage = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      if (!canvas) return;
      const scale = Math.min(1, MAX_DISPLAY_WIDTH / page.width);
      canvas.width = Math.round(page.width * scale);
      canvas.height = Math.round(page.height * scale);
      canvas.getContext("2d")?.drawImage(page, 0, 0, canvas.width, canvas.height);
    },
    [page],
  );

  function moveCorner(index: number, point: Point) {
    setQuad((current) => {
      const next = [...current] as Quad;
      next[index] = { x: clamp(point.x), y: clamp(point.y) };
      return next;
    });
  }

  function onPointerMove(index: number, event: PointerEvent) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId) || !frameRef.current) return;
    const bounds = frameRef.current.getBoundingClientRect();
    moveCorner(index, {
      x: (event.clientX - bounds.left) / bounds.width,
      y: (event.clientY - bounds.top) / bounds.height,
    });
  }

  function onKeyDown(index: number, event: KeyboardEvent) {
    const step = event.shiftKey ? 0.02 : 0.002;
    const moves: Record<string, Point> = {
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step },
      ArrowDown: { x: 0, y: step },
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    moveCorner(index, { x: quad[index].x + move.x, y: quad[index].y + move.y });
  }

  const outline = quad.map((p) => `${p.x},${p.y}`).join(" ");

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`Crop ${sideName.toLowerCase()} side`}
      description="Drag each corner onto the corner of the card. Tilted photos are straightened automatically."
      className="max-w-4xl"
    >
      {side.pages.length > 1 && (
        <div role="group" aria-label="Page" className="flex flex-wrap gap-1">
          {side.pages.map((_, index) => (
            <Button
              key={index}
              variant={index === pageIndex ? "primary" : "secondary"}
              className="h-8"
              aria-pressed={index === pageIndex}
              onClick={() => {
                setPageIndex(index);
                setQuad(FULL_QUAD);
              }}
            >
              Page {index + 1}
            </Button>
          ))}
        </div>
      )}

      <div className="flex justify-center rounded-lg bg-subtle p-6">
        <div ref={frameRef} className="relative inline-block leading-[0]">
          <canvas ref={drawPage} className="h-auto max-h-[58vh] w-auto max-w-full bg-white" />
          <svg
            viewBox="0 0 1 1"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 size-full"
          >
            <path
              fillRule="evenodd"
              fill="rgb(0 0 0 / 0.45)"
              d={`M0 0H1V1H0Z M${quad.map((p) => `${p.x} ${p.y}`).join(" L")}Z`}
            />
            <polygon
              points={outline}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {quad.map((point, index) => (
            <button
              key={CORNER_NAMES[index]}
              type="button"
              aria-label={`${CORNER_NAMES[index]} corner. Use arrow keys to move, hold Shift for larger steps.`}
              style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
              onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
              onPointerMove={(event) => onPointerMove(index, event)}
              onKeyDown={(event) => onKeyDown(index, event)}
              className="absolute size-5 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded-full border-2 border-white bg-accent shadow-md active:cursor-grabbing"
            />
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        {idTypeName ? (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
              className="size-4 accent-[var(--accent-strong)]"
            />
            Remember this position for {idTypeName}
          </label>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setQuad(FULL_QUAD)}>
            Use whole page
          </Button>
          <Button onClick={() => onApply({ pageIndex, quad, remember: remember && idTypeName !== null })}>
            Apply crop
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
