const RENDER_DPI = 300;
const MAX_DIMENSION = 5000;

/** Thrown when the user dismisses the password prompt. */
export class PdfCancelledError extends Error {}

/** Called when a PDF needs a password. Resolve to null to cancel. */
export type AskPassword = (wrongAttempt: boolean) => Promise<string | null>;

let workerStarted = false;

export interface RenderedPdf {
  pages: HTMLCanvasElement[];
  totalPages: number;
  /** Text on the first page, for recognising the document. Empty for scanned PDFs. */
  firstPageText: string;
  /** The text of each rendered page, in order. Scans and image-only pages give an empty string. */
  pageTexts: string[];
}

/** Served from this app, so no PDF data or font requests go elsewhere. */
const ASSETS = { standardFontDataUrl: "/vendor/pdfjs/standard_fonts/", cMapUrl: "/vendor/pdfjs/cmaps/", cMapPacked: true };

/** pdf.js, with its worker started once and shared. */
export async function getPdfjs() {
  const pdfjs = await import("pdfjs-dist");
  if (!workerStarted) {
    pdfjs.GlobalWorkerOptions.workerPort = new Worker(
      new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url),
      { type: "module" },
    );
    workerStarted = true;
  }
  return pdfjs;
}

/** Renders the first `maxPages` pages to canvases at print resolution. */
export async function renderPdfPages(file: File, askPassword: AskPassword, maxPages = 6): Promise<RenderedPdf> {
  const pdfjs = await getPdfjs();

  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), ...ASSETS });
  let cancelled = false;
  task.onPassword = (provide: (password: string) => void, reason: number) => {
    void askPassword(reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD).then((password) => {
      if (password === null) {
        cancelled = true;
        void task.destroy();
      } else {
        provide(password);
      }
    });
  };

  try {
    const document = await task.promise;
    const pages: HTMLCanvasElement[] = [];
    let firstPageText = "";
    const pageTexts: string[] = [];
    for (let number = 1; number <= Math.min(document.numPages, maxPages); number++) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      const pageText = content.items.map((item) => ("str" in item ? item.str : "")).join(" ");
      pageTexts.push(pageText);
      if (number === 1) firstPageText = pageText;
      const unit = page.getViewport({ scale: 1 });
      const scale = Math.min(RENDER_DPI / 72, MAX_DIMENSION / Math.max(unit.width, unit.height));
      const viewport = page.getViewport({ scale });
      const canvas = window.document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport }).promise;
      page.cleanup();
      pages.push(canvas);
    }
    const totalPages = document.numPages;
    await task.destroy();
    return { pages, totalPages, firstPageText, pageTexts };
  } catch (error) {
    if (cancelled) throw new PdfCancelledError();
    throw error;
  }
}

type PdfjsTask = ReturnType<Awaited<ReturnType<typeof getPdfjs>>["getDocument"]>;
type PdfjsDocument = Awaited<PdfjsTask["promise"]>;

/** Renders pages of an already-decrypted PDF on demand, for previews and image export. */
export class PdfRenderer {
  private constructor(
    private task: PdfjsTask,
    private document: PdfjsDocument,
  ) {}

  static async open(bytes: Uint8Array): Promise<PdfRenderer> {
    const pdfjs = await getPdfjs();
    const task = pdfjs.getDocument({ data: bytes.slice(), ...ASSETS });
    return new PdfRenderer(task, await task.promise);
  }

  get pageCount() {
    return this.document.numPages;
  }

  /** Page size in points, as displayed (after the page's own rotation). */
  async pageSize(index: number) {
    const viewport = (await this.document.getPage(index + 1)).getViewport({ scale: 1 });
    return { width: viewport.width, height: viewport.height };
  }

  /** Renders a page so its width is `width` pixels, or at `dpi` when given. */
  async render(index: number, size: { width: number } | { dpi: number }, rotation = 0): Promise<HTMLCanvasElement> {
    const page = await this.document.getPage(index + 1);
    const unit = page.getViewport({ scale: 1, rotation: page.rotate + rotation });
    const scale = "dpi" in size ? size.dpi / 72 : size.width / unit.width;
    const viewport = page.getViewport({ scale, rotation: page.rotate + rotation });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas is not available");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, viewport }).promise;
    page.cleanup();
    return canvas;
  }

  /** Await this before opening another document, since pdf.js shares one worker between them. */
  destroy(): Promise<void> {
    return this.task.destroy();
  }
}
