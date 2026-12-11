"use client";

import { Crop, Download, Eraser, RotateCcw, Undo2, Wand2 } from "lucide-react";
import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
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
import { autoFrame, coverFrame, crownOf, keepInside, panFraming, placeHead, type Framing, type PhotoSize } from "@/features/passport-photo-creator/geometry";
import { autoEnhance } from "@/features/passport-photo-creator/look";
import { buildMask, cropCanvas, maskRegion, renderPhoto, TRANSPARENT } from "@/features/passport-photo-creator/render";
import { applyAdjustments, NEUTRAL_ADJUSTMENTS } from "@/lib/image/adjust";
import { imageFileToCanvas, paintRaster } from "@/lib/image/canvas";
import type { Raster } from "@/lib/image/quad";
import { NEUTRAL_TONE } from "@/lib/image/tone";
import { downloadBlob } from "@/lib/print";
import { cn, formatBytes } from "@/lib/utils";
import { quickPersonMask } from "@/lib/vision/face";
import { detailedPersonMask } from "@/lib/vision/matting";
import { encodeUnder, type Encoded } from "./encode";

import { CUSTOM_ID, PSC_PRESETS, type SizeRule } from "./presets";
import { Requirements, type Requirement } from "./requirements";
import { cleanSignature, inkBounds, monthsBetween, parseDate } from "./signature";
import { NO_ADJUST, usePsc, type Adjust } from "./store";
import { drawStrip, toOutputSizes } from "./strip";

/** Photos are composed at this multiple of the output size, then reduced, for smooth edges. */
const SUPERSAMPLE = 4;
const ENCODE_DELAY_MS = 250;
/** From the commission's sample picture: the head is about a third of the height, and starts just below the top edge. */
const HEAD_FRACTION = 0.34;
const TOP_MARGIN = 0.03;

function applyAdjust(base: Framing, adjust: Adjust): Framing {
  const zoomed = { ...base, scale: base.scale * adjust.zoom, rotation: base.rotation + (adjust.rotation * Math.PI) / 180 };
  return panFraming(zoomed, adjust.dx, adjust.dy);
}

/** Fits the ink, with a margin, inside the frame. Falls back to the whole picture when no ink is found. */
function signatureFrame(source: HTMLCanvasElement, size: PhotoSize): Framing {
  const scale = Math.min(1, 800 / Math.max(source.width, source.height));
  const small = document.createElement("canvas");
  small.width = Math.max(1, Math.round(source.width * scale));
  small.height = Math.max(1, Math.round(source.height * scale));
  const context = small.getContext("2d")!;
  context.drawImage(source, 0, 0, small.width, small.height);
  const bounds = inkBounds(context.getImageData(0, 0, small.width, small.height) as Raster);
  const box = bounds
    ? { x: bounds.left * source.width, y: bounds.top * source.height, width: (bounds.right - bounds.left) * source.width, height: (bounds.bottom - bounds.top) * source.height }
    : { x: 0, y: 0, width: source.width, height: source.height };
  const fit = Math.min(size.widthMm / box.width, size.heightMm / box.height) * (bounds ? 0.85 : 1);
  return { cx: box.x + box.width / 2, cy: box.y + box.height / 2, scale: fit, rotation: 0 };
}

function shrink(canvas: HTMLCanvasElement, width: number, height: number): HTMLCanvasElement {
  const output = document.createElement("canvas");
  output.width = width;
  output.height = height;
  const context = output.getContext("2d");
  if (!context) throw new Error("Canvas is not available");
  context.imageSmoothingQuality = "high";
  context.drawImage(canvas, 0, 0, width, height);
  return output;
}

function jpegEncoder(canvas: HTMLCanvasElement) {
  return (quality: number) =>
    new Promise<Uint8Array>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject) : reject(new Error("Could not encode"))), "image/jpeg", quality),
    );
}

/** Encodes under the size limit whenever the image changes, so the check is always current. */
function useEncoded(canvas: HTMLCanvasElement | null, maxKb: number): Encoded | null {
  const [encoded, setEncoded] = useState<{ for: HTMLCanvasElement; maxKb: number; result: Encoded } | null>(null);
  useEffect(() => {
    if (!canvas) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void encodeUnder(jpegEncoder(canvas), maxKb * 1024).then((result) => {
        if (!cancelled) setEncoded({ for: canvas, maxKb, result });
      });
    }, ENCODE_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [canvas, maxKb]);
  return encoded && encoded.for === canvas && encoded.maxKb === maxKb ? encoded.result : null;
}

function sizeChecks(rule: SizeRule, canvas: HTMLCanvasElement | null, encoded: Encoded | null): Requirement[] {
  return [
    { label: `${rule.width} × ${rule.height} pixels`, ok: Boolean(canvas && canvas.width === rule.width && canvas.height === rule.height) },
    { label: "JPG format", ok: Boolean(canvas) },
    {
      label: encoded ? `${formatBytes(encoded.bytes.length)}, limit ${rule.maxKb} KB` : `Under ${rule.maxKb} KB`,
      ok: Boolean(encoded?.fits),
    },
  ];
}

function Upload({ label, onFile, busy }: { label: string; onFile: (file: File) => void; busy: boolean }) {
  const { inputId, dragging, dragProps, inputProps } = useFileIntake({ accepts: ["jpeg", "png", "webp"], multiple: false, paste: true, onFiles: ([file]) => onFile(file) });
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <input {...inputProps} aria-label={label} />
      <label
        htmlFor={inputId}
        {...dragProps}
        className={cn(
          "flex h-10 cursor-pointer items-center rounded-lg border border-dashed px-3 text-sm text-muted-foreground transition-colors [input:focus-visible+&]:outline-2 [input:focus-visible+&]:outline-accent-strong",
          dragging ? "border-accent-strong bg-accent-soft" : "border-border-strong hover:bg-subtle",
        )}
      >
        {busy ? "Working…" : "Choose, drop or paste an image"}
      </label>
    </div>
  );
}

function Instructions({ children }: { children: ReactNode }) {
  return <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">{children}</ul>;
}

function PhotoPanel({ rule, nameAndDate }: { rule: SizeRule; nameAndDate: boolean }) {
  const { photo, text, set } = usePsc();
  const [busy, setBusy] = useState<string | null>(null);
  const [cropOpen, setCropOpen] = useState(false);
  const printed = useMemo(() => toOutputSizes(text), [text]);
  // The photo always fills the whole picture, the same with or without a name. The name box is drawn over its bottom edge.
  // The head is sized and placed like the commission's sample picture: small, at the top, with the shoulders below.
  const size = useMemo<PhotoSize>(
    () => ({ widthMm: rule.width, heightMm: rule.height, headMm: { min: rule.height * HEAD_FRACTION, max: rule.height * HEAD_FRACTION } }),
    [rule.width, rule.height],
  );

  const framing = useMemo(() => {
    if (!photo.source) return null;
    const manual = photo.manual?.width === size.widthMm && photo.manual.height === size.heightMm ? photo.manual.framing : null;
    // Head size and position follow the sample. When the picture ends too soon below the chin to fill the bottom,
    // it is zoomed in just enough, with the head kept at the top, rather than slid down to leave a gap above.
    let sample: Framing | null = null;
    if (photo.face) {
      const start = autoFrame(photo.face, size);
      const room = Math.max(1, photo.source.height - crownOf(photo.face).y);
      const fill = (size.heightMm * (1 - TOP_MARGIN)) / room;
      const sized = { ...start, scale: Math.max(start.scale, fill) };
      sample = keepInside(
        placeHead(sized, photo.face, size, { x: rule.width / 2, y: rule.height * TOP_MARGIN }),
        photo.source.width,
        photo.source.height,
        size,
      );
    }
    const base = manual ?? sample ?? coverFrame(photo.source.width, photo.source.height, size);
    return applyAdjust(base, photo.adjust);
  }, [photo.source, photo.face, photo.manual, photo.adjust, size, rule.width, rule.height]);

  const output = useMemo(() => {
    if (!photo.source || !framing) return null;
    const options = {
      source: photo.source,
      framing,
      size,
      pixels: { width: rule.width * SUPERSAMPLE, height: rule.height * SUPERSAMPLE },
      mask: photo.mask,
      background: "#ffffff",
      adjustments: NEUTRAL_ADJUSTMENTS,
      tone: NEUTRAL_TONE,
    };
    let look = null;
    if (photo.enhance) {
      // Read from the person only, so a white background doesn't count as a bright photo.
      const plain = renderPhoto({ ...options, background: TRANSPARENT });
      look = autoEnhance(plain.getContext("2d")!.getImageData(0, 0, plain.width, plain.height) as Raster);
    }
    // Sharpening waits until the picture is at its final size, or shrinking would blur it away.
    const area = renderPhoto(look ? { ...options, ...look, adjustments: { ...look.adjustments, sharpen: 0 } } : options);
    const canvas = document.createElement("canvas");
    canvas.width = rule.width;
    canvas.height = rule.height;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, rule.width, rule.height);
    context.imageSmoothingQuality = "high";
    context.drawImage(shrink(area, rule.width * 2, rule.height * 2), 0, 0, rule.width, rule.height);
    if (look) {
      const pixels = context.getImageData(0, 0, rule.width, rule.height) as Raster;
      const sharp = applyAdjustments(pixels, { ...NEUTRAL_ADJUSTMENTS, sharpen: look.adjustments.sharpen });
      context.putImageData(new ImageData(new Uint8ClampedArray(sharp.data), rule.width, rule.height), 0, 0);
    }
    if (nameAndDate) drawStrip(context, rule.width, rule.height, printed);
    return canvas;
  }, [photo.source, photo.mask, photo.enhance, framing, size, rule.width, rule.height, nameAndDate, printed]);

  const encoded = useEncoded(output, rule.maxKb);

  function setPhoto(patch: Partial<typeof photo>) {
    set({ photo: { ...usePsc.getState().photo, ...patch } });
  }

  async function onFile(file: File) {
    setBusy("Finding the face…");
    try {
      const canvas = await imageFileToCanvas(file);
      setPhoto({ source: canvas, face: null, mask: null, adjust: NO_ADJUST, manual: null, enhance: false });
      try {
        const { source, face } = await autoCrop(canvas);
        if (usePsc.getState().photo.source === canvas) setPhoto({ source, face });
        if (!face) toast.info("No face was found. Drag and zoom to position the photo.");
      } catch {
        toast.info("Automatic centring isn't available. Drag and zoom to position the photo.");
      }
    } catch {
      toast.error(`Couldn't open ${file.name}. Try another copy of the photo.`);
    } finally {
      setBusy(null);
    }
  }

  async function whiten(kind: "quick" | "detailed") {
    if (!photo.source || !framing) return;
    setBusy("Making the background white…");
    try {
      const rect = maskRegion(framing, size, photo.source.width, photo.source.height);
      const crop = cropCanvas(photo.source, rect);
      const mask = kind === "quick" ? buildMask(await quickPersonMask(crop), rect, 0.3, 0.7) : buildMask(await detailedPersonMask(crop), rect, 0.05, 0.95);
      setPhoto({ mask });
    } catch {
      toast.error("Couldn't change the background. Try the other option.");
    } finally {
      setBusy(null);
    }
  }

  const date = parseDate(text.date);
  const now = new Date();
  const checks: Requirement[] = [
    ...sizeChecks(rule, output, encoded),
    ...(nameAndDate
      ? [
          { label: "Name printed at the bottom", ok: text.name.trim().length > 0 },
          { label: date ? "Photo date printed at the bottom" : "Photo date printed, as dd-mm-yyyy", ok: Boolean(date) },
          ...(date
            ? [
                date > now
                  ? { label: "The photo date can't be in the future", ok: false }
                  : { label: "Taken within the last 6 months (needed for new registrations)", ok: monthsBetween(date, now) < 6, warning: true },
              ]
            : []),
        ]
      : []),
  ];

  return (
    <div className="grid items-start gap-6 md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
      <div className="flex flex-col gap-3">
        <FrameStage
          image={output}
          width={rule.width}
          height={rule.height}
          label="PSC photo"
          onPan={(dx, dy) => setPhoto({ adjust: { ...photo.adjust, dx: photo.adjust.dx + dx, dy: photo.adjust.dy + dy } })}
          onZoom={(factor) => setPhoto({ adjust: { ...photo.adjust, zoom: Math.min(5, Math.max(0.3, photo.adjust.zoom * factor)) } })}
        >
          {busy && <Skeleton className="absolute inset-0 rounded-none" />}
          {!output && !busy && (
            <div className="absolute inset-0 flex flex-col items-center justify-end gap-1 pb-3 text-center font-bold text-foreground/80">
              <span className="text-2xl">NAME</span>
              <span className="text-xl">DD-MM-YYYY</span>
            </div>
          )}
        </FrameStage>
        <p className="text-center text-xs text-muted-foreground tabular-nums">
          Shown larger than actual size. Saves at {rule.width} × {rule.height} px.
        </p>
      </div>

      <div className="flex flex-col gap-4">
        <div>
          <h3 className="mb-2 text-sm font-medium">Instructions</h3>
          <Instructions>
            <li>ഫോട്ടോയിൽ തല മുതൽ ഷോൾഡർ വരെയുള്ള ഭാഗം ഉൾപ്പെടുത്തണം. Include from the head to the shoulders.</li>
            <li>മൗസ് വീൽ ഉപയോഗിച്ച് സൂം ചെയ്യാം, മൗസ് ഉപയോഗിച്ച് ഡ്രാഗ് ചെയ്യാം. Scroll to zoom and drag to move.</li>
          </Instructions>
        </div>
        <Upload label="Choose photo" busy={busy !== null} onFile={(file) => void onFile(file)} />
        {nameAndDate && (
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
            <Field label="Name of applicant" htmlFor="applicant-name">
              <input id="applicant-name" value={text.name} placeholder="Enter your name" onChange={(event) => set({ text: { ...text, name: event.target.value } })} className={controlClass} />
            </Field>
            <NumberField label="Font size" min={10} max={60} value={text.nameSize} onChange={(nameSize) => set({ text: { ...text, nameSize } })} />
            <Field label="Photo taken date" htmlFor="photo-date">
              <input id="photo-date" value={text.date} placeholder="dd-mm-yyyy" inputMode="numeric" onChange={(event) => set({ text: { ...text, date: event.target.value } })} className={controlClass} />
            </Field>
            <NumberField label="Date font size" min={10} max={60} value={text.dateSize} onChange={(dateSize) => set({ text: { ...text, dateSize } })} />
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={!photo.source || busy !== null} onClick={() => void whiten("quick")}>
            <Eraser aria-hidden="true" />
            White background: Quick
          </Button>
          <Button variant="secondary" disabled={!photo.source || busy !== null} onClick={() => void whiten("detailed")}>
            <Eraser aria-hidden="true" />
            White background: Detailed
          </Button>
          {photo.mask && (
            <Button variant="ghost" onClick={() => setPhoto({ mask: null })}>
              <Undo2 aria-hidden="true" />
              Original background
            </Button>
          )}
          <Button variant="secondary" disabled={!photo.source || busy !== null} onClick={() => setPhoto({ enhance: !photo.enhance })}>
            <Wand2 aria-hidden="true" />
            {photo.enhance ? "Undo enhance" : "Enhance"}
          </Button>
          <Button variant="secondary" disabled={!framing || busy !== null} onClick={() => setCropOpen(true)}>
            <Crop aria-hidden="true" />
            Manual crop
          </Button>
          <Button variant="ghost" disabled={!photo.source || (photo.adjust === NO_ADJUST && !photo.manual)} onClick={() => setPhoto({ adjust: NO_ADJUST, manual: null })}>
            <RotateCcw aria-hidden="true" />
            {photo.face ? "Centre on face" : "Reset position"}
          </Button>
        </div>
        {busy && <p role="status" className="text-sm text-muted-foreground">{busy}</p>}
        <Requirements items={checks} />
        <Button
          className="self-start"
          disabled={!encoded}
          onClick={() => encoded && downloadBlob(new Blob([encoded.bytes.slice().buffer], { type: "image/jpeg" }), "psc-photo.jpg")}
        >
          <Download aria-hidden="true" />
          Download
        </Button>
      </div>
      {cropOpen && photo.source && framing && (
        <CropDialog
          source={photo.source}
          framing={framing}
          size={size}
          onClose={() => setCropOpen(false)}
          onApply={(next) => {
            // The white background was worked out for the old crop only.
            setPhoto({ manual: { framing: next, width: size.widthMm, height: size.heightMm }, adjust: NO_ADJUST, mask: null });
            setCropOpen(false);
          }}
        />
      )}
    </div>
  );
}

function SignaturePanel({ rule }: { rule: SizeRule }) {
  const { signature, set } = usePsc();
  const [cropOpen, setCropOpen] = useState(false);
  const size = useMemo<PhotoSize>(() => ({ widthMm: rule.width, heightMm: rule.height, headMm: null }), [rule.width, rule.height]);

  const base = useMemo(() => (signature.source ? signatureFrame(signature.source, size) : null), [signature.source, size]);

  const framing = useMemo(() => {
    if (!base) return null;
    const manual = signature.manual?.width === size.widthMm && signature.manual.height === size.heightMm ? signature.manual.framing : null;
    return applyAdjust(manual ?? base, signature.adjust);
  }, [base, signature.manual, signature.adjust, size]);

  const output = useMemo(() => {
    if (!signature.source || !framing) return null;
    const large = renderPhoto({
      source: signature.source,
      framing,
      size,
      pixels: { width: rule.width * SUPERSAMPLE, height: rule.height * SUPERSAMPLE },
      mask: null,
      background: "#ffffff",
      adjustments: NEUTRAL_ADJUSTMENTS,
      tone: NEUTRAL_TONE,
    });
    const small = shrink(large, rule.width, rule.height);
    const pixels = small.getContext("2d")!.getImageData(0, 0, rule.width, rule.height) as Raster;
    paintRaster(small, cleanSignature(pixels, signature.clean));
    return small;
  }, [signature.source, framing, signature.clean, size, rule.width, rule.height]);

  const encoded = useEncoded(output, rule.maxKb);

  function setSignature(patch: Partial<typeof signature>) {
    set({ signature: { ...usePsc.getState().signature, ...patch } });
  }

  async function onFile(file: File) {
    try {
      setSignature({ source: await imageFileToCanvas(file), adjust: NO_ADJUST, manual: null });
    } catch {
      toast.error(`Couldn't open ${file.name}. Try another copy.`);
    }
  }

  return (
    <div className="grid items-start gap-6 md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <div className="flex flex-col gap-3">
        <FrameStage
          image={output}
          width={rule.width}
          height={rule.height}
          label="PSC signature"
          onPan={(dx, dy) => setSignature({ adjust: { ...signature.adjust, dx: signature.adjust.dx + dx, dy: signature.adjust.dy + dy } })}
          onZoom={(factor) => setSignature({ adjust: { ...signature.adjust, zoom: Math.min(8, Math.max(0.3, signature.adjust.zoom * factor)) } })}
        >
          {!output && <div className="absolute inset-0 flex items-center justify-center text-xl font-bold italic text-foreground/60">Signature</div>}
        </FrameStage>
        <p className="text-center text-xs text-muted-foreground tabular-nums">Saves at {rule.width} × {rule.height} px.</p>
      </div>
      <div className="flex flex-col gap-4">
        <div>
          <h3 className="mb-2 text-sm font-medium">Instructions</h3>
          <Instructions>
            <li>വെള്ള പേപ്പറിൽ കറുപ്പ് അല്ലെങ്കിൽ നീല മഷിയിൽ ഒപ്പിടുക. Sign on white paper in black or blue ink.</li>
            <li>ഒപ്പ് മുഴുവനായി കാണുന്ന വിധം സൂം ചെയ്യുക. Zoom so the whole signature fits, then drag to centre it.</li>
          </Instructions>
        </div>
        <Upload label="Choose signature" busy={false} onFile={(file) => void onFile(file)} />
        <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
          <Slider label="Clean background" value={signature.clean} min={0} max={100} unit="%" onChange={(clean) => setSignature({ clean })} />
          <Slider label="Straighten" value={signature.adjust.rotation} min={-20} max={20} unit="°" onChange={(rotation) => setSignature({ adjust: { ...signature.adjust, rotation } })} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={!framing} onClick={() => setCropOpen(true)}>
            <Crop aria-hidden="true" />
            Manual crop
          </Button>
          <Button variant="ghost" disabled={!signature.source || (signature.adjust === NO_ADJUST && !signature.manual)} onClick={() => setSignature({ adjust: NO_ADJUST, manual: null })}>
            <RotateCcw aria-hidden="true" />
            Fit signature
          </Button>
        </div>
        <Requirements items={sizeChecks(rule, output, encoded)} />
        <Button
          className="self-start"
          disabled={!encoded}
          onClick={() => encoded && downloadBlob(new Blob([encoded.bytes.slice().buffer], { type: "image/jpeg" }), "psc-signature.jpg")}
        >
          <Download aria-hidden="true" />
          Download
        </Button>
      </div>
      {cropOpen && signature.source && framing && (
        <CropDialog
          source={signature.source}
          framing={framing}
          size={size}
          onClose={() => setCropOpen(false)}
          onApply={(next) => {
            setSignature({ manual: { framing: next, width: size.widthMm, height: size.heightMm }, adjust: NO_ADJUST });
            setCropOpen(false);
          }}
        />
      )}
    </div>
  );
}

const TABS = [
  { id: "photo", label: "PSC Photo" },
  { id: "signature", label: "PSC Signature" },
] as const;

export function PscPhotoTool() {
  const tool = getTool("psc-photo")!;
  const { presetId, custom, set } = usePsc();
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("photo");
  const preset = PSC_PRESETS.find((item) => item.id === presetId);
  const photoRule = preset?.photo ?? custom.photo;
  const signatureRule = preset?.signature ?? custom.signature;

  function onTabKey(event: KeyboardEvent) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const next = tab === "photo" ? "signature" : "photo";
    setTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  }

  function setCustom(kind: "photo" | "signature", key: keyof SizeRule, value: number) {
    set({ custom: { ...custom, [kind]: { ...custom[kind], [key]: Math.round(value) } } });
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <ToolHeader tool={tool} />

      <section aria-label="Exam rules" className="flex flex-wrap items-end gap-4 rounded-xl border border-border bg-surface p-4">
        <Field label="Exam" htmlFor="psc-preset">
          <select id="psc-preset" value={presetId} onChange={(event) => set({ presetId: event.target.value })} className={cn(controlClass, "w-48")}>
            {PSC_PRESETS.map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
            <option value={CUSTOM_ID}>Custom size</option>
          </select>
        </Field>
        {preset ? (
          <p className="min-w-0 flex-1 text-xs text-muted-foreground">
            {preset.source && (
              <>
                <a href={preset.source.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">{preset.source.label}</a> confirms {preset.source.confirms} (checked {preset.source.checked}).{" "}
              </>
            )}
            {preset.note}
          </p>
        ) : (
          <div className="grid flex-1 grid-cols-3 gap-3 sm:grid-cols-6">
            <NumberField label="Photo width" min={50} max={1000} value={custom.photo.width} onChange={(value) => setCustom("photo", "width", value)} />
            <NumberField label="Photo height" min={50} max={1000} value={custom.photo.height} onChange={(value) => setCustom("photo", "height", value)} />
            <NumberField label="Photo max KB" min={5} max={2000} value={custom.photo.maxKb} onChange={(value) => setCustom("photo", "maxKb", value)} />
            <NumberField label="Sign width" min={50} max={1000} value={custom.signature.width} onChange={(value) => setCustom("signature", "width", value)} />
            <NumberField label="Sign height" min={30} max={1000} value={custom.signature.height} onChange={(value) => setCustom("signature", "height", value)} />
            <NumberField label="Sign max KB" min={5} max={2000} value={custom.signature.maxKb} onChange={(value) => setCustom("signature", "maxKb", value)} />
          </div>
        )}
      </section>

      <div className="overflow-hidden rounded-xl border border-border bg-surface">
        <div role="tablist" aria-label="What to make" className="grid grid-cols-2 border-b border-border">
          {TABS.map((item) => (
            <button
              key={item.id}
              id={`tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              aria-controls={`panel-${item.id}`}
              tabIndex={tab === item.id ? 0 : -1}
              onKeyDown={onTabKey}
              onClick={() => setTab(item.id)}
              className={cn("h-12 text-sm font-medium transition-colors", tab === item.id ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-subtle")}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} className="p-5">
          {tab === "photo" ? <PhotoPanel rule={photoRule} nameAndDate={preset?.nameAndDate ?? true} /> : <SignaturePanel rule={signatureRule} />}
        </div>
      </div>
    </div>
  );
}
