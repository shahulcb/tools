"use client";

import { Camera, FileDown, Plus, Scan, Settings, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { controlClass, Field } from "@/components/tool/controls";
import { Dropzone, useFileIntake } from "@/components/tool/dropzone";
import { Button } from "@/components/ui/button";
import { WebcamDialog } from "@/features/passport-photo-creator/webcam-dialog";
import { findAgent, loadSettings, saveSettings, scanPages, type ScannerSettings } from "@/features/image-to-pdf/scanner";
import { ScannerDialog } from "@/features/image-to-pdf/scanner-dialog";
import { ScannerStatus } from "@/features/image-to-pdf/scanner-status";
import { dataUrlToCanvas } from "@/lib/image/canvas";
import type { OutputFile } from "@/lib/download";
import { detectKind, type FileKind } from "@/lib/files/validate";
import { imageFileToCanvas } from "@/lib/image/canvas";
import { mergeSources } from "@/lib/pdf/edit";
import type { Orientation, PageSizeOption } from "@/lib/pdf/geometry";
import { formatBytes } from "@/lib/utils";
import { makePage, PageEditDialog, PageGrid, withEdit, type ImagePage } from "../image-pages";
import { pdfFileName } from "../page-edit";
import { OptionGroup, Panel, pdfOutput, Result, useQueue, useTask } from "../shared";
import { useSizeLimit } from "../size-limit";

const ACCEPTS: FileKind[] = ["jpeg", "png", "webp"];
const QUALITY = 0.92;
const MARGINS = { none: 0, small: 10, large: 20 } as const;

const PAGE_SIZES: { value: PageSizeOption; label: string }[] = [
  { value: "a4", label: "A4 (210 × 297 mm)" },
  { value: "a5", label: "A5 (148 × 210 mm)" },
  { value: "a3", label: "A3 (297 × 420 mm)" },
  { value: "letter", label: "Letter (8.5 × 11 in)" },
  { value: "legal", label: "Legal (8.5 × 14 in)" },
  { value: "image", label: "Same as the picture" },
];

/** Kilobytes per page. 0 means no limit. */
const SIZE_LIMITS = [0, 50, 100, 150, 200, 300, 500, 1024];
/** Room kept in each page's budget for the PDF's own structure. */
const PAGE_OVERHEAD_BYTES = 2048;

function limitLabel(kb: number) {
  if (kb === 0) return "No limit (best quality)";
  return `${kb >= 1024 ? `${kb / 1024} MB` : `${kb} KB`} × total pages`;
}

/** Where extra pages come from: the webcam, or a scanner through a local agent. */
export type CaptureSource = "camera" | "device";

export function ImageToPdfOperation({ capture = "camera" }: { capture?: CaptureSource } = {}) {
  const [pages, setPages] = useState<ImagePage[]>([]);
  const [pageSize, setPageSize] = useState<PageSizeOption>("a4");
  const [orientation, setOrientation] = useState<Orientation>("auto");
  const [margin, setMargin] = useState<keyof typeof MARGINS>("small");
  const [limitKb, setLimitKb] = useState(150);
  const [fileName, setFileName] = useState("images-to-pdf");
  const [output, setOutput] = useState<"one" | "each">("one");
  const [editing, setEditing] = useState<number | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanner, setScanner] = useState<ScannerSettings | null>(null);
  const [result, setResult] = useState<OutputFile[] | null>(null);
  const limit = useSizeLimit();
  const task = useTask();
  const enqueue = useQueue();

  function update(next: ImagePage[]) {
    setPages(next);
    setResult(null);
  }

  async function add(files: File[]) {
    setResult(null);
    await task.run("Reading images…", async (progress) => {
      const loaded: ImagePage[] = [];
      for (const [index, file] of files.entries()) {
        progress(index / files.length);
        try {
          const kind = detectKind(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
          loaded.push(makePage(file.name, await imageFileToCanvas(file), kind === "png"));
        } catch (error) {
          if (files.length === 1) throw error;
          toast.error(`Couldn't read ${file.name}, so it was left out.`);
        }
      }
      setPages((previous) => [...previous, ...loaded]);
    });
  }

  const onFiles = (files: File[]) => void enqueue(() => add(files));

  // Read after mount, because the server has no access to this browser's saved settings.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage isn't available during prerendering.
    setScanner(loadSettings());
  }, []);

  /** Pulls pages from the scanner and drops them straight into the list. */
  async function scan() {
    const saved = scanner ?? loadSettings();
    await task.run("Looking for the scanner…", async (progress) => {
      // The agent is found automatically, so there is nothing to set up on a normal counter.
      const address = await findAgent(saved.address);
      if (!address) {
        toast.error("No scanner agent is running on this computer. Install it, or set its address.");
        setScannerOpen(true);
        return;
      }
      const settings = { ...saved, address };
      if (address !== saved.address) {
        setScanner(settings);
        saveSettings(settings);
      }
      progress(null, "Scanning…");

      let urls: string[];
      try {
        urls = await scanPages(settings);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Couldn't scan.");
        setScannerOpen(true);
        return;
      }
      const scanned = await Promise.all(
        urls.map(async (url, index) => makePage(`Scan ${pages.length + index + 1}.jpg`, await dataUrlToCanvas(url), false)),
      );
      setPages((previous) => [...previous, ...scanned]);
      setResult(null);
      toast.success(`${scanned.length} page${scanned.length === 1 ? "" : "s"} scanned.`);
    });
  }

  const captureButton =
    capture === "camera" ? (
      <Button variant="secondary" onClick={() => setCameraOpen(true)}>
        <Camera aria-hidden="true" />
        Scan from camera
      </Button>
    ) : (
      <>
        <Button variant="secondary" disabled={task.busy} onClick={() => void scan()}>
          <Scan aria-hidden="true" />
          Scan from device
        </Button>
        <Button variant="ghost" size="icon" aria-label="Scanner settings" onClick={() => setScannerOpen(true)}>
          <Settings aria-hidden="true" />
        </Button>
        <ScannerStatus address={scanner?.address} onSetup={() => setScannerOpen(true)} paused={task.busy} />
      </>
    );
  const toolbarIntake = useFileIntake({ accepts: ACCEPTS, multiple: true, onFiles, paste: pages.length > 0 });

  function imageOptions() {
    return {
      pageSize,
      orientation,
      marginMm: pageSize === "image" ? 0 : MARGINS[margin],
      quality: QUALITY,
      maxImageBytes: limitKb ? Math.max(4096, limitKb * 1024 - PAGE_OVERHEAD_BYTES) : null,
    };
  }

  async function convert() {
    const name = pdfFileName(fileName);
    await task.run("Making the PDF…", async (progress) => {
      const asSource = (page: ImagePage) => ({ kind: "image" as const, canvas: page.canvas, lossless: page.lossless });
      if (output === "each") {
        const files: OutputFile[] = [];
        for (const [index, page] of pages.entries()) {
          progress(index / pages.length);
          const bytes = await mergeSources([asSource(page)], imageOptions());
          const fitted = await limit.fit(bytes, progress);
          files.push(pdfOutput(pdfFileName(page.name.replace(/\.[^.]+$/, "")), fitted.bytes));
        }
        setResult(files);
        return;
      }
      const bytes = await mergeSources(pages.map(asSource), imageOptions(), (done) => progress(done / pages.length));
      const fitted = await limit.fit(bytes, progress);
      setResult([pdfOutput(name, fitted.bytes)]);
    });
  }

  const count = pages.length;
  const target = limitKb * 1024 * Math.max(1, count);
  const actual = result?.[0]?.bytes.length ?? 0;
  const editingPage = editing !== null ? pages[editing] : null;

  return (
    <div className="flex flex-col gap-4">
      {count === 0 ? (
        <>
          <Dropzone accepts={ACCEPTS} multiple onFiles={onFiles} />
          <div className="flex flex-wrap items-center justify-center gap-3 text-sm text-muted-foreground">
            or
            {captureButton}
          </div>
          {capture === "device" && (
            <p className="text-center text-xs text-muted-foreground">
              Needs a scan agent installed once on this computer. It is found automatically.{" "}
              <button type="button" onClick={() => setScannerOpen(true)} className="underline underline-offset-2">
                What&apos;s this?
              </button>
            </p>
          )}
        </>
      ) : (
        <Panel>
          <div className="flex flex-wrap items-center gap-2">
            <input {...toolbarIntake.inputProps} aria-label="Add more files" />
            <Button variant="secondary" asChild>
              <label htmlFor={toolbarIntake.inputId} className="cursor-pointer">
                <Plus aria-hidden="true" />
                Add more files
              </label>
            </Button>
            {captureButton}
            <span className="rounded-full border border-border px-3 py-1 text-xs tabular-nums text-muted-foreground" role="status">
              {count} {count === 1 ? "image" : "images"}
            </span>
            <Button
              variant="ghost"
              className="ml-auto text-danger hover:bg-danger/10 hover:text-danger"
              onClick={() => {
                update([]);
                toast.info("All images were removed.");
              }}
            >
              <Trash2 aria-hidden="true" />
              Clear all
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Drag a thumbnail to reorder pages. Click a thumbnail to crop or rotate it.</p>
        </Panel>
      )}

      {count > 0 && <PageGrid pages={pages} accepts={ACCEPTS} onChange={update} onEdit={setEditing} onFiles={onFiles} />}

      <Panel>
        <OptionGroup
          label="Output"
          value={output}
          onChange={(value) => { setOutput(value); setResult(null); }}
          options={[
            { value: "one", label: "Combine all into one PDF" },
            { value: "each", label: "One PDF for each image" },
          ]}
        />
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="PDF page size" htmlFor="pdf-page-size">
            <select id="pdf-page-size" value={pageSize} onChange={(event) => { setPageSize(event.target.value as PageSizeOption); setResult(null); }} className={controlClass}>
              {PAGE_SIZES.map((size) => (
                <option key={size.value} value={size.value}>
                  {size.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Max size per page" htmlFor="pdf-size-limit">
            <select id="pdf-size-limit" value={limitKb} onChange={(event) => { setLimitKb(Number(event.target.value)); setResult(null); }} className={controlClass}>
              {SIZE_LIMITS.map((kb) => (
                <option key={kb} value={kb}>
                  {limitLabel(kb)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Output file name" htmlFor="pdf-file-name">
            <div className="flex items-center gap-1.5">
              <input
                id="pdf-file-name"
                type="text"
                value={fileName}
                spellCheck={false}
                onChange={(event) => { setFileName(event.target.value); setResult(null); }}
                className={`${controlClass} min-w-0 flex-1`}
              />
              <span className="text-sm text-muted-foreground">.pdf</span>
            </div>
          </Field>
        </div>
        {pageSize !== "image" && (
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Orientation" htmlFor="pdf-orientation">
              <select id="pdf-orientation" value={orientation} onChange={(event) => { setOrientation(event.target.value as Orientation); setResult(null); }} className={controlClass}>
                <option value="auto">Match each picture</option>
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </Field>
            <Field label="Margin" htmlFor="pdf-margin">
              <select id="pdf-margin" value={margin} onChange={(event) => { setMargin(event.target.value as keyof typeof MARGINS); setResult(null); }} className={controlClass}>
                <option value="none">None</option>
                <option value="small">Small (10 mm)</option>
                <option value="large">Large (20 mm)</option>
              </select>
            </Field>
          </div>
        )}
        <p className="rounded-lg bg-subtle px-3 py-2 text-sm text-muted-foreground" data-testid="target-size">
          {limitKb ? (
            <>
              Target size: <strong className="text-foreground">{limitLabel(limitKb).replace(" × total pages", "")}</strong> ×{" "}
              <strong className="text-foreground">{count}</strong> {count === 1 ? "page" : "pages"} ={" "}
              <strong className="text-foreground">~{formatBytes(target)}</strong> maximum output.
            </>
          ) : (
            "No size limit. Pictures keep their full quality, and photos taken as PNG stay lossless."
          )}
        </p>
        <p className="text-xs text-muted-foreground">Photos are turned upright automatically, using the rotation saved by the camera.</p>
        {limit.node}
      </Panel>

      {task.progress}
      {result ? (
        <Result
          files={result}
          zipName="images.zip"
          summary={
            <>
              {count} {count === 1 ? "page" : "pages"}.
              {limitKb > 0 &&
                (actual <= target
                  ? ` Within the ${formatBytes(target)} target.`
                  : ` Still over the ${formatBytes(target)} target, even at the lowest quality. Crop the pictures or choose a larger size.`)}
            </>
          }
          onReset={() => update([])}
        />
      ) : (
        <Button className="h-11 w-full text-base" disabled={count === 0 || task.busy} onClick={() => void convert()}>
          <FileDown aria-hidden="true" />
          Convert to PDF
        </Button>
      )}

      {editingPage && (
        <PageEditDialog
          key={editingPage.id}
          page={editingPage}
          pageNumber={editing! + 1}
          onClose={() => setEditing(null)}
          onApply={(edit) => {
            update(pages.map((page, index) => (index === editing ? withEdit(page, edit) : page)));
            setEditing(null);
          }}
        />
      )}

      {scanner && (
        <ScannerDialog
          open={scannerOpen}
          onOpenChange={setScannerOpen}
          settings={scanner}
          onSave={(next) => {
            setScanner(next);
            saveSettings(next);
            setScannerOpen(false);
            toast.success("Scanner settings saved.");
          }}
        />
      )}

      {cameraOpen && (
        <WebcamDialog
          facing="environment"
          title="Scan from camera"
          description="Hold the document flat in good light, filling the frame. Crop it afterwards if needed. The picture stays on this device."
          onClose={() => setCameraOpen(false)}
          onCapture={(canvas) => {
            setCameraOpen(false);
            update([...pages, makePage(`Camera scan ${pages.length + 1}.jpg`, canvas, false)]);
          }}
        />
      )}
    </div>
  );
}
