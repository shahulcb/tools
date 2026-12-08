/** Where a stamp sits on the page, in millimetres from the top-left. */
export interface Placement {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

export interface PdfTypeOption {
  id: "uti-pan" | "others";
  label: string;
  /** Starting spots for the photo. The UTI PAN form has two boxes, so the photo goes in both. */
  photo: Placement[];
  signature: Placement[];
}

/**
 * A PAN application photo is 3.5 × 2.5 cm and goes in the two boxes at the top of the form.
 * These are starting positions only — drag them to suit the form in front of you.
 */
export const PDF_TYPES: PdfTypeOption[] = [
  {
    id: "uti-pan",
    label: "UTI PAN form",
    photo: [
      { xMm: 23, yMm: 36, widthMm: 35, heightMm: 25 },
      { xMm: 152, yMm: 36, widthMm: 35, heightMm: 25 },
    ],
    signature: [{ xMm: 23, yMm: 64, widthMm: 40, heightMm: 15 }],
  },
  {
    id: "others",
    label: "Others",
    photo: [{ xMm: 20, yMm: 20, widthMm: 35, heightMm: 45 }],
    signature: [{ xMm: 20, yMm: 70, widthMm: 40, heightMm: 15 }],
  },
];

/** The output sizes counters ask for, plus a free-typed one. */
export const SIZE_PRESETS = [
  { id: "none", label: "Original size", kb: null },
  { id: "100", label: "100 KB", kb: 100 },
  { id: "200", label: "200 KB", kb: 200 },
  { id: "300", label: "300 KB", kb: 300 },
  { id: "500", label: "500 KB", kb: 500 },
  { id: "1024", label: "1 MB", kb: 1024 },
  { id: "custom", label: "Custom…", kb: null },
];
