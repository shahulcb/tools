"use client";

import { Copy, Crop as CropIcon, Eraser } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Check, NumberField } from "@/components/tool/controls";
import { Dropzone } from "@/components/tool/dropzone";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { baseName, type OutputFile } from "@/lib/download";
import { cropPdf } from "@/lib/pdf/edit";
import { POINTS_PER_MM, type Margins } from "@/lib/pdf/geometry";
import { PdfSummary } from "../pdf-summary";
import { Panel, pdfOutput, Result } from "../shared";
import { useSizeLimit } from "../size-limit";
import { useSinglePdf } from "../use-single-pdf";

const PREVIEW_WIDTH = 520;
const NO_MARGINS: Margins = { top: 0, right: 0, bottom: 0, left: 0 };
const SIDES = ["top", "right", "bottom", "left"] as const;
type Side = (typeof SIDES)[number];
const SIDE_NAMES: Record<Side, string> = { top: "Top", right: "Right", bottom: "Bottom", left: "Left" };
/** A drag shorter than this is a click, not an attempt to draw a box. */
const MIN_DRAW_MM = 3;

export function CropOperation() {
  const { pdf, load, reset, task, passwordDialog } = useSinglePdf();
  const [pageIndex, setPageIndex] = useState(0);
  const [preview, setPreview] = useState<{ canvas: HTMLCanvasElement; widthMm: number; heightMm: number } | null>(null);
  const [crops, setCrops] = useState<Record<number, Margins>>({});
  const [keepOnlyCropped, setKeepOnlyCropped] = useState(false);
  const [result, setResult] = useState<OutputFile[] | null>(null);
  const limit = useSizeLimit();
  const frameRef = useRef<HTMLDivElement>(null);
  const dragging = useRef<Side | null>(null);
  const [draw, setDraw] = useState<{ from: { x: number; y: number }; to: { x: number; y: number } } | null>(null);

  const margins = crops[pageIndex] ?? NO_MARGINS;
  const cropped = pageIndex in crops;

  useEffect(() => {
    if (!pdf) return;
    let cancelled = false;
    void (async () => {
      const size = await pdf.renderer.pageSize(pageIndex);
      const canvas = await pdf.renderer.render(pageIndex, { width: PREVIEW_WIDTH * 2 });
      if (!cancelled) setPreview({ canvas, widthMm: size.width / POINTS_PER_MM, heightMm: size.height / POINTS_PER_MM });
    })();
    return () => {
      cancelled = true;
    };
  }, [pdf, pageIndex]);

  const paint = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      if (!canvas || !preview) return;
      canvas.width = preview.canvas.width;
      canvas.height = preview.canvas.height;
      canvas.getContext("2d")?.drawImage(preview.canvas, 0, 0);
    },
    [preview],
  );

  function setPageMargins(next: Margins | null) {
    setCrops((current) => {
      const copy = { ...current };
      if (next === null) delete copy[pageIndex];
      else copy[pageIndex] = next;
      return copy;
    });
    setResult(null);
  }

  function limitSide(side: Side, value: number, current: Margins): number {
    // Before the preview has loaded the page size is unknown, so keep what was typed.
    if (!preview) return Math.max(0, value);
    const span = side === "top" || side === "bottom" ? preview.heightMm : preview.widthMm;
    const opposite = { top: current.bottom, bottom: current.top, left: current.right, right: current.left }[side];
    return Math.round(Math.min(Math.max(0, value), span - opposite - 5) * 10) / 10;
  }

  function setSide(side: Side, value: number) {
    setPageMargins({ ...margins, [side]: limitSide(side, value, margins) });
  }

  /** Page coordinates in mm for a pointer event. */
  function pointMm(event: PointerEvent) {
    if (!preview || !frameRef.current) return null;
    const bounds = frameRef.current.getBoundingClientRect();
    return {
      x: Math.min(preview.widthMm, Math.max(0, ((event.clientX - bounds.left) / bounds.width) * preview.widthMm)),
      y: Math.min(preview.heightMm, Math.max(0, ((event.clientY - bounds.top) / bounds.height) * preview.heightMm)),
    };
  }

  function onPointerMove(event: PointerEvent) {
    const side = dragging.current;
    if (side) {
      const point = pointMm(event);
      if (!point || !preview) return;
      setSide(side, { top: point.y, bottom: preview.heightMm - point.y, left: point.x, right: preview.widthMm - point.x }[side]);
      return;
    }
    if (draw) {
      const point = pointMm(event);
      if (point) setDraw({ ...draw, to: point });
    }
  }

  /** Dragging across the page draws a new crop box for it. */
  function finishDraw() {
    if (!draw || !preview) return setDraw(null);
    const left = Math.min(draw.from.x, draw.to.x);
    const right = Math.max(draw.from.x, draw.to.x);
    const top = Math.min(draw.from.y, draw.to.y);
    const bottom = Math.max(draw.from.y, draw.to.y);
    setDraw(null);
    if (right - left < MIN_DRAW_MM || bottom - top < MIN_DRAW_MM) return;
    const round = (value: number) => Math.round(Math.max(0, value) * 10) / 10;
    setPageMargins({
      left: round(left),
      top: round(top),
      right: round(preview.widthMm - right),
      bottom: round(preview.heightMm - bottom),
    });
  }

  function onKeyDown(side: Side, event: KeyboardEvent) {
    const step = event.shiftKey ? 5 : 1;
    const inward = { top: "ArrowDown", bottom: "ArrowUp", left: "ArrowRight", right: "ArrowLeft" }[side];
    const outward = { top: "ArrowUp", bottom: "ArrowDown", left: "ArrowLeft", right: "ArrowRight" }[side];
    if (event.key !== inward && event.key !== outward) return;
    event.preventDefault();
    setSide(side, margins[side] + (event.key === inward ? step : -step));
  }

  async function crop() {
    if (!pdf) return;
    await task.run("Cropping…", async (progress) => {
      const bytes = await cropPdf(pdf.bytes, crops, { keepOnlyCropped });
      const fitted = await limit.fit(bytes, progress);
      setResult([pdfOutput(`${baseName(pdf.file.name)}-cropped.pdf`, fitted.bytes)]);
    });
  }

  function clear() {
    reset();
    setPreview(null);
    setCrops({});
    setPageIndex(0);
    setResult(null);
  }

  if (!pdf) {
    return (
      <div className="flex flex-col gap-4">
        <Dropzone accepts={["pdf"]} multiple={false} onFiles={([file]) => void load(file)} />
        {task.progress}
        {passwordDialog}
      </div>
    );
  }

  const percent = (value: number, span: number) => `${(value / span) * 100}%`;
  const croppedCount = Object.keys(crops).length;

  return (
    <div className="flex flex-col gap-4">
      <PdfSummary pdf={pdf} onRemove={clear} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-subtle p-4">
          {pdf.pageCount > 1 && (
            <div className="flex items-center gap-2 text-sm">
              <Button variant="secondary" className="h-8" disabled={pageIndex === 0} onClick={() => setPageIndex(pageIndex - 1)}>Previous</Button>
              <span className="tabular-nums" role="status">
                Page {pageIndex + 1} of {pdf.pageCount}
                {cropped ? " · cropped" : ""}
              </span>
              <Button variant="secondary" className="h-8" disabled={pageIndex === pdf.pageCount - 1} onClick={() => setPageIndex(pageIndex + 1)}>Next</Button>
            </div>
          )}
          {!preview && <Skeleton className="aspect-[1/1.414] w-full max-w-[520px] rounded-xl" />}
          {preview && (
            <div
              ref={frameRef}
              className="relative w-full max-w-[520px] cursor-crosshair touch-none select-none"
              onPointerDown={(event) => {
                if (dragging.current) return;
                const point = pointMm(event);
                if (!point) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                setDraw({ from: point, to: point });
              }}
              onPointerMove={onPointerMove}
              onPointerUp={() => {
                dragging.current = null;
                finishDraw();
              }}
            >
              <canvas ref={paint} role="img" aria-label={`Page ${pageIndex + 1}`} className="block h-auto w-full bg-white shadow-sm" />
              {(cropped || draw) && (
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
                  <div
                    className="absolute border-2 border-accent-strong shadow-[0_0_0_9999px_rgb(0_0_0/0.45)]"
                    style={
                      draw
                        ? {
                            left: percent(Math.min(draw.from.x, draw.to.x), preview.widthMm),
                            right: percent(preview.widthMm - Math.max(draw.from.x, draw.to.x), preview.widthMm),
                            top: percent(Math.min(draw.from.y, draw.to.y), preview.heightMm),
                            bottom: percent(preview.heightMm - Math.max(draw.from.y, draw.to.y), preview.heightMm),
                          }
                        : {
                            top: percent(margins.top, preview.heightMm),
                            bottom: percent(margins.bottom, preview.heightMm),
                            left: percent(margins.left, preview.widthMm),
                            right: percent(margins.right, preview.widthMm),
                          }
                    }
                  />
                </div>
              )}
              {cropped && !draw && (
                <div className="pointer-events-none absolute inset-0">
                  {SIDES.map((side) => {
                    const vertical = side === "left" || side === "right";
                    const position = vertical
                      ? { [side]: percent(margins[side], preview.widthMm), top: "50%" }
                      : { [side]: percent(margins[side], preview.heightMm), left: "50%" };
                    return (
                      <button
                        key={side}
                        type="button"
                        aria-label={`${SIDE_NAMES[side]} edge. Use arrow keys to move it, hold Shift for larger steps.`}
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          event.currentTarget.setPointerCapture(event.pointerId);
                          dragging.current = side;
                        }}
                        onPointerMove={onPointerMove}
                        onPointerUp={(event) => {
                          event.stopPropagation();
                          dragging.current = null;
                        }}
                        onKeyDown={(event) => onKeyDown(side, event)}
                        style={position}
                        className={`pointer-events-auto absolute rounded-full border-2 border-white bg-accent shadow-md ${vertical ? "h-10 w-3 -translate-y-1/2 cursor-ew-resize" : "h-3 w-10 -translate-x-1/2 cursor-ns-resize"} ${side === "right" ? "translate-x-1/2" : side === "left" ? "-translate-x-1/2" : side === "bottom" ? "translate-y-1/2" : "-translate-y-1/2"}`}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          )}
          <p className="text-xs text-muted-foreground">Drag across the page to draw a crop box, then adjust it with its handles.</p>
        </div>

        <Panel>
          <div className="grid grid-cols-2 gap-3">
            {SIDES.map((side) => (
              <NumberField key={side} label={`${SIDE_NAMES[side]} (mm)`} min={0} max={1000} value={margins[side]} onChange={(value) => setSide(side, value)} />
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              className="h-8"
              disabled={!cropped}
              onClick={() => {
                const all: Record<number, Margins> = {};
                for (let index = 0; index < pdf.pageCount; index++) all[index] = margins;
                setCrops(all);
                setResult(null);
              }}
            >
              <Copy aria-hidden="true" />
              Copy to all pages
            </Button>
            <Button variant="ghost" className="h-8" disabled={!cropped} onClick={() => setPageMargins(null)}>
              <Eraser aria-hidden="true" />
              Clear this page
            </Button>
          </div>
          <div className="border-t border-border pt-3">
            <Check label="Keep only the pages I cropped" checked={keepOnlyCropped} onChange={(value) => { setKeepOnlyCropped(value); setResult(null); }} />
            <p className="mt-1 text-xs text-muted-foreground">Pages without a crop box are left out of the new PDF.</p>
          </div>
          <p className="text-xs text-muted-foreground" role="status">
            {croppedCount === 0 ? "No page cropped yet." : `${croppedCount} of ${pdf.pageCount} pages cropped.`}
          </p>
        </Panel>
      </div>
      {limit.node}
      {task.progress}
      {result ? (
        <Result files={result} zipName="cropped.zip" onReset={clear} />
      ) : (
        <Button className="self-start" disabled={croppedCount === 0 || task.busy} onClick={() => void crop()}>
          <CropIcon aria-hidden="true" />
          Crop PDF
        </Button>
      )}
      {passwordDialog}
    </div>
  );
}
