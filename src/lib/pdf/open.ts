import { PDFDocument } from "pdf-lib";
import { decryptPdf, encryptionState, repairPdf, WrongPasswordError } from "./qpdf";
import { PdfCancelledError, type AskPassword } from "./render";

export class DamagedPdfError extends Error {}

export interface OpenedPdf {
  /** Decrypted bytes, ready for editing. */
  bytes: Uint8Array;
  pageCount: number;
  wasEncrypted: boolean;
}

/**
 * Reads a PDF for editing. Asks for a password when needed, removes restrictions,
 * and repairs damaged files where possible.
 */
export async function openPdf(file: File, askPassword: AskPassword): Promise<OpenedPdf> {
  let bytes: Uint8Array = new Uint8Array(await file.arrayBuffer());
  const state = await encryptionState(bytes);
  if (state === "needs-password") {
    let wrong = false;
    for (;;) {
      const password = await askPassword(wrong);
      if (password === null) throw new PdfCancelledError();
      try {
        bytes = await decryptPdf(bytes, password);
        break;
      } catch (error) {
        if (!(error instanceof WrongPasswordError)) throw new DamagedPdfError();
        wrong = true;
      }
    }
  } else if (state === "restrictions-only") {
    bytes = await decryptPdf(bytes, "");
  }

  try {
    const document = await PDFDocument.load(bytes);
    return { bytes, pageCount: document.getPageCount(), wasEncrypted: state !== "none" };
  } catch {
    const repaired = await repairPdf(bytes);
    if (!repaired) throw new DamagedPdfError();
    try {
      const document = await PDFDocument.load(repaired);
      return { bytes: repaired, pageCount: document.getPageCount(), wasEncrypted: state !== "none" };
    } catch {
      throw new DamagedPdfError();
    }
  }
}
