export interface SizeRule {
  width: number;
  height: number;
  maxKb: number;
}

export interface PscPreset {
  id: string;
  name: string;
  photo: SizeRule;
  signature: SizeRule;
  /** Print the applicant's name and photo date at the bottom of the photo. */
  nameAndDate: boolean;
  source: { label: string; url: string; checked: string; confirms: string } | null;
  note: string;
}

/** Edit these when a commission changes its rules. */
export const PSC_PRESETS: PscPreset[] = [
  {
    id: "kerala-psc",
    name: "Kerala PSC",
    photo: { width: 150, height: 200, maxKb: 30 },
    signature: { width: 150, height: 100, maxKb: 30 },
    nameAndDate: true,
    source: {
      label: "Kerala PSC, Tips to Applicants",
      url: "https://keralapsc.gov.in/index.php/tips-applicants",
      checked: "November 2026",
      confirms: "the name and photo date at the bottom",
    },
    note: "The pixel sizes and 30 KB limit come from widely used guides, not an official page. New registrations need a photo taken within the last 6 months.",
  },
];

export const CUSTOM_ID = "custom";
