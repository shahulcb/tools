export type FileKind = "pdf" | "jpeg" | "png" | "webp";

export const MAX_FILE_BYTES = 50 * 1024 * 1024;

const KIND_LABELS: Record<FileKind, string> = {
  pdf: "PDF",
  jpeg: "JPG",
  png: "PNG",
  webp: "WebP",
};

const KIND_EXTENSIONS: Record<FileKind, string[]> = {
  pdf: [".pdf"],
  jpeg: [".jpg", ".jpeg"],
  png: [".png"],
  webp: [".webp"],
};

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  return signature.every((value, index) => bytes[offset + index] === value);
}

/** Identifies a file from its leading bytes, so a renamed file can't pass as another type. */
export function detectKind(bytes: Uint8Array): FileKind | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "pdf"; // %PDF-
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && // RIFF
    startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8) // WEBP
  ) {
    return "webp";
  }
  return null;
}

export function describeKinds(kinds: FileKind[]): string {
  const labels = kinds.map((kind) => KIND_LABELS[kind]);
  if (labels.length < 2) return labels.join("");
  return `${labels.slice(0, -1).join(", ")} or ${labels[labels.length - 1]}`;
}

/** Value for a file input's `accept` attribute. */
export function acceptAttribute(kinds: FileKind[]): string {
  return kinds.flatMap((kind) => KIND_EXTENSIONS[kind]).join(",");
}

export type ValidationResult =
  | { ok: true; kind: FileKind }
  | { ok: false; message: string };

export async function validateFile(
  file: Pick<File, "name" | "size" | "slice">,
  accepts: FileKind[],
  maxBytes = MAX_FILE_BYTES,
): Promise<ValidationResult> {
  if (file.size === 0) {
    return { ok: false, message: `${file.name} is empty.` };
  }
  if (file.size > maxBytes) {
    return {
      ok: false,
      message: `${file.name} is larger than the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`,
    };
  }
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const kind = detectKind(header);
  if (!kind || !accepts.includes(kind)) {
    return {
      ok: false,
      message: `${file.name} isn't a valid file for this tool. Use ${describeKinds(accepts)}.`,
    };
  }
  return { ok: true, kind };
}
