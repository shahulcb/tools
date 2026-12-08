import { Crop, FileImage, Files, Images, LayoutGrid, Lock, LockOpen, Minimize2, Scissors, type LucideIcon } from "lucide-react";

export interface PdfOperation {
  slug: string;
  name: string;
  description: string;
  icon: LucideIcon;
}

export const OPERATIONS: PdfOperation[] = [
  { slug: "merge", name: "Merge PDFs & images", description: "Combine PDFs and images into one PDF. Drag the cards, or use the arrows, to set the order.", icon: Files },
  { slug: "split", name: "Split PDF", description: "Cut a PDF by page range, every N pages, or one page per file. You can also click pages to choose them.", icon: Scissors },
  { slug: "compress", name: "Compress PDF", description: "Make a PDF smaller. Set the maximum size you need (for example 200 KB) or pick a compression level.", icon: Minimize2 },
  { slug: "image-to-pdf", name: "Image to PDF", description: "Turn photos and scans into a PDF \u2014 one combined file or one PDF per image.", icon: Images },
  { slug: "pdf-to-image", name: "PDF to image", description: "Save PDF pages as JPG or PNG pictures.", icon: FileImage },
  { slug: "unlock", name: "Unlock PDF", description: "Remove the password from PDFs you're allowed to open. Type it on the file card, or once for all.", icon: LockOpen },
  { slug: "protect", name: "Protect PDF", description: "Lock a PDF with a password (AES-256).", icon: Lock },
  { slug: "organize", name: "Organize pages", description: "Rearrange, rotate and delete pages, add blank pages, or add more PDFs and images.", icon: LayoutGrid },
  { slug: "crop", name: "Crop PDF", description: "Draw a crop box on a page and adjust it freely with its handles.", icon: Crop },
];

export function getOperation(slug: string) {
  return OPERATIONS.find((operation) => operation.slug === slug);
}
