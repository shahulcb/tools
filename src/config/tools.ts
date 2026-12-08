import {
  ClipboardPen,
  Contact,
  CreditCard,
  Files,
  IdCard,
  Images,
  LayoutGrid,
  PenLine,
  Scan,
  ScanFace,
  type LucideIcon,
} from "lucide-react";
import type { FileKind } from "@/lib/files/validate";

export type ToolCategory = "id" | "photo" | "pdf";

export interface Tool {
  slug: string;
  name: string;
  description: string;
  category: ToolCategory;
  icon: LucideIcon;
  /** Extra search terms for the command palette. */
  keywords: string[];
  accepts: FileKind[];
  multiple: boolean;
  /** Output is meant for physical printing, so the "print at 100%" hint applies. */
  printable: boolean;
  /** Where the tool lives, when that isn't /{slug}. */
  href?: string;
}

export const categories: { id: ToolCategory; label: string }[] = [
  { id: "id", label: "ID cards" },
  { id: "photo", label: "Photos & signatures" },
  { id: "pdf", label: "PDF & forms" },
];

export const tools: Tool[] = [
  {
    slug: "id-lamination",
    name: "ID Lamination",
    description: "Lay out card fronts and backs on A4 at true size, with cut marks.",
    category: "id",
    icon: IdCard,
    keywords: ["aadhaar", "pan", "voter", "driving licence", "a4", "cut marks"],
    accepts: ["pdf"],
    multiple: true,
    printable: true,
  },
  {
    slug: "id-pvc",
    name: "ID PVC Card",
    description: "Prepare CR80 card pages for a card printer or a PVC sheet.",
    category: "id",
    icon: CreditCard,
    keywords: ["cr80", "plastic", "smart card", "aadhaar", "dragon sheet", "epson tray"],
    accepts: ["pdf"],
    multiple: true,
    printable: true,
  },
  {
    slug: "passport-photo",
    name: "Passport Photo",
    description: "Fill a sheet with copies of one passport photo, ready to cut.",
    category: "photo",
    icon: LayoutGrid,
    keywords: ["print layout", "copies", "4x6", "5x7", "a4", "passport", "sheet"],
    accepts: ["jpeg", "png", "webp"],
    multiple: false,
    printable: true,
  },
  {
    slug: "passport-photo-creator",
    name: "Passport Photo Creator",
    description: "Detect the face and crop to a country's passport spec.",
    category: "photo",
    icon: ScanFace,
    keywords: ["visa", "webcam", "crop", "face", "35x45", "2x2", "51x51"],
    accepts: ["jpeg", "png", "webp"],
    multiple: false,
    printable: true,
  },
  {
    slug: "psc-photo",
    name: "PSC Photo & Signature",
    description: "Hit exact exam pixel sizes and KB limits, then check the result.",
    category: "photo",
    icon: Contact,
    keywords: ["kerala psc", "upsc", "ssc", "bank", "exam", "kb", "compress", "signature"],
    accepts: ["jpeg", "png", "webp"],
    multiple: false,
    printable: false,
  },
  {
    slug: "pdf-manager",
    name: "PDF Manager",
    description: "Merge, split, compress, convert, protect and more.",
    category: "pdf",
    icon: Files,
    keywords: ["merge", "split", "rotate", "extract", "compress", "password", "unlock", "protect", "crop", "organize", "jpg", "images"],
    accepts: ["pdf"],
    multiple: true,
    printable: false,
  },
  {
    slug: "scanning-tool",
    name: "Scanning Tool",
    description: "Scan documents and arrange them together on one sheet or one per page.",
    category: "pdf",
    icon: Scan,
    keywords: ["scan", "scanner", "document", "a4", "sheet", "copy"],
    accepts: ["jpeg", "png", "webp"],
    multiple: true,
    printable: true,
  },
  {
    slug: "pdf-signer",
    name: "PDF Signer",
    description: "Place a photo and signature on PDF pages, then flatten it.",
    category: "pdf",
    icon: PenLine,
    keywords: ["sign", "signature", "photo", "pan", "uti", "flatten"],
    accepts: ["pdf", "jpeg", "png", "webp"],
    multiple: true,
    printable: false,
  },
  {
    slug: "image-to-pdf",
    name: "Image to PDF",
    description: "Combine and reorder images into one PDF, with EXIF rotation fixed.",
    category: "pdf",
    icon: Images,
    keywords: ["jpg", "png", "convert", "scan", "a4", "letter"],
    accepts: ["jpeg", "png", "webp"],
    multiple: true,
    printable: true,
  },
  {
    slug: "application-forms",
    name: "Application Forms",
    description: "Find a government application form and print it for the applicant.",
    category: "pdf",
    icon: ClipboardPen,
    keywords: ["template", "affidavit", "certificate", "scheme", "scholarship", "pension", "form"],
    accepts: ["pdf"],
    multiple: false,
    printable: true,
  },
];

export function toolHref(tool: Tool): string {
  return tool.href ?? `/${tool.slug}`;
}

export function getTool(slug: string): Tool | undefined {
  return tools.find((tool) => tool.slug === slug);
}

export function toolsInCategory(category: ToolCategory): Tool[] {
  return tools.filter((tool) => tool.category === category);
}
