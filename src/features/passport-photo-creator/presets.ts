export interface PhotoPreset {
  id: string;
  name: string;
  widthMm: number;
  heightMm: number;
  /** Required crown-to-chin height. Null when no official figure was found. */
  headMm: { min: number; max: number } | null;
  background: string;
  /** Exact digital size when the authority sets one. Otherwise output is 300 DPI. */
  pixels?: { width: number; height: number };
  /** Where the figures came from. Null means they couldn't be confirmed from an official source. */
  source: { label: string; url: string; checked: string } | null;
  note?: string;
}

const CHECKED = "November 2026";

/** Rules change, so check these against their sources periodically. Edit here to update a size. */
export const PRESETS: PhotoPreset[] = [
  {
    id: "india-35x45",
    name: "India passport, 35 × 45 mm",
    widthMm: 35,
    heightMm: 45,
    // The notice says the face takes up 80-85% of the photograph: 36 to 38.25 mm of 45 mm.
    headMm: { min: 36, max: 38.25 },
    background: "#ffffff",
    pixels: { width: 630, height: 810 },
    source: {
      label: "Embassy of India ICAO photo guidelines",
      url: "https://eoimanila.gov.in//docs/Guidelines_for_ICAO_Compliant_Photographs_for_Passport_Applications.pdf",
      checked: CHECKED,
    },
    note: "India's guidelines say photos should be unaltered by computer software, so keep edits to a minimum and start from a photo taken against white where you can.",
  },
  {
    id: "india-2x2",
    name: "India, 2 × 2 inch (older size)",
    widthMm: 51,
    heightMm: 51,
    headMm: null,
    background: "#ffffff",
    source: null,
    note: "Current Indian guidelines use 630 × 810 pixels. Check this older size is still accepted before using it.",
  },
  {
    id: "us-2x2",
    name: "United States, 2 × 2 inch",
    widthMm: 51,
    heightMm: 51,
    headMm: { min: 25, max: 35 },
    background: "#ffffff",
    source: {
      label: "U.S. Department of State",
      url: "https://travel.state.gov/en/passports/apply/help/photos.html",
      checked: CHECKED,
    },
  },
  {
    id: "uk-35x45",
    name: "United Kingdom, 35 × 45 mm",
    widthMm: 35,
    heightMm: 45,
    headMm: { min: 29, max: 34 },
    background: "#e6e6e6",
    source: { label: "GOV.UK", url: "https://www.gov.uk/photos-for-passports/photo-requirements", checked: CHECKED },
  },
  {
    id: "schengen-35x45",
    name: "Schengen visa, 35 × 45 mm",
    widthMm: 35,
    heightMm: 45,
    headMm: { min: 32, max: 36 },
    background: "#e6e6e6",
    source: null,
    note: "These figures come from third-party guides. Check with the consulate or visa centre.",
  },
];

export const CUSTOM_PRESET_ID = "custom";

export function customPreset(widthMm: number, heightMm: number): PhotoPreset {
  return {
    id: CUSTOM_PRESET_ID,
    name: "Custom size",
    widthMm,
    heightMm,
    headMm: null,
    background: "#ffffff",
    source: null,
  };
}

export const OUTPUT_DPI = 300;

export function outputPixels(preset: PhotoPreset) {
  return (
    preset.pixels ?? {
      width: Math.round((preset.widthMm * OUTPUT_DPI) / 25.4),
      height: Math.round((preset.heightMm * OUTPUT_DPI) / 25.4),
    }
  );
}
