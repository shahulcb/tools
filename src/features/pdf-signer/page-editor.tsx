"use client";

import { useCallback, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export type StampKind = "photo" | "signature";

export interface StampItem {
  id: string;
  kind: StampKind;
  page: number;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotation: number;
}

interface PageEditorProps {
  canvas: HTMLCanvasElement | null;
  pageWidthMm: number;
  pageHeightMm: number;
  items: StampItem[];
  images: Record<StampKind, string | null>;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** Called while dragging, and once more with `commit` when the gesture ends. */
  onChange: (id: string, patch: Partial<StampItem>, commit: boolean) => void;
}

type Gesture =
  | { mode: "move"; id: string; startX: number; startY: number; itemX: number; itemY: number }
  | { mode: "resize"; id: string; startX: number; startY: number; width: number; height: number; ratio: number }
  | { mode: "rotate"; id: string; centreX: number; centreY: number; start: number; rotation: number };

/** The page with its stamps on top: drag to move, corner to resize, handle to rotate. */
export function PageEditor({
  canvas,
  pageWidthMm,
  pageHeightMm,
  items,
  images,
  selectedId,
  onSelect,
  onChange,
}: PageEditorProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);

  const paint = useCallback(
    (node: HTMLCanvasElement | null) => {
      if (!node || !canvas) return;
      node.width = canvas.width;
      node.height = canvas.height;
      node.getContext("2d")?.drawImage(canvas, 0, 0);
    },
    [canvas],
  );

  /** Millimetres per screen pixel, so gestures move the stamp by the right amount. */
  function scale() {
    const bounds = frameRef.current?.getBoundingClientRect();
    return bounds && bounds.width > 0 ? pageWidthMm / bounds.width : 1;
  }

  function onPointerMove(event: ReactPointerEvent) {
    const current = gesture.current;
    if (!current) return;
    const mm = scale();

    if (current.mode === "move") {
      onChange(
        current.id,
        {
          xMm: current.itemX + (event.clientX - current.startX) * mm,
          yMm: current.itemY + (event.clientY - current.startY) * mm,
        },
        false,
      );
      return;
    }

    if (current.mode === "resize") {
      const width = Math.max(5, current.width + (event.clientX - current.startX) * mm);
      // Shift stretches freely; otherwise the picture keeps its shape.
      const height = event.shiftKey
        ? Math.max(5, current.height + (event.clientY - current.startY) * mm)
        : width / current.ratio;
      onChange(current.id, { widthMm: width, heightMm: height }, false);
      return;
    }

    const angle = (Math.atan2(event.clientY - current.centreY, event.clientX - current.centreX) * 180) / Math.PI;
    const turned = current.rotation + (angle - current.start);
    onChange(current.id, { rotation: event.shiftKey ? Math.round(turned / 15) * 15 : Math.round(turned) }, false);
  }

  function endGesture() {
    const current = gesture.current;
    gesture.current = null;
    if (current) onChange(current.id, {}, true);
  }

  return (
    <div
      ref={frameRef}
      style={{ aspectRatio: `${pageWidthMm} / ${pageHeightMm}` }}
      className="relative w-full touch-none select-none bg-white shadow-sm ring-1 ring-black/10"
      onPointerMove={onPointerMove}
      onPointerUp={endGesture}
      onPointerCancel={endGesture}
      onPointerDown={(event) => {
        // A press on the page itself, not on a stamp, clears the selection.
        if (event.target === event.currentTarget) onSelect(null);
      }}
    >
      {canvas ? (
        <canvas ref={paint} role="img" aria-label="Page" className="pointer-events-none block size-full" />
      ) : (
        <Skeleton className="size-full rounded-none" />
      )}

      {items.map((item) => {
        const source = images[item.kind];
        const selected = item.id === selectedId;
        const percent = (value: number, span: number) => `${(value / span) * 100}%`;
        return (
          <div
            key={item.id}
            role="button"
            tabIndex={0}
            aria-label={`${item.kind === "photo" ? "Photo" : "Signature"} on this page`}
            aria-pressed={selected}
            style={{
              left: percent(item.xMm, pageWidthMm),
              top: percent(item.yMm, pageHeightMm),
              width: percent(item.widthMm, pageWidthMm),
              height: percent(item.heightMm, pageHeightMm),
              transform: `rotate(${item.rotation}deg)`,
              // A signature is meant to sit over the photo, never under it.
              zIndex: item.kind === "signature" ? 20 : 10,
            }}
            className={cn("absolute cursor-move", selected && "outline outline-2 outline-accent-strong")}
            onPointerDown={(event) => {
              event.stopPropagation();
              event.currentTarget.setPointerCapture(event.pointerId);
              onSelect(item.id);
              gesture.current = { mode: "move", id: item.id, startX: event.clientX, startY: event.clientY, itemX: item.xMm, itemY: item.yMm };
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- a blob URL from this browser, which next/image can't take. */}
            {source && <img src={source} alt="" draggable={false} className="pointer-events-none size-full object-fill" />}

            {selected && (
              <>
                <span
                  role="button"
                  tabIndex={-1}
                  aria-label="Resize"
                  onPointerDown={(event) => {
                    event.stopPropagation();
                    event.currentTarget.setPointerCapture(event.pointerId);
                    gesture.current = {
                      mode: "resize",
                      id: item.id,
                      startX: event.clientX,
                      startY: event.clientY,
                      width: item.widthMm,
                      height: item.heightMm,
                      ratio: item.widthMm / item.heightMm,
                    };
                  }}
                  className="absolute -bottom-1.5 -right-1.5 size-3 cursor-nwse-resize rounded-sm border-2 border-white bg-accent shadow"
                />
                <span
                  role="button"
                  tabIndex={-1}
                  aria-label="Rotate"
                  onPointerDown={(event) => {
                    event.stopPropagation();
                    event.currentTarget.setPointerCapture(event.pointerId);
                    const box = (event.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
                    const centreX = box.left + box.width / 2;
                    const centreY = box.top + box.height / 2;
                    gesture.current = {
                      mode: "rotate",
                      id: item.id,
                      centreX,
                      centreY,
                      start: (Math.atan2(event.clientY - centreY, event.clientX - centreX) * 180) / Math.PI,
                      rotation: item.rotation,
                    };
                  }}
                  className="absolute -top-5 left-1/2 size-3 -translate-x-1/2 cursor-grab rounded-full border-2 border-white bg-accent shadow"
                />
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
