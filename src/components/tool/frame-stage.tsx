"use client";

import { useCallback, useEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface FrameStageProps {
  image: HTMLCanvasElement | null;
  width: number;
  height: number;
  label: string;
  /** Distances in output pixels. */
  onPan: (dx: number, dy: number) => void;
  onZoom: (factor: number) => void;
  children?: ReactNode;
}

const ZOOM_STEP = 1.08;

/** Shows the output at a readable size. Drag to move, scroll or use + and - to zoom, arrow keys to nudge. */
export function FrameStage({ image, width, height, label, onPan, onZoom, children }: FrameStageProps) {
  const last = useRef<{ x: number; y: number } | null>(null);
  const zoomRef = useRef(onZoom);
  useEffect(() => {
    zoomRef.current = onZoom;
  });

  const paint = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      if (!canvas || !image) return;
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.getContext("2d")?.drawImage(image, 0, 0);
    },
    [image],
  );

  // React's wheel listener is passive, so it can't stop the page scrolling while zooming.
  const attachWheel = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    element.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        zoomRef.current(event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
      },
      { passive: false },
    );
  }, []);

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!last.current) return;
    const scale = width / event.currentTarget.getBoundingClientRect().width;
    onPan((event.clientX - last.current.x) * scale, (event.clientY - last.current.y) * scale);
    last.current = { x: event.clientX, y: event.clientY };
  }

  function onKeyDown(event: KeyboardEvent) {
    const step = event.shiftKey ? 5 : 1;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[event.key]) {
      event.preventDefault();
      onPan(...moves[event.key]);
    } else if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      onZoom(ZOOM_STEP);
    } else if (event.key === "-") {
      event.preventDefault();
      onZoom(1 / ZOOM_STEP);
    }
  }

  return (
    <div
      ref={attachWheel}
      role="group"
      tabIndex={0}
      aria-label={`${label}. Drag or use arrow keys to move, scroll or press + and - to zoom.`}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        last.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerMove={onPointerMove}
      onPointerUp={() => {
        last.current = null;
      }}
      onKeyDown={onKeyDown}
      style={{ aspectRatio: `${width} / ${height}` }}
      className={cn("relative w-full cursor-move touch-none overflow-hidden bg-white shadow-sm ring-2 ring-foreground/80", !image && "cursor-default")}
    >
      {image && <canvas ref={paint} role="img" aria-label={label} className="block size-full [image-rendering:auto]" />}
      {children}
    </div>
  );
}
