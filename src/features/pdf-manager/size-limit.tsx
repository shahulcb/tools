"use client";

import { HardDrive } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Check, controlClass } from "@/components/tool/controls";
import { compressToLimit } from "@/lib/pdf/compress";
import { cn, formatBytes } from "@/lib/utils";

type Unit = "KB" | "MB";

/** The sizes staff ask for most often, as one-click chips. */
const PRESETS: { kb: number; label: string }[] = [
  { kb: 50, label: "50 KB" },
  { kb: 100, label: "100 KB" },
  { kb: 200, label: "200 KB" },
  { kb: 300, label: "300 KB" },
  { kb: 500, label: "500 KB" },
  { kb: 1024, label: "1 MB" },
  { kb: 2048, label: "2 MB" },
];

export interface SizeLimitState {
  on: boolean;
  /** The limit in bytes, or null when the box is empty or switched off. */
  maxBytes: number | null;
  preserveText: boolean;
}

/** Chips, a number box and a unit, shared by every operation that can cap its output. */
export function SizeLimitFields({
  amount,
  unit,
  preserveText,
  onAmount,
  onUnit,
  onPreserveText,
}: {
  amount: string;
  unit: Unit;
  preserveText: boolean;
  onAmount: (amount: string) => void;
  onUnit: (unit: Unit) => void;
  onPreserveText: (value: boolean) => void;
}) {
  const amountId = useId();
  const current = amount.trim() === "" ? null : Number(amount) * (unit === "MB" ? 1024 : 1);

  return (
    <>
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={amountId} className="text-xs font-medium text-muted-foreground">
            Maximum size
          </label>
          <input
            id={amountId}
            type="text"
            inputMode="decimal"
            placeholder="e.g. 200"
            value={amount}
            onChange={(event) => onAmount(event.target.value.replace(/[^\d.]/g, ""))}
            className={cn(controlClass, "w-28")}
          />
        </div>
        <select aria-label="Size unit" value={unit} onChange={(event) => onUnit(event.target.value as Unit)} className={controlClass}>
          <option value="KB">KB</option>
          <option value="MB">MB</option>
        </select>
      </div>

      <div className="flex flex-wrap gap-2">
        {PRESETS.map((preset) => (
          <button
            key={preset.kb}
            type="button"
            aria-pressed={current === preset.kb}
            onClick={() => {
              onUnit(preset.kb >= 1024 ? "MB" : "KB");
              onAmount(String(preset.kb >= 1024 ? preset.kb / 1024 : preset.kb));
            }}
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
              current === preset.kb
                ? "border-accent-strong bg-accent-soft text-accent-strong"
                : "border-border-strong hover:bg-subtle",
            )}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <Check label="Preserve text quality" checked={preserveText} onChange={onPreserveText} />
      <p className="-mt-2 text-xs text-muted-foreground">
        Keeps text sharp: uses a higher resolution and, whenever possible, keeps the real (selectable) text instead of
        turning pages into pictures.
      </p>
    </>
  );
}

/**
 * The "File size limit" panel. `fit` compresses a finished PDF until it is under the limit and
 * returns a sentence saying how it went, so every operation reports it the same way.
 */
export function useSizeLimit(defaults: { on?: boolean; amount?: string; unit?: Unit } = {}) {
  const [on, setOn] = useState(defaults.on ?? false);
  const [amount, setAmount] = useState(defaults.amount ?? "");
  const [unit, setUnit] = useState<Unit>(defaults.unit ?? "KB");
  const [preserveText, setPreserveText] = useState(true);

  const parsed = Number(amount);
  const maxBytes = on && amount.trim() !== "" && Number.isFinite(parsed) && parsed > 0
    ? Math.round(parsed * (unit === "MB" ? 1024 * 1024 : 1024))
    : null;

  const node: ReactNode = (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-subtle/50 p-3">
      <p className="flex items-center gap-2 text-sm font-medium">
        <HardDrive className="size-4 text-muted-foreground" aria-hidden="true" />
        File size limit
      </p>
      <Check label="Limit the size of the output file" checked={on} onChange={setOn} />
      <p className="-mt-2 text-xs text-muted-foreground">The result is compressed until it fits under the size you set.</p>
      {on && (
        <SizeLimitFields
          amount={amount}
          unit={unit}
          preserveText={preserveText}
          onAmount={setAmount}
          onUnit={setUnit}
          onPreserveText={setPreserveText}
        />
      )}
    </div>
  );

  /** Returns the bytes to hand on, plus a note for the result summary. */
  async function fit(
    bytes: Uint8Array,
    onProgress?: (fraction: number, label?: string) => void,
  ): Promise<{ bytes: Uint8Array; note: string }> {
    if (maxBytes === null) return { bytes, note: "" };
    const result = await compressToLimit(bytes, maxBytes, { preserveText }, (step, total) =>
      onProgress?.(step / total, "Fitting under the size limit…"),
    );
    if (!result.fits) {
      return {
        bytes: result.bytes,
        note: `Couldn't get under ${formatBytes(maxBytes)}. This is the smallest version, ${formatBytes(result.bytes.length)}.`,
      };
    }
    return {
      bytes: result.bytes,
      note: result.rasterised
        ? "To fit, pages were turned into pictures, so text can't be selected."
        : "Fits under the size limit.",
    };
  }

  const state: SizeLimitState = { on, maxBytes, preserveText };
  return { state, node, fit };
}
