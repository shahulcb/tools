"use client";

import {
  ChevronLeft, ChevronRight, Copy, ClipboardPaste, Download, Check,
  FolderOpen, PenLine, Redo2, Trash2, Undo2, User,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { controlClass } from "@/components/tool/controls";
import { useFileIntake } from "@/components/tool/dropzone";
import { ToolHeader } from "@/components/tool/tool-header";
import { Button } from "@/components/ui/button";
import { getTool } from "@/config/tools";
import { useTask } from "@/features/pdf-manager/shared";
import { detectKind } from "@/lib/files/validate";
import { imageFileToCanvas } from "@/lib/image/canvas";
import { compressToLimit } from "@/lib/pdf/compress";
import { mergeSources, type MergeSource } from "@/lib/pdf/edit";
import { POINTS_PER_MM } from "@/lib/pdf/geometry";
import { PdfRenderer } from "@/lib/pdf/render";
import { downloadBlob } from "@/lib/print";
import { cn, formatBytes } from "@/lib/utils";
import { PDF_TYPES, SIZE_PRESETS, type PdfTypeOption } from "./config";
import { buildSignedPdf, type Stamp } from "./export";
import { PageEditor, type StampItem, type StampKind } from "./page-editor";
import { prepareSignature } from "./signature";

const ACCEPTS = ["pdf", "jpeg", "png", "webp"] as const;
const PREVIEW_WIDTH = 1100;
const NUDGE_MM = 1;

interface StampImage {
  url: string;
  png: Uint8Array;
  ratio: number;
}

interface Loaded {
  bytes: Uint8Array;
  renderer: PdfRenderer;
  pageCount: number;
  /** Page sizes in millimetres. */
  sizes: { widthMm: number; heightMm: number }[];
}

async function toPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Could not read the picture");
  return new Uint8Array(await blob.arrayBuffer());
}

export function PdfSignerTool() {
  const tool = getTool("pdf-signer")!;
  const [typeId, setTypeId] = useState<PdfTypeOption["id"]>("uti-pan");
  const [sizeId, setSizeId] = useState("custom");
  const [customKb, setCustomKb] = useState("300");
  const [unit, setUnit] = useState<"KB" | "MB">("KB");

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [page, setPage] = useState(0);
  const [pageCanvas, setPageCanvas] = useState<HTMLCanvasElement | null>(null);
  const [images, setImages] = useState<Record<StampKind, StampImage | null>>({ photo: null, signature: null });

  const [items, setItems] = useState<StampItem[]>([]);
  const [past, setPast] = useState<StampItem[][]>([]);
  const [future, setFuture] = useState<StampItem[][]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const clipboard = useRef<StampItem | null>(null);
  const task = useTask();

  const pdfType = PDF_TYPES.find((option) => option.id === typeId)!;
  const size = loaded?.sizes[page] ?? { widthMm: 210, heightMm: 297 };
  const onThisPage = items.filter((item) => item.page === page);

  /** Replaces the stamps and remembers the previous set, so it can be undone. */
  const commit = useCallback((next: StampItem[] | ((current: StampItem[]) => StampItem[])) => {
    setItems((current) => {
      const value = typeof next === "function" ? next(current) : next;
      setPast((stack) => [...stack.slice(-49), current]);
      setFuture([]);
      return value;
    });
  }, []);

  function undo() {
    setPast((stack) => {
      if (stack.length === 0) return stack;
      const previous = stack[stack.length - 1];
      setItems((current) => {
        setFuture((forward) => [current, ...forward]);
        return previous;
      });
      return stack.slice(0, -1);
    });
  }

  function redo() {
    setFuture((stack) => {
      if (stack.length === 0) return stack;
      setItems((current) => {
        setPast((back) => [...back, current]);
        return stack[0];
      });
      return stack.slice(1);
    });
  }

  // Draw whichever page is showing.
  useEffect(() => {
    if (!loaded) return;
    let cancelled = false;
    void loaded.renderer.render(page, { width: PREVIEW_WIDTH }).then((canvas) => {
      if (!cancelled) setPageCanvas(canvas);
    });
    return () => {
      cancelled = true;
    };
  }, [loaded, page]);

  useEffect(() => () => void loaded?.renderer.destroy(), [loaded]);

  async function load(files: File[]) {
    await task.run("Opening…", async () => {
      const sources: MergeSource[] = [];
      for (const file of files) {
        const kind = detectKind(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
        if (kind === "pdf") sources.push({ kind: "pdf", bytes: new Uint8Array(await file.arrayBuffer()) });
        else sources.push({ kind: "image", canvas: await imageFileToCanvas(file), lossless: kind === "png" });
      }
      if (sources.length === 0) return;
      const bytes = await mergeSources(sources, { pageSize: "a4", orientation: "auto", marginMm: 0, quality: 0.95 });
      await loaded?.renderer.destroy();
      const renderer = await PdfRenderer.open(bytes);
      const pageCount = renderer.pageCount;
      const sizes = await Promise.all(
        Array.from({ length: pageCount }, async (_, index) => {
          const { width, height } = await renderer.pageSize(index);
          return { widthMm: width / POINTS_PER_MM, heightMm: height / POINTS_PER_MM };
        }),
      );
      setLoaded({ bytes, renderer, pageCount, sizes });
      setPage(0);
      setItems([]);
      setPast([]);
      setFuture([]);
      setSelectedId(null);
    });
  }

  const intake = useFileIntake({ accepts: [...ACCEPTS], multiple: true, paste: true, onFiles: (files) => void load(files) });
  const photoIntake = useFileIntake({ accepts: ["jpeg", "png", "webp"], multiple: false, onFiles: ([file]) => void pickImage("photo", file) });
  const signIntake = useFileIntake({ accepts: ["jpeg", "png", "webp"], multiple: false, onFiles: ([file]) => void pickImage("signature", file) });

  async function pickImage(kind: StampKind, file: File) {
    try {
      const picture = await imageFileToCanvas(file);
      // A signature is trimmed to its ink and stamped without the paper around it; a photo is used as it is.
      const cutout = kind === "signature" ? prepareSignature(picture) : null;
      if (kind === "signature" && !cutout) toast.info("Couldn't find the signature's ink, so the whole picture is used.");
      const canvas = cutout ?? picture;
      const png = await toPng(canvas);
      const url = URL.createObjectURL(new Blob([png.slice().buffer as ArrayBuffer], { type: "image/png" }));
      const image = { url, png, ratio: canvas.width / canvas.height };
      setImages((current) => {
        if (current[kind]) URL.revokeObjectURL(current[kind]!.url);
        return { ...current, [kind]: image };
      });
      addStamps(kind, image);
    } catch {
      toast.error(`Couldn't open ${file.name}.`);
    }
  }

  /** Drops the stamp at this PDF type's spots, keeping the picture's shape. */
  function addStamps(kind: StampKind, image: StampImage) {
    const spots = kind === "photo" ? pdfType.photo : pdfType.signature;
    const added = spots.map((spot) => ({
      id: crypto.randomUUID(),
      kind,
      page,
      xMm: spot.xMm,
      yMm: spot.yMm,
      widthMm: spot.widthMm,
      heightMm: spot.widthMm / image.ratio,
      rotation: 0,
    }));
    commit((current) => [...current, ...added]);
    setSelectedId(added[added.length - 1]?.id ?? null);
  }

  function place(kind: StampKind) {
    const image = images[kind];
    if (image) addStamps(kind, image);
    else document.getElementById(kind === "photo" ? photoIntake.inputId : signIntake.inputId)?.click();
  }

  function update(id: string, patch: Partial<StampItem>, isCommit: boolean) {
    if (isCommit) {
      setPast((stack) => [...stack.slice(-49), items]);
      setFuture([]);
      return;
    }
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  const selected = items.find((item) => item.id === selectedId) ?? null;

  function remove() {
    if (!selectedId) return;
    commit((current) => current.filter((item) => item.id !== selectedId));
    setSelectedId(null);
  }

  function paste() {
    const copied = clipboard.current;
    if (!copied) return;
    const added = { ...copied, id: crypto.randomUUID(), page, xMm: copied.xMm + 4, yMm: copied.yMm + 4 };
    commit((current) => [...current, added]);
    setSelectedId(added.id);
  }

  // Keyboard shortcuts, as listed in the tips.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName)) return;
      const meta = event.metaKey || event.ctrlKey;
      if (meta && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (meta && event.key.toLowerCase() === "c" && selected) {
        clipboard.current = selected;
        toast.success("Copied. Paste it here or on another page.");
        return;
      }
      if (meta && event.key.toLowerCase() === "v") {
        event.preventDefault();
        paste();
        return;
      }
      if (event.key === "Escape") return setSelectedId(null);
      if ((event.key === "Delete" || event.key === "Backspace") && selected) {
        event.preventDefault();
        return remove();
      }
      const moves: Record<string, [number, number]> = {
        ArrowLeft: [-NUDGE_MM, 0], ArrowRight: [NUDGE_MM, 0], ArrowUp: [0, -NUDGE_MM], ArrowDown: [0, NUDGE_MM],
      };
      const move = moves[event.key];
      if (move && selected) {
        event.preventDefault();
        const step = event.shiftKey ? 5 : 1;
        commit((current) =>
          current.map((item) =>
            item.id === selected.id ? { ...item, xMm: item.xMm + move[0] * step, yMm: item.yMm + move[1] * step } : item,
          ),
        );
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const maxBytes = useMemo(() => {
    const preset = SIZE_PRESETS.find((option) => option.id === sizeId);
    if (!preset) return null;
    if (preset.id === "custom") {
      const value = Number(customKb);
      return Number.isFinite(value) && value > 0 ? Math.round(value * (unit === "MB" ? 1024 * 1024 : 1024)) : null;
    }
    return preset.kb ? preset.kb * 1024 : null;
  }, [sizeId, customKb, unit]);

  async function download() {
    if (!loaded) return;
    await task.run("Signing…", async (progress) => {
      const stamps: Stamp[] = items.flatMap((item) => {
        const image = images[item.kind];
        return image ? [{ ...item, image: image.png }] : [];
      });
      let bytes = await buildSignedPdf(loaded.bytes, stamps);
      if (maxBytes) {
        const fitted = await compressToLimit(bytes, maxBytes, { preserveText: true }, (step, total) => progress(step / total, "Fitting under the size limit…"));
        bytes = fitted.bytes;
        if (!fitted.fits) toast.info(`Couldn't get under ${formatBytes(maxBytes)}. Saved the smallest version, ${formatBytes(bytes.length)}.`);
      }
      downloadBlob(new Blob([bytes.slice().buffer as ArrayBuffer], { type: "application/pdf" }), "signed.pdf");
    });
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <ToolHeader tool={tool} step={items.length > 0 ? 2 : loaded ? 1 : 0} />

      <section aria-label="Document" className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs font-medium text-muted-foreground">PDF type</span>
          <div className="flex rounded-lg border border-border-strong p-0.5">
            {PDF_TYPES.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={typeId === option.id}
                onClick={() => setTypeId(option.id)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                  typeId === option.id ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-subtle",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>

          <input {...intake.inputProps} aria-label="Choose PDF or images" />
          <Button variant="secondary" asChild>
            <label htmlFor={intake.inputId} className="cursor-pointer">
              <FolderOpen aria-hidden="true" />
              Choose PDF / images
            </label>
          </Button>

          <span className="ml-auto text-xs font-medium text-muted-foreground">File size</span>
          <select aria-label="File size" value={sizeId} onChange={(event) => setSizeId(event.target.value)} className={cn(controlClass, "w-36")}>
            {SIZE_PRESETS.map((option) => (
              <option key={option.id} value={option.id}>{option.label}</option>
            ))}
          </select>
          {sizeId === "custom" && (
            <>
              <input
                aria-label="Maximum size"
                inputMode="decimal"
                value={customKb}
                onChange={(event) => setCustomKb(event.target.value.replace(/[^\d.]/g, ""))}
                className={cn(controlClass, "w-20")}
              />
              <select aria-label="Size unit" value={unit} onChange={(event) => setUnit(event.target.value as "KB" | "MB")} className={controlClass}>
                <option value="KB">KB</option>
                <option value="MB">MB</option>
              </select>
            </>
          )}
          <Button disabled={!loaded || task.busy} onClick={() => void download()}>
            <Download aria-hidden="true" />
            Download signed PDF
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">Choose the PDF type, then choose the PDF files.</p>
        <p className="text-xs text-muted-foreground">
          A smaller file size turns the pages into compressed pictures: the form looks the same, but its text can no longer be
          selected or searched.
        </p>
      </section>

      <input {...photoIntake.inputProps} aria-label="Choose a photo" />
      <input {...signIntake.inputProps} aria-label="Choose a signature" />

      {!loaded ? (
        <label
          htmlFor={intake.inputId}
          {...intake.dragProps}
          className={cn(
            "flex min-h-80 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-8 text-center transition-colors",
            intake.dragging ? "border-accent-strong bg-accent-soft" : "border-border-strong bg-surface hover:bg-subtle/60",
          )}
        >
          <span className="text-base font-medium">Choose or drop PDF files or pictures (JPG, PNG, WEBP) here</span>
          <span className="max-w-xl text-sm text-muted-foreground">
            Pictures chosen together become the pages of one document, in file-name order (page 1 first). Your files, photos and
            signatures stay in this browser. Nothing is uploaded to the server.
          </span>
        </label>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_16rem]">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface p-2">
              <Button variant="ghost" size="icon" aria-label="Previous page" disabled={page === 0} onClick={() => setPage(page - 1)}>
                <ChevronLeft aria-hidden="true" />
              </Button>
              <span className="text-sm font-medium tabular-nums" role="status">Page {page + 1} of {loaded.pageCount}</span>
              <Button variant="ghost" size="icon" aria-label="Next page" disabled={page >= loaded.pageCount - 1} onClick={() => setPage(page + 1)}>
                <ChevronRight aria-hidden="true" />
              </Button>

              <Button className="ml-2" onClick={() => place("photo")}>
                <User aria-hidden="true" />
                {pdfType.photo.length > 1 ? "Photo (both boxes)" : "Photo"}
              </Button>
              <Button onClick={() => place("signature")}>
                <PenLine aria-hidden="true" />
                Sign
              </Button>

              <div className="ml-auto flex items-center gap-1">
                <Button variant="ghost" size="icon" aria-label="Undo" disabled={past.length === 0} onClick={undo}>
                  <Undo2 aria-hidden="true" />
                </Button>
                <Button variant="ghost" size="icon" aria-label="Redo" disabled={future.length === 0} onClick={redo}>
                  <Redo2 aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Copy"
                  disabled={!selected}
                  onClick={() => {
                    if (selected) clipboard.current = selected;
                  }}
                >
                  <Copy aria-hidden="true" />
                </Button>
                <Button variant="ghost" size="icon" aria-label="Paste" onClick={paste}>
                  <ClipboardPaste aria-hidden="true" />
                </Button>
                <Button variant="ghost" size="icon" aria-label="Remove" disabled={!selected} onClick={remove}>
                  <Trash2 aria-hidden="true" />
                </Button>
                <Button onClick={() => setSelectedId(null)}>
                  <Check aria-hidden="true" />
                  Done
                </Button>
              </div>
            </div>

            <PageEditor
              canvas={pageCanvas}
              pageWidthMm={size.widthMm}
              pageHeightMm={size.heightMm}
              items={onThisPage}
              images={{ photo: images.photo?.url ?? null, signature: images.signature?.url ?? null }}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onChange={update}
            />
            {task.progress}
          </div>

          <aside className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-4">
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">On this page</h2>
              {onThisPage.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">Nothing added yet.</p>
              ) : (
                <ul className="mt-2 flex flex-col gap-1">
                  {onThisPage.map((item, index) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(item.id)}
                        className={cn(
                          "w-full rounded-lg px-2 py-1.5 text-left text-sm transition-colors",
                          item.id === selectedId ? "bg-accent-soft text-accent-strong" : "hover:bg-subtle",
                        )}
                      >
                        {item.kind === "photo" ? "Photo" : "Signature"} {index + 1}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="border-t border-border pt-3">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Tips</h2>
              <ul className="mt-2 flex flex-col gap-1.5 text-xs text-muted-foreground">
                <li>Drag to move, drag the corner to resize and the round handle to rotate.</li>
                <li>Ctrl+C / Ctrl+V copy and paste, also onto another page.</li>
                <li>Del removes, arrows nudge.</li>
                <li>Shift while resizing stretches freely; while rotating, 15° steps.</li>
                <li>Ctrl+Z undoes, Esc closes.</li>
                <li>The signature always stays above the photo.</li>
              </ul>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
