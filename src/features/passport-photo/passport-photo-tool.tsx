"use client";

import { ChevronRight, Crop, Download, RotateCcw, Wand2 } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { controlClass, Field, NumberField, Slider } from "@/components/tool/controls";
import { useFileIntake } from "@/components/tool/dropzone";
import { FrameStage } from "@/components/tool/frame-stage";
import { ToolHeader } from "@/components/tool/tool-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getTool } from "@/config/tools";
import { CropDialog } from "@/features/passport-photo-creator/crop-dialog";
import { autoCrop } from "@/features/passport-photo-creator/auto-crop";
import { autoFrame, coverFrame, keepInside, panFraming, type FaceGeometry, type Framing, type PhotoSize } from "@/features/passport-photo-creator/geometry";
import { autoEnhance } from "@/features/passport-photo-creator/look";
import { canvasToJpeg, renderPhoto, TRANSPARENT } from "@/features/passport-photo-creator/render";
import { buildPhotoSheetPdf, renderSheetPage } from "@/features/photo-sheet/export";
import { computeSheet, orientPaper, PAPERS, type SheetMarks } from "@/features/photo-sheet/layout";
import { NEUTRAL_ADJUSTMENTS } from "@/lib/image/adjust";
import { imageFileToCanvas } from "@/lib/image/canvas";
import type { Raster } from "@/lib/image/quad";
import { NEUTRAL_TONE } from "@/lib/image/tone";
import { downloadBlob } from "@/lib/print";
import { cn } from "@/lib/utils";

/** Every copy is a standard passport photo, so a cut sheet is always true size. */
const PHOTO: PhotoSize = { widthMm: 35, heightMm: 45, headMm: { min: 32, max: 36 } };
const OUTPUT_DPI = 300;
const PIXELS = {
  width: Math.round((PHOTO.widthMm / 25.4) * OUTPUT_DPI),
  height: Math.round((PHOTO.heightMm / 25.4) * OUTPUT_DPI),
};
/** A hairline on each photo's edge, so a white background doesn't vanish into the paper. */
const MARKS: SheetMarks = { guides: "none", outline: true };
/** The picture's position inside the photo frame: no drag, no extra zoom. */
const NO_ADJUST = { dx: 0, dy: 0, zoom: 1 };
const NO_LOOK = { adjustments: NEUTRAL_ADJUSTMENTS, tone: NEUTRAL_TONE, shadows: 0 };
const ZOOM_RANGE = { min: 0.3, max: 5 };

export function PassportPhotoTool() {
  const tool = getTool("passport-photo")!;
  const [source, setSource] = useState<HTMLCanvasElement | null>(null);
  const [paperId, setPaperId] = useState(PAPERS[0].id);
  const [copies, setCopies] = useState(4);
  const [border, setBorder] = useState(1.5);
  const [brightness, setBrightness] = useState(0);
  const [contrast, setContrast] = useState(0);
  const [hue, setHue] = useState(0);
  const [saturation, setSaturation] = useState(0);
  const [face, setFace] = useState<FaceGeometry | null>(null);
  /** The box drawn in Manual crop, which replaces the automatic framing. */
  const [manual, setManual] = useState<Framing | null>(null);
  const [cropOpen, setCropOpen] = useState(false);
  const latest = useRef<File | null>(null);
  const [sharpen, setSharpen] = useState(0);
  const [warmth, setWarmth] = useState(0);
  const [shadows, setShadows] = useState(0);
  const [adjust, setAdjust] = useState(NO_ADJUST);
  const [pages, setPages] = useState<HTMLCanvasElement[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const paper = useMemo(() => orientPaper(PAPERS.find((item) => item.id === paperId) ?? PAPERS[0], "portrait"), [paperId]);

  const intake = useFileIntake({
    accepts: ["jpeg", "png", "webp"],
    multiple: false,
    paste: true,
    onFiles: ([file]) => void load(file),
  });

  /** Where the picture sits inside the photo frame, after the user's zoom and drag. */
  const framing = useMemo(() => {
    if (!source) return null;
    const base = manual ?? (face
      ? keepInside(autoFrame(face, PHOTO), source.width, source.height, PHOTO)
      : coverFrame(source.width, source.height, PHOTO));
    return panFraming({ ...base, scale: base.scale * adjust.zoom }, adjust.dx, adjust.dy);
  }, [source, face, manual, adjust]);

  /** One finished passport photo, at print resolution. */
  const photo = useMemo(() => {
    if (!source || !framing) return null;
    return renderPhoto({
      source,
      framing,
      size: PHOTO,
      pixels: PIXELS,
      mask: null,
      background: "#ffffff",
      adjustments: { brightness, contrast, sharpen },
      tone: { hue, saturation, warmth },
      shadows,
    });
  }, [source, framing, brightness, contrast, sharpen, hue, saturation, warmth, shadows]);

  const sheet = useMemo(
    () =>
      computeSheet({
        paper,
        photoWidth: PHOTO.widthMm,
        photoHeight: PHOTO.heightMm,
        border,
        spacing: 0,
        copies,
      }),
    [paper, border, copies],
  );

  function applyLook({ adjustments, tone, shadows }: typeof NO_LOOK) {
    setBrightness(adjustments.brightness);
    setContrast(adjustments.contrast);
    setSharpen(adjustments.sharpen);
    setHue(tone.hue);
    setSaturation(tone.saturation);
    setWarmth(tone.warmth);
    setShadows(shadows);
    setPages(null);
  }

  /** Reads the levels from the unedited picture, so pressing it twice gives the same result. */
  function enhance() {
    if (!source || !framing) return;
    const plain = renderPhoto({ source, framing, size: PHOTO, pixels: PIXELS, mask: null, background: TRANSPARENT, adjustments: NEUTRAL_ADJUSTMENTS, tone: NEUTRAL_TONE });
    const data = plain.getContext("2d")?.getImageData(0, 0, plain.width, plain.height);
    if (data) applyLook(autoEnhance(data as Raster));
  }

  async function load(file: File) {
    latest.current = file;
    setBusy("Opening the photo…");
    try {
      const upload = await imageFileToCanvas(file);
      setBusy("Finding the face…");
      // Without face detection the photo is still usable, cropped from the centre.
      const cropped = await autoCrop(upload).catch(() => null);
      if (latest.current !== file) return;
      setSource(cropped?.source ?? upload);
      setFace(cropped?.face ?? null);
      setAdjust(NO_ADJUST);
      setManual(null);
      applyLook(NO_LOOK);
      setCropOpen(false);
      setPages(null);
      if (!cropped?.face) toast.info("No face was found. Drag and zoom to position the photo.");
    } catch {
      toast.error(`Couldn't open ${file.name}. Try another copy of the photo.`);
    } finally {
      if (latest.current === file) setBusy(null);
    }
  }

  function createPhotos() {
    if (!photo) return;
    if (sheet.perPage === 0) {
      toast.error("A photo this size doesn't fit on this paper. Use a smaller border or larger paper.");
      return;
    }
    setPages(sheet.pages.map((positions) => renderSheetPage(photo, positions, sheet, { paper, photoWidth: PHOTO.widthMm, photoHeight: PHOTO.heightMm }, MARKS)));
  }

  async function download() {
    if (!photo) return;
    setBusy("Making the PDF…");
    try {
      const jpeg = new Uint8Array(await (await canvasToJpeg(photo)).arrayBuffer());
      const bytes = await buildPhotoSheetPdf(jpeg, sheet, { paper, photoWidth: PHOTO.widthMm, photoHeight: PHOTO.heightMm }, MARKS);
      downloadBlob(new Blob([bytes.slice().buffer], { type: "application/pdf" }), "passport-photos.pdf");
    } catch {
      toast.error("Couldn't create the PDF. Try again.");
    } finally {
      setBusy(null);
    }
  }

  /** Copies a finished canvas into the one on screen, at its own size. */
  function change(next: typeof adjust) {
    setAdjust(next);
    setPages(null);
  }

  const clampZoom = (zoom: number) => Math.min(ZOOM_RANGE.max, Math.max(ZOOM_RANGE.min, zoom));

  const paintFrom = (image: HTMLCanvasElement | null | undefined) => (canvas: HTMLCanvasElement | null) => {
    if (!canvas || !image) return;
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext("2d")?.drawImage(image, 0, 0);
  };

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <ToolHeader tool={tool} step={pages ? 2 : source ? 1 : 0} />

      <div className="grid items-start gap-6 rounded-xl border border-border bg-surface p-5 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          <FrameStage
            image={photo}
            width={PHOTO.widthMm}
            height={PHOTO.heightMm}
            label="Passport photo"
            onPan={(dx, dy) => change({ ...adjust, dx: adjust.dx + dx, dy: adjust.dy + dy })}
            onZoom={(factor) => change({ ...adjust, zoom: clampZoom(adjust.zoom * factor) })}
          >
            {busy ? (
              <Skeleton className="absolute inset-0 rounded-none" />
            ) : (
              !photo && (
                <div className="absolute inset-0 grid place-items-center p-3 text-center text-xs text-muted-foreground">
                  Choose a photo to start
                </div>
              )
            )}
          </FrameStage>
          <Slider
            label="Zoom"
            value={Math.round(adjust.zoom * 100)}
            min={Math.round(ZOOM_RANGE.min * 100)}
            max={Math.round(ZOOM_RANGE.max * 100)}
            unit="%"
            disabled={!photo}
            onChange={(value) => change({ ...adjust, zoom: value / 100 })}
          />
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={!photo || busy !== null} onClick={() => setCropOpen(true)}>
              <Crop aria-hidden="true" />
              Manual crop
            </Button>
            <Button variant="ghost" disabled={!photo || (adjust === NO_ADJUST && !manual)} onClick={() => { setManual(null); change(NO_ADJUST); }}>
              <RotateCcw aria-hidden="true" />
              Reset position
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Drag the photo to move it, scroll or use the slider to zoom. 35 × 45 mm, saved at {PIXELS.width} × {PIXELS.height} px.
          </p>
          <p role="status" className="text-xs text-muted-foreground tabular-nums">
            {sheet.perPage === 0
              ? `A 35 × 45 mm photo doesn't fit on ${paper.label} with this border.`
              : `${paper.label}, up to ${sheet.perPage} per sheet. ${sheet.pages.length || 1} ${(sheet.pages.length || 1) === 1 ? "sheet" : "sheets"}. Print at 100%, no scaling.${
                  photo && !pages ? " Press Create photos to fill it." : ""
                }`}
          </p>
        </div>

        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">Choose photo</span>
              <input {...intake.inputProps} aria-label="Choose photo" />
              <label
                htmlFor={intake.inputId}
                {...intake.dragProps}
                className={cn(
                  "flex h-9 cursor-pointer items-center rounded-lg border border-dashed px-3 text-sm text-muted-foreground transition-colors [input:focus-visible+&]:outline-2 [input:focus-visible+&]:outline-accent-strong",
                  intake.dragging ? "border-accent-strong bg-accent-soft" : "border-border-strong hover:bg-subtle",
                )}
              >
                {busy ?? "Choose, drop or paste a photo"}
              </label>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Choose paper" htmlFor="creator-paper">
              <select
                id="creator-paper"
                value={paperId}
                onChange={(event) => { setPaperId(event.target.value); setPages(null); }}
                className={controlClass}
              >
                {PAPERS.map((item) => (
                  <option key={item.id} value={item.id}>{item.label}</option>
                ))}
              </select>
            </Field>
            <NumberField label="Number of copies" min={1} max={200} value={copies} onChange={(value) => { setCopies(Math.round(value)); setPages(null); }} />
            <NumberField label="Border size (mm)" min={0} max={10} value={border} onChange={(value) => { setBorder(value); setPages(null); }} />
          </div>

          <div className="flex flex-wrap gap-2 border-t border-border pt-4">
            <Button variant="secondary" disabled={!photo || busy !== null} onClick={enhance}>
              <Wand2 aria-hidden="true" />
              Enhance
            </Button>
            <Button variant="ghost" disabled={!photo} onClick={() => applyLook(NO_LOOK)}>
              <RotateCcw aria-hidden="true" />
              Reset colours
            </Button>
          </div>

          <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            <Slider label="Sharpness" value={sharpen} min={0} max={100} onChange={(value) => { setSharpen(value); setPages(null); }} />
            <Slider label="Brightness" value={brightness} min={-100} max={100} onChange={(value) => { setBrightness(value); setPages(null); }} />
            <Slider label="Contrast" value={contrast} min={-100} max={100} onChange={(value) => { setContrast(value); setPages(null); }} />
            <Slider label="Hue" value={hue} min={-180} max={180} unit="°" onChange={(value) => { setHue(value); setPages(null); }} />
            <Slider label="Saturation" value={saturation} min={-100} max={100} onChange={(value) => { setSaturation(value); setPages(null); }} />
          </div>

          <div className="flex flex-wrap gap-2 border-t border-border pt-4">
            <Button disabled={!photo || busy !== null} onClick={createPhotos}>
              Create photos
              <ChevronRight aria-hidden="true" />
            </Button>
            <Button variant="secondary" disabled={!pages || busy !== null} onClick={() => void download()}>
              <Download aria-hidden="true" />
              Download
            </Button>
          </div>

        </div>
      </div>

      {cropOpen && source && framing && (
        <CropDialog
          source={source}
          framing={framing}
          size={PHOTO}
          onClose={() => setCropOpen(false)}
          onApply={(next) => {
            setManual(next);
            change(NO_ADJUST);
            setCropOpen(false);
          }}
        />
      )}

      {pages && (
        <section aria-label="Sheet preview" className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5">
          <h2 className="text-sm font-medium">
            Sheet preview{pages.length > 1 ? ` · ${pages.length} pages` : ""}
          </h2>
          <div className="flex flex-wrap items-start justify-center gap-4">
            {pages.map((page, index) => (
              <figure key={index} className="flex max-w-[22rem] flex-1 flex-col items-center gap-2">
                <canvas
                  ref={paintFrom(page)}
                  role="img"
                  aria-label={pages.length > 1 ? `Photo sheet, page ${index + 1}` : "Photo sheet"}
                  style={{ aspectRatio: `${paper.width} / ${paper.height}` }}
                  className="block w-full bg-white shadow-sm ring-1 ring-black/10"
                />
                {pages.length > 1 && <figcaption className="text-xs text-muted-foreground">Page {index + 1}</figcaption>}
              </figure>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
