import { zipSync, type Zippable } from "fflate";

export interface OutputFile {
  name: string;
  bytes: Uint8Array;
  type: string;
}

export function toBlob(file: OutputFile): Blob {
  return new Blob([file.bytes.slice().buffer], { type: file.type });
}

/** Bundles several outputs into one zip. Already-compressed formats are stored, not re-compressed. */
export function zipFiles(files: OutputFile[]): Blob {
  const entries: Zippable = {};
  for (const file of files) entries[file.name] = [file.bytes, { level: 0 }];
  return new Blob([zipSync(entries).slice().buffer], { type: "application/zip" });
}

/** "My Report.pdf" becomes "My Report" for building output names. */
export function baseName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, "") || "document";
}
