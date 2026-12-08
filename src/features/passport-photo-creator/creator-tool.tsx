"use client";

import { AlertTriangle, ArrowRight, CircleCheck, Crop, Download, FileImage, Grid3x3, Lock, Minus, Plus, Printer, RotateCcw, ScanFace, Wand2 } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Check, controlClass, Field, NumberField, Slider } from "@/components/tool/controls";
import { ToolHeader } from "@/components/tool/tool-header";
import { Button } from "@/components/ui/button";
import { getTool } from "@/config/tools";
import { buildPhotoSheetPdf, renderSheetPage } from "@/features/photo-sheet/export";
import { computeSheet, GUIDE_STYLES, orientPaper, PAPERS, type GuideStyle, type Orientation, type Placement } from "@/features/photo-sheet/layout";
import { NEUTRAL_ADJUSTMENTS } from "@/lib/image/adjust";
import { imageFileToCanvas } from "@/lib/image/canvas";
import { setJpegDpi, setPngDpi } from "@/lib/image/dpi";
import type { Raster } from "@/lib/image/quad";
import { NEUTRAL_TONE } from "@/lib/image/tone";
import { downloadBlob, printPdf } from "@/lib/print";
import { cn } from "@/lib/utils";
import { autoCrop } from "./auto-crop";
import { CropDialog } from "./crop-dialog";
import { autoFrame, checkHead, coverFrame, panFraming } from "./geometry";
import { autoEnhance } from "./look";
import { PhotoStage } from "./photo-stage";
import { CUSTOM_PRESET_ID, customPreset, outputPixels, PRESETS, type PhotoPreset } from "./presets";
import { canvasToJpeg, canvasToPng, dressRegion, renderPhoto, TRANSPARENT, type RenderOptions } from "./render";
import { usePassport } from "./store";
import { WebcamDialog } from "./webcam-dialog";

const DRESS_SWATCHES = [
  { name: "Navy dress", value: "#1f2f5a" },
  { name: "Black dress", value: "#1c1c1e" },
  { name: "Royal blue dress", value: "#2b4c8c" },
  { name: "Grey dress", value: "#5f6673" },
  { name: "White dress", value: "#f2f2f2" },
  { name: "Maroon dress", value: "#5e1f2e" },
  { name: "Green dress", value: "#24564a" },
];

const PLACEMENTS: { id: Placement; label: string }[] = [
  { id: "top-left", label: "Top-left" },
  { id: "top-centre", label: "Top-centre" },
  { id: "centre", label: "Centre of the page" },
];

/** Enhance only needs the overall levels, so it reads a small copy. */
const ANALYSIS_WIDTH = 240;
const CHECKERBOARD = "repeating-conic-gradient(#d4d4d8 0% 25%, #fff 0% 50%) 50% / 10px 10px";

export const LAST_STEP = 6;

interface NextStep {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  /** Says what's needed before Next works. */
  hint?: string;
}

/** A numbered step. Steps after the one reached are shown dimmed and can't be used until the step before is done. */
/** Says a step runs here rather than on a server, which is what staff are told to check. */
function OnDeviceBadge() {
  return (
    <span className="rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
      runs on this device
    </span>
  );
}

function Card({ step, reached, title, action, next, children }: { step: number; reached: number; title: string; action?: ReactNode; next?: NextStep; children: ReactNode }) {
  const locked = step > reached;
  const done = step < reached;
  return (
    <section
      id={`step-${step}`}
      aria-label={title}
      inert={locked}
      className={cn(
        "flex scroll-mt-4 flex-col gap-3 rounded-xl border bg-surface p-4 transition-opacity",
        locked ? "border-border opacity-50" : step === reached ? "border-accent-strong/60 shadow-sm" : "border-border",
      )}
    >
      <div className="flex min-h-6 items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <span
            aria-hidden="true"
            className={cn(
              "grid size-5 place-items-center rounded-full text-[11px] font-semibold",
              locked ? "bg-subtle text-muted-foreground" : done ? "bg-success text-white" : "bg-accent text-accent-foreground",
            )}
          >
            {locked ? <Lock className="size-3" /> : done ? <CircleCheck className="size-3.5" /> : step}
          </span>
          {title}
          {locked && <span className="sr-only">(locked until step {step - 1} is done)</span>}
        </h2>
        {!locked && action}
      </div>
      {children}
      {next && step === reached && (
        <div className="flex items-center justify-end gap-3 border-t border-border pt-3">
          {next.hint && next.disabled && <p className="mr-auto text-xs text-muted-foreground">{next.hint}</p>}
          <Button disabled={next.disabled} onClick={next.onClick}>
            {next.label}
            <ArrowRight aria-hidden="true" />
          </Button>
        </div>
      )}
    </section>
  );
}

function CheckRow({ ok, children }: { ok: boolean; children: ReactNode }) {
  const Icon = ok ? CircleCheck : AlertTriangle;
  return (
    <li className="flex items-start gap-2 text-xs">
      <Icon className={cn("mt-px size-3.5 shrink-0", ok ? "text-success" : "text-danger")} aria-hidden="true" />
      <span>
        <span className="sr-only">{ok ? "Passes: " : "Check: "}</span>
        {children}
      </span>
    </li>
  );
}

function Swatch({ name, value, selected, onSelect }: { name: string; value: string; selected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      aria-label={name}
      title={name}
      aria-pressed={selected}
      onClick={onSelect}
      style={{ background: value === TRANSPARENT ? CHECKERBOARD : value }}
      className={cn("size-8 rounded-full border border-border-strong", selected && "ring-2 ring-accent-strong ring-offset-2 ring-offset-surface")}
    />
  );
}

function pdfBlob(bytes: Uint8Array) {
  return new Blob([bytes.slice().buffer], { type: "application/pdf" });
}

function dpiOf(pixels: { width: number }, preset: PhotoPreset) {
  return (pixels.width / preset.widthMm) * 25.4;
}

export function PassportPhotoCreatorTool() {
  const tool = getTool("passport-photo-creator")!;
  const state = usePassport();
  const {
    source, face, baseFraming, framing, mask, presetId, customWidth, customHeight, background, adjustments, tone, shadows,
    dressOn, dressColour, dressTolerance, guides, downloadFormat, downloadDpi, paperId, orientation, placement, copies,
    border, spacing, margin, guideStyle, outline, reachedStep, set,
  } = state;

  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [webcamOpen, setWebcamOpen] = useState(false);
  const [cropOpen, setCropOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const preset = useMemo(
    () => (presetId === CUSTOM_PRESET_ID ? customPreset(customWidth, customHeight) : (PRESETS.find((item) => item.id === presetId) ?? PRESETS[0])),
    [presetId, customWidth, customHeight],
  );
  const pixels = outputPixels(preset);
  const paper = orientPaper(PAPERS.find((item) => item.id === paperId) ?? PAPERS[0], orientation);
  const dress = useMemo(() => (dressOn && face ? { face, colour: dressColour, tolerance: dressTolerance } : null), [dressOn, face, dressColour, dressTolerance]);

  const renderWith = (overrides: Partial<RenderOptions> = {}) =>
    source && framing
      ? renderPhoto({ source, framing, size: preset, pixels, mask, background, adjustments, tone, shadows, dress, ...overrides })
      : null;

  const photo = useMemo(
    () => renderWith(),
    // `pixels` is derived from `preset`, and renderWith reads only these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [source, framing, preset, mask, background, adjustments, tone, shadows, dress],
  );

  const sheetOptions = { paper, photoWidth: preset.widthMm, photoHeight: preset.heightMm, border, spacing, copies, margin, placement };
  const marks = { guides: guideStyle, outline };
  const sheet = computeSheet(sheetOptions);
  const check = face && framing ? checkHead(face, framing, preset) : null;

  const officialPixels = preset.pixels ?? null;
  const dpiChoice = downloadDpi === "official" && !officialPixels ? "300" : downloadDpi;
  const downloadPixels =
    dpiChoice === "official" && officialPixels
      ? officialPixels
      : { width: Math.round((preset.widthMm * Number(dpiChoice)) / 25.4), height: Math.round((preset.heightMm * Number(dpiChoice)) / 25.4) };

  function advance(from: number) {
    const target = Math.min(LAST_STEP, from + 1);
    set({ reachedStep: Math.max(reachedStep, target) });
    // Wait a frame so the step is no longer inert before moving focus to it.
    requestAnimationFrame(() => {
      const section = document.getElementById(`step-${target}`);
      section?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      section?.querySelector<HTMLElement>("button:not([disabled]), input, select")?.focus({ preventScroll: true });
    });
  }

  function frameFor(canvas: HTMLCanvasElement, geometry: typeof face, size: typeof preset) {
    return geometry ? autoFrame(geometry, size) : coverFrame(canvas.width, canvas.height, size);
  }

  async function loadPhoto(canvas: HTMLCanvasElement) {
    set({ source: canvas, face: null, mask: null, framing: coverFrame(canvas.width, canvas.height, preset), baseFraming: coverFrame(canvas.width, canvas.height, preset) });
    setBusyLabel("Finding the face…");
    try {
      const { source: cropped, face: found, faceCount } = await autoCrop(canvas);
      if (usePassport.getState().source !== canvas) return;
      const next = frameFor(cropped, found, preset);
      set({ source: cropped, face: found, framing: next, baseFraming: next });
      if (faceCount === 0) toast.info("No face was found. Use Manual crop, or drag and zoom to position the photo.");
      if (faceCount > 1) toast.info("More than one face was found, so the largest was used. Passport photos should show one person.");
    } catch {
      toast.error("Face detection couldn't start. You can still crop the photo by hand.");
    } finally {
      setBusyLabel(null);
    }
  }

  async function onFile(file: File) {
    setBusyLabel("Opening the photo…");
    try {
      await loadPhoto(await imageFileToCanvas(file));
    } catch {
      setBusyLabel(null);
      toast.error(`Couldn't open ${file.name}. The file may be damaged, so try another copy.`);
    }
  }

  function changePreset(nextId: string, width = customWidth, height = customHeight) {
    const next = nextId === CUSTOM_PRESET_ID ? customPreset(width, height) : (PRESETS.find((item) => item.id === nextId) ?? PRESETS[0]);
    const nextFraming = source ? frameFor(source, face, next) : null;
    set({
      presetId: nextId,
      customWidth: width,
      customHeight: height,
      framing: nextFraming,
      baseFraming: nextFraming,
      ...(nextId !== presetId ? { background: next.background } : {}),
    });
  }

  function enhance() {
    const small = { width: ANALYSIS_WIDTH, height: Math.round((ANALYSIS_WIDTH * pixels.height) / pixels.width) };
    const plain = renderWith({ pixels: small, background: TRANSPARENT, adjustments: NEUTRAL_ADJUSTMENTS, tone: NEUTRAL_TONE, shadows: 0, dress: null });
    const data = plain?.getContext("2d")?.getImageData(0, 0, small.width, small.height);
    if (!data) return;
    set(autoEnhance(data as Raster));
  }

  async function exportWith(task: () => Promise<void>) {
    setExporting(true);
    try {
      await task();
    } catch {
      toast.error("Couldn't create the file. Try again, and reload the page if it keeps happening.");
    } finally {
      setExporting(false);
    }
  }

  async function photoBytes() {
    if (!photo) throw new Error("No photo");
    return setJpegDpi(new Uint8Array(await (await canvasToJpeg(photo)).arrayBuffer()), dpiOf(pixels, preset));
  }

  async function downloadPhoto() {
    const canvas = renderWith({ pixels: downloadPixels });
    if (!canvas) return;
    const dpi = dpiOf(downloadPixels, preset);
    if (downloadFormat === "png") {
      const bytes = setPngDpi(new Uint8Array(await (await canvasToPng(canvas)).arrayBuffer()), dpi);
      downloadBlob(new Blob([bytes.slice().buffer], { type: "image/png" }), "passport-photo.png");
    } else {
      const bytes = setJpegDpi(new Uint8Array(await (await canvasToJpeg(canvas)).arrayBuffer()), dpi);
      downloadBlob(new Blob([bytes.slice().buffer], { type: "image/jpeg" }), "passport-photo.jpg");
    }
  }

  async function makeSheetPdf() {
    return pdfBlob(await buildPhotoSheetPdf(await photoBytes(), sheet, sheetOptions, marks));
  }

  async function downloadSheetJpgs() {
    if (!photo) return;
    for (const [index, positions] of sheet.pages.entries()) {
      const canvas = renderSheetPage(photo, positions, sheet, sheetOptions, marks);
      const bytes = setJpegDpi(new Uint8Array(await (await canvasToJpeg(canvas)).arrayBuffer()), 300);
      const name = sheet.pages.length > 1 ? `photo-sheet-${index + 1}.jpg` : "photo-sheet.jpg";
      downloadBlob(new Blob([bytes.slice().buffer], { type: "image/jpeg" }), name);
    }
  }

  const zoom = framing && baseFraming ? Math.round((framing.scale / baseFraming.scale) * 100) : 100;
  const rotationDegrees = framing && baseFraming ? Math.round(((framing.rotation - baseFraming.rotation) * 180) / Math.PI) : 0;
  const toneChanged = tone !== NEUTRAL_TONE || adjustments !== NEUTRAL_ADJUSTMENTS || shadows !== 0;
  const canExportSheet = Boolean(photo) && sheet.perPage > 0 && !exporting && reachedStep >= LAST_STEP;
  const passes = check && (check.meetsSize ?? true) && check.fullyInFrame && check.centred;
  const isTransparent = background === TRANSPARENT;
  const dressInView = face && framing ? dressRegion(face, framing, preset, pixels).seeds.length > 0 : true;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <ToolHeader tool={tool} step={source ? 1 : 0} />

      <div className="grid items-start gap-5 md:grid-cols-2 xl:grid-cols-[18rem_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">Photo</h2>
          <PhotoStage
            photo={photo}
            size={preset}
            showGuides={guides}
            transparent={isTransparent}
            busyLabel={busyLabel}
            onFile={(file) => void onFile(file)}
            onWebcam={() => setWebcamOpen(true)}
            onPan={(dx, dy) => {
              if (framing) set({ framing: panFraming(framing, dx, dy) });
            }}
          />
          {photo && (
            <div aria-label="Rules check" role="group" className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-3">
              {check ? (
                <>
                  <p className={cn("text-xs font-medium", passes ? "text-success" : "text-danger")}>
                    {passes ? "Looks within the size rules (estimated)" : "Needs adjusting"}
                  </p>
                  <ul className="flex flex-col gap-1.5">
                    {check.meetsSize !== null && preset.headMm && (
                      <CheckRow ok={check.meetsSize}>
                        Head about {check.headMm.toFixed(1)} mm (needs {preset.headMm.min}–{preset.headMm.max} mm)
                      </CheckRow>
                    )}
                    <CheckRow ok={check.fullyInFrame}>Full head in frame</CheckRow>
                    <CheckRow ok={check.centred}>Head centred</CheckRow>
                  </ul>
                </>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {busyLabel ? "Checking the photo…" : "No face found, so the rules can't be checked. Use Manual crop and the guides to position it."}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-4 md:col-span-2 xl:col-span-1">
          <Card step={1} reached={reachedStep} next={{ label: "Next: crop", onClick: () => advance(1), disabled: !source || busyLabel !== null, hint: source ? "Finding the face…" : "Upload a photo to continue." }} title="Photo size">
            <Field label="Photo size" htmlFor="preset">
              <select id="preset" value={presetId} onChange={(event) => changePreset(event.target.value)} className={controlClass}>
                {PRESETS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
                <option value={CUSTOM_PRESET_ID}>Custom size</option>
              </select>
            </Field>
            {presetId === CUSTOM_PRESET_ID && (
              <div className="grid grid-cols-2 gap-3">
                <NumberField label="Width (mm)" min={10} max={100} value={customWidth} onChange={(value) => changePreset(CUSTOM_PRESET_ID, value, customHeight)} />
                <NumberField label="Height (mm)" min={10} max={100} value={customHeight} onChange={(value) => changePreset(CUSTOM_PRESET_ID, customWidth, value)} />
              </div>
            )}
            <p className="text-xs tabular-nums text-muted-foreground">
              {preset.widthMm} × {preset.heightMm} mm = {pixels.width} × {pixels.height} px at {Math.round(dpiOf(pixels, preset))} DPI
            </p>
            {presetId !== CUSTOM_PRESET_ID && (
              <p className="text-xs text-muted-foreground">
                {preset.source ? (
                  <>
                    Official source:{" "}
                    <a href={preset.source.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                      {preset.source.label}
                    </a>
                    , checked {preset.source.checked}.
                  </>
                ) : (
                  <span className="font-medium">Not confirmed from an official source.</span>
                )}{" "}
                {preset.note}
              </p>
            )}
          </Card>

          <Card step={2} reached={reachedStep} next={{ label: "Next: colour and light", onClick: () => advance(2) }} title="Crop" action={<Check label="Show guides" checked={guides} onChange={(value) => set({ guides: value })} />}>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" disabled={!framing} onClick={() => set({ framing: baseFraming })}>
                <ScanFace aria-hidden="true" />
                Auto crop
              </Button>
              <Button variant="secondary" disabled={!framing} onClick={() => setCropOpen(true)}>
                <Crop aria-hidden="true" />
                Manual crop
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Auto crop finds the face and fits it to the photo size. Manual crop lets you draw the box yourself. You can also drag the photo to fine-tune it.
            </p>
            <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
              <Slider
                label="Zoom"
                value={zoom}
                min={30}
                max={300}
                unit="%"
                disabled={!framing}
                onChange={(value) => {
                  if (framing && baseFraming) set({ framing: { ...framing, scale: baseFraming.scale * (value / 100) } });
                }}
              />
              <Slider
                label="Rotate"
                value={rotationDegrees}
                min={-45}
                max={45}
                unit="°"
                disabled={!framing}
                onChange={(value) => {
                  if (framing && baseFraming) set({ framing: { ...framing, rotation: baseFraming.rotation + (value * Math.PI) / 180 } });
                }}
              />
            </div>
          </Card>

          <Card step={3} reached={reachedStep} next={{ label: "Next: dress colour", onClick: () => advance(3) }} title="Colour and light">
            <div className="grid grid-cols-2 gap-2">
              <Button disabled={!photo} onClick={enhance}>
                <Wand2 aria-hidden="true" />
                Enhance
              </Button>
              <Button
                variant="secondary"
                disabled={!toneChanged}
                onClick={() => set({ adjustments: NEUTRAL_ADJUSTMENTS, tone: NEUTRAL_TONE, shadows: 0 })}
              >
                <RotateCcw aria-hidden="true" />
                Reset
              </Button>
            </div>
            <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
              <Slider label="Brightness" value={adjustments.brightness} min={-100} max={100} onChange={(brightness) => set({ adjustments: { ...adjustments, brightness } })} />
              <Slider label="Contrast" value={adjustments.contrast} min={-100} max={100} onChange={(contrast) => set({ adjustments: { ...adjustments, contrast } })} />
              <Slider label="Sharpness" value={adjustments.sharpen} min={0} max={100} onChange={(sharpen) => set({ adjustments: { ...adjustments, sharpen } })} />
              <Slider label="Shadows (lighten dark areas)" value={shadows} min={-100} max={100} onChange={(value) => set({ shadows: value })} />
              <Slider label="Colour strength" value={tone.saturation} min={-100} max={100} onChange={(saturation) => set({ tone: { ...tone, saturation } })} />
              <Slider label="Warmth (cool to warm)" value={tone.warmth} min={-100} max={100} onChange={(warmth) => set({ tone: { ...tone, warmth } })} />
              <Slider label="Hue" value={tone.hue} min={-180} max={180} unit="°" onChange={(hue) => set({ tone: { ...tone, hue } })} />
            </div>
            <p className="text-xs text-muted-foreground">
              Enhance fixes light and colour and sharpens the photo. Fine-tune them, or press Reset to go back to the original colours.
            </p>
          </Card>

          <Card step={4} reached={reachedStep} next={{ label: "Next: download", onClick: () => advance(4) }} title="Change dress colour" action={<OnDeviceBadge />}>
            <Check label="Recolour the dress" checked={dressOn} onChange={(value) => set({ dressOn: value })} />
            {dressOn && (
              <>
                <div role="group" aria-label="Dress colour" className="flex flex-wrap items-center gap-2">
                  {DRESS_SWATCHES.map((swatch) => (
                    <Swatch key={swatch.value} {...swatch} selected={dressColour === swatch.value} onSelect={() => set({ dressColour: swatch.value })} />
                  ))}
                  <input
                    type="color"
                    aria-label="Custom dress colour"
                    value={dressColour}
                    onChange={(event) => set({ dressColour: event.target.value })}
                    className="size-8 cursor-pointer rounded-full border border-border-strong bg-transparent p-0.5"
                  />
                </div>
                <Slider label="Colour match range" value={dressTolerance} min={0} max={100} onChange={(value) => set({ dressTolerance: value })} />
                <p className={cn("text-xs", (face && dressInView) || !source ? "text-muted-foreground" : "font-medium text-danger")}>
                  {face && !dressInView
                    ? "Not enough of the clothes is in this photo to recolour. A size with more room below the chin, or zooming out, will show more."
                    : face || !source
                    ? "Finds the clothes below the face by colour. Works best on plain clothes. Raise the range if patches are missed, and lower it if the background changes too."
                    : "No face was found, so the dress can't be located in this photo."}
                </p>
              </>
            )}
          </Card>

          <Card step={5} reached={reachedStep} next={{ label: "Next: print sheet", onClick: () => advance(5) }} title="Download one photo">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Format" htmlFor="download-format">
                <select id="download-format" value={downloadFormat} onChange={(event) => set({ downloadFormat: event.target.value as "jpeg" | "png" })} className={controlClass}>
                  <option value="jpeg">JPG</option>
                  <option value="png">PNG</option>
                </select>
              </Field>
              <Field label="Resolution" htmlFor="download-dpi">
                <select id="download-dpi" value={dpiChoice} onChange={(event) => set({ downloadDpi: event.target.value as typeof downloadDpi })} className={controlClass}>
                  {officialPixels && (
                    <option value="official">
                      Official ({officialPixels.width} × {officialPixels.height})
                    </option>
                  )}
                  <option value="300">300 DPI</option>
                  <option value="600">600 DPI</option>
                </select>
              </Field>
            </div>
            <Button disabled={!photo || exporting} onClick={() => void exportWith(downloadPhoto)}>
              <Download aria-hidden="true" />
              Download photo
            </Button>
            <p className="text-xs tabular-nums text-muted-foreground">
              Saves at {downloadPixels.width} × {downloadPixels.height} pixels.
              {isTransparent && (downloadFormat === "png" ? " The background stays see-through." : " JPG can't be see-through, so the background will be white.")}
            </p>
          </Card>

          <Card step={6} reached={reachedStep} title="Print as multiple photos">
            <Field label="Paper" htmlFor="paper">
              <select
                id="paper"
                value={paperId}
                onChange={(event) => {
                  const next = PAPERS.find((item) => item.id === event.target.value) ?? PAPERS[0];
                  set({ paperId: next.id, margin: next.margin });
                }}
                className={controlClass}
              >
                {PAPERS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Orientation" htmlFor="orientation">
                <select id="orientation" value={orientation} onChange={(event) => set({ orientation: event.target.value as Orientation })} className={controlClass}>
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </Field>
              <Field label="Photos placed" htmlFor="placement">
                <select id="placement" value={placement} onChange={(event) => set({ placement: event.target.value as Placement })} className={controlClass}>
                  {PLACEMENTS.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="flex items-end gap-2">
              <Button variant="secondary" size="icon" aria-label="One fewer copy" disabled={copies <= 1} onClick={() => set({ copies: Math.max(1, copies - 1) })}>
                <Minus aria-hidden="true" />
              </Button>
              <div className="flex-1">
                <NumberField label="Number of copies" min={1} max={200} value={copies} onChange={(value) => set({ copies: Math.round(value) })} />
              </div>
              <Button variant="secondary" size="icon" aria-label="One more copy" disabled={copies >= 200} onClick={() => set({ copies: Math.min(200, copies + 1) })}>
                <Plus aria-hidden="true" />
              </Button>
            </div>
            <Button variant="secondary" disabled={sheet.perPage === 0} onClick={() => set({ copies: sheet.perPage })}>
              <Grid3x3 aria-hidden="true" />
              Fill one whole sheet
            </Button>
            <div className="grid grid-cols-2 gap-3">
              <NumberField label="Border (mm)" min={0} max={10} value={border} onChange={(value) => set({ border: value })} />
              <NumberField label="Sheet margin (mm)" min={0} max={30} value={margin} onChange={(value) => set({ margin: value })} />
            </div>
            <Slider label="Spacing between photos" value={spacing} min={0} max={10} step={0.5} unit=" mm" onChange={(value) => set({ spacing: value })} />
            <Field label="Cutting guidelines" htmlFor="guide-style">
              <select id="guide-style" value={guideStyle} onChange={(event) => set({ guideStyle: event.target.value as GuideStyle })} className={controlClass}>
                {GUIDE_STYLES.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </Field>
            <Check label="Thin outline around each photo" checked={outline} onChange={(value) => set({ outline: value })} />
          </Card>
        </div>
      </div>

      <section aria-label="Export" className="sticky bottom-3 z-20 flex flex-wrap items-center gap-3 glass rounded-xl border border-border p-4 shadow-lg">
        <Button disabled={!canExportSheet} onClick={() => void exportWith(async () => printPdf(await makeSheetPdf()))}>
          <Printer aria-hidden="true" />
          Print sheet
        </Button>
        <Button variant="secondary" disabled={!canExportSheet} onClick={() => void exportWith(async () => downloadBlob(await makeSheetPdf(), "photo-sheet.pdf"))}>
          <Download aria-hidden="true" />
          Sheet PDF
        </Button>
        <Button variant="secondary" disabled={!canExportSheet} onClick={() => void exportWith(downloadSheetJpgs)}>
          <FileImage aria-hidden="true" />
          Sheet JPG
        </Button>
        <p className="ml-auto text-xs tabular-nums text-muted-foreground">
          {reachedStep < LAST_STEP ? `Finish steps 1–${LAST_STEP - 1} to print. ` : ""}
          {copies} {copies === 1 ? "copy" : "copies"} on {sheet.pages.length} {sheet.pages.length === 1 ? "sheet" : "sheets"}
        </p>
      </section>

      {webcamOpen && (
        <WebcamDialog
          onClose={() => setWebcamOpen(false)}
          onCapture={(canvas) => {
            setWebcamOpen(false);
            void loadPhoto(canvas);
          }}
        />
      )}

      {cropOpen && source && framing && (
        <CropDialog
          source={source}
          framing={framing}
          size={preset}
          onClose={() => setCropOpen(false)}
          onApply={(next) => {
            set({ framing: next });
            setCropOpen(false);
          }}
        />
      )}
    </div>
  );
}
