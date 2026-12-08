import { ALIGNMENTS, PRINTERS, type Alignment, type Printer } from "./placement";

export interface PrinterPreference {
  printer: Printer;
  alignment: Alignment;
}

const STORAGE_KEY = "id-pvc.printer.v1";
export const DEFAULT_PREFERENCE: PrinterPreference = { printer: "card", alignment: "center" };

/** The printer and alignment this counter starts on. Saved in this browser only. */
export function loadPreference(): PrinterPreference {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<PrinterPreference> | null;
    if (!saved) return DEFAULT_PREFERENCE;
    const known = <T extends { id: string }>(options: T[], value: unknown) =>
      options.some((option) => option.id === value);
    return {
      printer: known(PRINTERS, saved.printer) ? saved.printer! : DEFAULT_PREFERENCE.printer,
      alignment: known(ALIGNMENTS, saved.alignment) ? saved.alignment! : DEFAULT_PREFERENCE.alignment,
    };
  } catch {
    return DEFAULT_PREFERENCE;
  }
}

export function savePreference(preference: PrinterPreference): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preference));
    return true;
  } catch {
    // Storage can be blocked. The choice still applies until the page closes.
    return false;
  }
}
