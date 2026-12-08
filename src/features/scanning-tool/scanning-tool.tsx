"use client";

import { Download, Printer, Scan, Settings, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Check, controlClass, Field, NumberField } from "@/components/tool/controls";
import { useFileIntake } from "@/components/tool/dropzone";
import { ToolHeader } from "@/components/tool/tool-header";
import { Button } from "@/components/ui/button";
import { getTool } from "@/config/tools";
import { findAgent, loadSettings, saveSettings, scanPages, type ScannerSettings } from "@/features/image-to-pdf/scanner";
import { ScannerDialog } from "@/features/image-to-pdf/scanner-dialog";
import { ScannerStatus } from "@/features/image-to-pdf/scanner-status";
import { makePage, PageEditDialog, PageGrid, withEdit, type ImagePage } from "@/features/pdf-manager/image-pages";
import { useTask } from "@/features/pdf-manager/shared";
import type { FileKind } from "@/lib/files/validate";
import { dataUrlToCanvas, imageFileToCanvas } from "@/lib/image/canvas";
import { downloadBlob, printPdf } from "@/lib/print";
import { cn, formatBytes } from "@/lib/utils";
import { buildOnePerPage, buildTiled, buildTrueSize, type ScanImage } from "./export";
import { fitPage } from "./fit-page";
import { encodeCanvas, pageFileName, pageFormat, type PageFormat } from "./image-export";
import { IndividualDownload } from "./individual-download";
import { chooseGrid, orientPaper, packShelves, PAPERS, type Orientation } from "./layout";
import { splitScan } from "./split";

const ACCEPTS: FileKind[] = ["jpeg", "png", "webp"];
type Arrangement = "together" | "separate";

/** One scan that was found to hold several items, kept so the split can be undone. */
interface SplitGroup {
  id: string;
  number: number;
  original: ImagePage;
  itemIds: string[];
}

const MM_PER_INCH = 25.4;

async function toJpeg(canvas: HTMLCanvasElement): Promise<ScanImage> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
  if (!blob) throw new Error("Could not read the scan");
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
}

export function ScanningTool() {
  const tool = getTool("scanning-tool")!;
  const [pages, setPages] = useState<ImagePage[]>([]);
  const [editing, setEditing] = useState<number | null>(null);
  const [arrangement, setArrangement] = useState<Arrangement>("separate");
  const [paperId, setPaperId] = useState(PAPERS[0].id);
  const [orientation, setOrientation] = useState<Orientation>("portrait");
  const [perPage, setPerPage] = useState("auto");
  const [margin, setMargin] = useState(10);
  const [spacing, setSpacing] = useState(4);
  const [cutLines, setCutLines] = useState(true);
  const [scanner, setScanner] = useState<ScannerSettings | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [individualOpen, setIndividualOpen] = useState(false);
  const [autoSplit, setAutoSplit] = useState(true);
  /** The resolution each scanned page was made at, by page id. Pictures that were added have none. */
  const [dpis, setDpis] = useState<Record<string, number>>({});
  const [splits, setSplits] = useState<SplitGroup[]>([]);
  const scanNumber = useRef(0);
  const task = useTask();

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage isn't available during prerendering.
    setScanner(loadSettings());
  }, []);

  const paper = useMemo(
    () => orientPaper(PAPERS.find((option) => option.id === paperId) ?? PAPERS[0], orientation),
    [paperId, orientation],
  );

  const aspect = pages.length > 0 ? pages.reduce((sum, page) => sum + page.canvas.width / page.canvas.height, 0) / pages.length : 0.707;
  const grid = useMemo(
    () => chooseGrid({ paper, margin, spacing, perPage: perPage === "auto" ? null : Number(perPage), count: pages.length, aspect }),
    [paper, margin, spacing, perPage, pages.length, aspect],
  );
  /** When every page came off the scanner its real size is known, so the pages can be put together at that size. */
  const realSize = pages.length > 0 && pages.every((page) => dpis[page.id] !== undefined);
  const packed = useMemo(
    () =>
      realSize
        ? packShelves(
            pages.map((page) => ({
              width: (page.canvas.width / dpis[page.id]) * MM_PER_INCH,
              height: (page.canvas.height / dpis[page.id]) * MM_PER_INCH,
            })),
            paper,
            margin,
            spacing,
          )
        : null,
    [realSize, pages, dpis, paper, margin, spacing],
  );
  const sheets =
    arrangement === "separate" ? pages.length : packed ? packed.pages : Math.max(1, Math.ceil(pages.length / Math.max(1, grid.perPage)));

  function update(next: ImagePage[]) {
    setPages(next);
  }

  function clearAll() {
    scanNumber.current = 0;
    setPages([]);
    setSplits([]);
    setDpis({});
  }

  /** Puts the whole scan back in place of the items that were cut out of it. */
  function undoSplit(group: SplitGroup) {
    setPages((current) => {
      const at = current.findIndex((page) => group.itemIds.includes(page.id));
      if (at < 0) return current;
      const rest = current.filter((page) => !group.itemIds.includes(page.id));
      rest.splice(at, 0, group.original);
      return rest;
    });
    setSplits((current) => current.filter((item) => item.id !== group.id));
  }

  const intake = useFileIntake({ accepts: ACCEPTS, multiple: true, paste: true, onFiles: (files) => void addFiles(files) });

  async function addFiles(files: File[]) {
    await task.run("Reading…", async () => {
      const added: ImagePage[] = [];
      for (const file of files) {
        try {
          added.push(makePage(file.name, await imageFileToCanvas(file), false));
        } catch {
          toast.error(`Couldn't read ${file.name}.`);
        }
      }
      setPages((current) => [...current, ...added]);
    });
  }

  async function scan() {
    const saved = scanner ?? loadSettings();
    await task.run("Looking for the scanner…", async (progress) => {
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
      const scanned: ImagePage[] = [];
      const groups: SplitGroup[] = [];
      const resolution: Record<string, number> = {};
      let found = 0;
      for (const url of urls) {
        const canvas = await dataUrlToCanvas(url);
        const number = ++scanNumber.current;
        const whole = makePage(`Scan ${number}.jpg`, canvas, false);
        resolution[whole.id] = settings.dpi;
        // Several things on the glass at once come out as one picture, so look for each and give it its own page.
        const items = autoSplit ? splitScan(canvas) : [];
        if (items.length === 0) {
          scanned.push(whole);
          continue;
        }
        const itemPages = items.map((item, index) => makePage(`Scan ${number} · item ${index + 1} of ${items.length}.jpg`, item, false));
        for (const page of itemPages) resolution[page.id] = settings.dpi;
        groups.push({ id: whole.id, number, original: whole, itemIds: itemPages.map((page) => page.id) });
        scanned.push(...itemPages);
        found += items.length;
      }
      setPages((current) => [...current, ...scanned]);
      setDpis((current) => ({ ...current, ...resolution }));
      setSplits((current) => [...current, ...groups]);
      toast.success(
        found > 0
          ? `${found} items found, each on its own page.`
          : `${scanned.length} page${scanned.length === 1 ? "" : "s"} scanned.`,
      );
    });
  }

  async function makePdf(): Promise<Blob> {
    const scans = await Promise.all(pages.map((page) => toJpeg(page.canvas)));
    const bytes =
      arrangement === "separate"
        ? await buildOnePerPage(scans, paper, margin)
        : realSize
          ? await buildTrueSize(
              scans.map((scan, index) => ({
                ...scan,
                widthMm: (scan.width / dpis[pages[index].id]) * MM_PER_INCH,
                heightMm: (scan.height / dpis[pages[index].id]) * MM_PER_INCH,
              })),
              { paper, margin, spacing, cutLines },
            )
          : await buildTiled(scans, { paper, margin, spacing, perPage: perPage === "auto" ? null : Number(perPage), cutLines });
    return new Blob([bytes.slice().buffer as ArrayBuffer], { type: "application/pdf" });
  }

  async function run(action: (pdf: Blob) => void) {
    await task.run("Making the PDF…", async () => action(await makePdf()));
  }

  /**
   * One scan on its own, as a one-page PDF or as a picture, named by its place in the list. With a size limit it is made
   * no bigger than that, and if that can't be done nothing is saved, so nobody sends a file that is too big without knowing.
   */
  async function downloadPage(page: ImagePage, index: number, format: PageFormat, maxBytes: number | null) {
    const name = pageFileName(index, format);
    await task.run(`Making scan ${index + 1}…`, async () => {
      if (maxBytes !== null) {
        const fitted = await fitPage(page.canvas, format, maxBytes, { paper, margin });
        if (!fitted.fits) {
          toast.error(
            `Couldn't get scan ${index + 1} under ${formatBytes(maxBytes)} as ${pageFormat(format).label}: the smallest it can be is about ${formatBytes(fitted.bytes.length)}. Choose a bigger size${format === "png" ? " or another format" : ""}.`,
          );
          return;
        }
        downloadBlob(new Blob([fitted.bytes.slice().buffer as ArrayBuffer], { type: pageFormat(format).mime }), name);
        const note = fitted.scale < 1 ? `, resolution lowered to ${Math.round(fitted.scale * 100)}%` : fitted.quality < 0.92 && format !== "png" ? ", quality lowered" : "";
        toast.success(`${name} saved at ${formatBytes(fitted.bytes.length)}${note}.`);
        return;
      }
      if (format === "pdf") {
        const bytes = await buildOnePerPage([await toJpeg(page.canvas)], paper, margin);
        downloadBlob(new Blob([bytes.slice().buffer as ArrayBuffer], { type: "application/pdf" }), name);
        return;
      }
      const bytes = await encodeCanvas(page.canvas, format);
      downloadBlob(new Blob([bytes.slice().buffer as ArrayBuffer], { type: pageFormat(format).mime }), name);
    });
  }

  const visibleSplits = splits.filter((group) => group.itemIds.some((id) => pages.some((page) => page.id === id)));
  const editingPage = editing !== null ? pages[editing] : null;
  const ready = pages.length > 0 && !task.busy;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <ToolHeader tool={tool} step={pages.length > 0 ? 1 : 0} />

      <section aria-label="Scan" className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface p-4">
        <Button disabled={task.busy} onClick={() => void scan()}>
          <Scan aria-hidden="true" />
          Scan from device
        </Button>
        <Button variant="ghost" size="icon" aria-label="Scanner settings" onClick={() => setScannerOpen(true)}>
          <Settings aria-hidden="true" />
        </Button>
        <ScannerStatus address={scanner?.address} onSetup={() => setScannerOpen(true)} paused={task.busy} />
        <span className="text-sm text-muted-foreground">or</span>
        <input {...intake.inputProps} aria-label="Choose pictures" />
        <Button variant="secondary" asChild>
          <label htmlFor={intake.inputId} className="cursor-pointer">Choose pictures</label>
        </Button>
        <Check label="Auto-split documents" checked={autoSplit} onChange={setAutoSplit} />
        <p className="basis-full text-xs text-muted-foreground">
          Every scan becomes its own page. Put several cards or papers on the glass together, a little apart, and each is found and given its own
          page. For a card, scan the front, turn it over, then scan the back.
        </p>
        {visibleSplits.length > 0 && (
          <ul aria-label="Split scans" className="flex basis-full flex-wrap gap-2">
            {visibleSplits.map((group) => (
              <li key={group.id} className="flex items-center gap-2 rounded-full border border-border px-3 py-1 text-xs text-muted-foreground">
                Scan {group.number} was split into {group.itemIds.length} items
                <button type="button" onClick={() => undoSplit(group)} className="font-medium text-foreground underline underline-offset-2 hover:no-underline">
                  Undo split
                </button>
              </li>
            ))}
          </ul>
        )}
        {pages.length > 0 && (
          <>
            <span role="status" className="rounded-full border border-border px-3 py-1 text-xs tabular-nums text-muted-foreground">
              {pages.length} {pages.length === 1 ? "scan" : "scans"} · {sheets} {sheets === 1 ? "sheet" : "sheets"}
            </span>
            <Button variant="ghost" className="ml-auto text-danger hover:bg-danger/10 hover:text-danger" onClick={clearAll}>
              <Trash2 aria-hidden="true" />
              Clear all
            </Button>
          </>
        )}
      </section>

      {pages.length === 0 ? (
        <label
          htmlFor={intake.inputId}
          {...intake.dragProps}
          className={cn(
            "flex min-h-64 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-8 text-center transition-colors",
            intake.dragging ? "border-accent-strong bg-accent-soft" : "border-border-strong bg-surface hover:bg-subtle/60",
          )}
        >
          <span className="text-base font-medium">Scan from the scanner, or drop pictures here</span>
          <span className="max-w-xl text-sm text-muted-foreground">
            Each scan becomes a page you can reorder, turn or crop. Arrange them together on one sheet, or give each its own
            page. Everything stays in this browser.
          </span>
        </label>
      ) : (
        <PageGrid pages={pages} accepts={ACCEPTS} onChange={update} onEdit={setEditing} onFiles={(files) => void addFiles(files)} />
      )}

      <section aria-label="Arrangement" className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-4">
        <fieldset className="flex flex-wrap gap-2">
          <legend className="mb-2 text-xs font-medium text-muted-foreground">Arrange the scans</legend>
          {([
            { value: "separate", label: "One page each", hint: "Every scan on its own page" },
            { value: "together", label: "Several on one page", hint: "Fits them onto A4 side by side" },
          ] as const).map((option) => (
            <label
              key={option.value}
              className="flex cursor-pointer flex-col rounded-lg border border-border-strong px-3 py-2 text-sm has-[:checked]:border-accent-strong has-[:checked]:bg-accent-soft has-[:checked]:text-accent-strong"
            >
              <span className="flex items-center gap-2">
                <input
                  type="radio"
                  name="arrangement"
                  className="sr-only"
                  checked={arrangement === option.value}
                  onChange={() => setArrangement(option.value)}
                />
                <span className="font-medium">{option.label}</span>
              </span>
              <span className="mt-0.5 text-xs text-muted-foreground">{option.hint}</span>
            </label>
          ))}
          <Button
            variant="secondary"
            className="h-auto self-stretch px-4"
            disabled={pages.length === 0}
            onClick={() => setIndividualOpen(true)}
          >
            <Download aria-hidden="true" />
            Individual download
          </Button>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="Paper" htmlFor="scan-paper">
            <select id="scan-paper" value={paperId} onChange={(event) => setPaperId(event.target.value)} className={controlClass}>
              {PAPERS.map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Orientation" htmlFor="scan-orientation">
            <select
              id="scan-orientation"
              value={orientation}
              onChange={(event) => setOrientation(event.target.value as Orientation)}
              className={controlClass}
            >
              <option value="portrait">Portrait</option>
              <option value="landscape">Landscape</option>
            </select>
          </Field>
          {arrangement === "together" && !realSize && (
            <Field label="Scans per page" htmlFor="scan-per-page">
              <select id="scan-per-page" value={perPage} onChange={(event) => setPerPage(event.target.value)} className={controlClass}>
                <option value="auto">Fit them all</option>
                {[1, 2, 3, 4, 6, 8, 9].map((value) => (
                  <option key={value} value={value}>{value} per page</option>
                ))}
              </select>
            </Field>
          )}
          <NumberField label="Page margin (mm)" min={0} max={30} value={margin} onChange={setMargin} />
          {arrangement === "together" && <NumberField label="Gap (mm)" min={0} max={20} value={spacing} onChange={setSpacing} />}
        </div>

        {arrangement === "together" && (
          <div className="flex flex-wrap items-center gap-4">
            <Check label="Cut lines around each scan" checked={cutLines} onChange={setCutLines} />
            <p className="text-xs text-muted-foreground tabular-nums" role="status">
              {realSize
                ? `At real size on ${paper.label} ${orientation}, ${sheets} ${sheets === 1 ? "sheet" : "sheets"}.`
                : `${grid.cols} × ${grid.rows} on ${paper.label} ${orientation}.`}
            </p>
          </div>
        )}
      </section>

      {task.progress}

      <section aria-label="Export" className="sticky bottom-3 z-20 flex flex-wrap items-center gap-3 glass rounded-xl border border-border p-4 shadow-lg">
        <Button disabled={!ready} onClick={() => void run(printPdf)}>
          <Printer aria-hidden="true" />
          Print
        </Button>
        <Button variant="secondary" disabled={!ready} onClick={() => void run((pdf) => downloadBlob(pdf, "scans.pdf"))}>
          <Download aria-hidden="true" />
          Download PDF
        </Button>
        <p className="ml-auto text-xs text-muted-foreground">Download PDF joins every scan. Each scan also has its own download under it. Print at 100%, no scaling, to keep the scans true size.</p>
      </section>

      <IndividualDownload open={individualOpen} onOpenChange={setIndividualOpen} pages={pages} busy={task.busy} onDownload={downloadPage} />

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
    </div>
  );
}
