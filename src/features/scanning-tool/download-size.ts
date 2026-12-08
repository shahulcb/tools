export type SizeUnit = "KB" | "MB";

/** The sizes staff ask for most often, plus the original and a free-typed one. */
export const SIZE_CHOICES = [
  { id: "original", label: "Original size", kb: null },
  { id: "50", label: "50 KB", kb: 50 },
  { id: "100", label: "100 KB", kb: 100 },
  { id: "200", label: "200 KB", kb: 200 },
  { id: "300", label: "300 KB", kb: 300 },
  { id: "500", label: "500 KB", kb: 500 },
  { id: "1024", label: "1 MB", kb: 1024 },
  { id: "2048", label: "2 MB", kb: 2048 },
  { id: "custom", label: "Custom…", kb: null },
] as const;

export type SizeChoiceId = (typeof SIZE_CHOICES)[number]["id"];

/** Smaller than this can't hold a readable page; larger than this is no limit worth setting. */
export const MIN_KB = 10;
export const MAX_MB = 50;

export interface SizePreference {
  choice: SizeChoiceId;
  /** The typed number, when the choice is "Custom…". */
  amount: string;
  unit: SizeUnit;
}

export const DEFAULT_SIZE: SizePreference = { choice: "original", amount: "200", unit: "KB" };

export interface SizeLimit {
  /** The limit in bytes, or null for the original size. */
  bytes: number | null;
  /** Why the choice can't be used, or null. */
  problem: string | null;
}

/** Turns what was chosen or typed into a limit in bytes, or says what is wrong with it. */
export function sizeLimit({ choice, amount, unit }: SizePreference): SizeLimit {
  const preset = SIZE_CHOICES.find((option) => option.id === choice);
  if (!preset || preset.id === "original") return { bytes: null, problem: null };
  if (preset.id !== "custom") return { bytes: preset.kb! * 1024, problem: null };

  const typed = amount.trim();
  if (typed === "") return { bytes: null, problem: "Type the size you want." };
  const number = Number(typed);
  if (!Number.isFinite(number) || number <= 0) return { bytes: null, problem: "Type a size above zero." };
  const kb = number * (unit === "MB" ? 1024 : 1);
  if (kb < MIN_KB) return { bytes: null, problem: `A page can't be readable in under ${MIN_KB} KB.` };
  if (kb > MAX_MB * 1024) return { bytes: null, problem: `The most you can ask for is ${MAX_MB} MB.` };
  return { bytes: Math.round(kb * 1024), problem: null };
}

const STORAGE_KEY = "scanning-tool.download-size.v1";

export function loadSizePreference(): SizePreference {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<SizePreference> | null;
    if (!saved) return DEFAULT_SIZE;
    return {
      choice: SIZE_CHOICES.some((option) => option.id === saved.choice) ? (saved.choice as SizeChoiceId) : DEFAULT_SIZE.choice,
      amount: typeof saved.amount === "string" && /^\d*\.?\d*$/.test(saved.amount) ? saved.amount.slice(0, 8) : DEFAULT_SIZE.amount,
      unit: saved.unit === "MB" ? "MB" : "KB",
    };
  } catch {
    return DEFAULT_SIZE;
  }
}

export function saveSizePreference(preference: SizePreference): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preference));
  } catch {
    // The choice just isn't remembered.
  }
}
