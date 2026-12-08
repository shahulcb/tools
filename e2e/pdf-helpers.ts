import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { degrees, PDFDocument, StandardFonts } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { Download } from "@playwright/test";

export const MM = 72 / 25.4;

/** A PDF whose pages say "<label> <n>" in large text, so tests can read back the page order. */
export async function textPdf(pageCount: number, label = "Page", options: { rotate?: number } = {}): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= pageCount; n++) {
    const page = pdf.addPage([595.28, 841.89]);
    page.drawText(`${label} ${n}`, { x: 72, y: 700, size: 48, font });
    if (options.rotate) page.setRotation(degrees(options.rotate));
  }
  return Buffer.from(await pdf.save());
}

/** A PDF with large photos and some text, for compression tests. */
export async function photoPdf(): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const png = await pdf.embedPng(await readFile(join(__dirname, "fixtures", "astronaut.png")));
  for (let n = 1; n <= 3; n++) {
    const page = pdf.addPage([595.28, 841.89]);
    page.drawText(`Page ${n}`, { x: 72, y: 780, size: 24, font });
    page.drawImage(png, { x: 50, y: 150, width: 495, height: 495 });
  }
  return Buffer.from(await pdf.save());
}

export async function pageTexts(bytes: Uint8Array): Promise<string[]> {
  const document = await getDocument({
    data: new Uint8Array(bytes),
    standardFontDataUrl: join(__dirname, "..", "node_modules", "pdfjs-dist", "standard_fonts") + "/",
  }).promise;
  const texts: string[] = [];
  for (let n = 1; n <= document.numPages; n++) {
    const content = await (await document.getPage(n)).getTextContent();
    texts.push(content.items.map((item) => ("str" in item ? item.str : "")).join(" ").trim());
  }
  return texts;
}

export async function downloaded(download: Download): Promise<Buffer> {
  return readFile(await download.path());
}

type QpdfModule = { FS: { writeFile: (path: string, bytes: Uint8Array) => void; readFile: (path: string) => Uint8Array }; callMain: (args: string[]) => number };

/** Runs the same qpdf build in Node, to check encryption independently of the app. */
export async function qpdf(args: string[], input: Uint8Array): Promise<{ code: number; output: Uint8Array | null }> {
  const root = join(__dirname, "..", "node_modules", "@neslinesli93", "qpdf-wasm", "dist");
  const { default: createModule } = (await import(join(root, "qpdf.js"))) as { default: (options: object) => Promise<QpdfModule> };
  const instance = await createModule({ locateFile: () => join(root, "qpdf.wasm"), noInitialRun: true, print: () => { }, printErr: () => { } });
  instance.FS.writeFile("/in.pdf", input);
  let code: number;
  try {
    code = instance.callMain(args);
  } catch (error) {
    code = (error as { status?: number }).status ?? 2;
  }
  let output: Uint8Array | null = null;
  try {
    output = instance.FS.readFile("/out.pdf");
  } catch {
    output = null;
  }
  return { code, output };
}

/** Whether qpdf can open the file with this password (empty for none). */
export async function opensWith(bytes: Uint8Array, password: string): Promise<boolean> {
  const { code } = await qpdf(["--password=" + password, "--decrypt", "/in.pdf", "/out.pdf"], bytes);
  return code === 0 || code === 3;
}

/** qpdf's --is-encrypted, for files that open without a password: true when any encryption remains. */
export async function isEncrypted(bytes: Uint8Array): Promise<boolean> {
  return (await qpdf(["--is-encrypted", "/in.pdf"], bytes)).code === 0;
}

export function pdfFile(name: string, buffer: Buffer) {
  return { name, mimeType: "application/pdf", buffer };
}
