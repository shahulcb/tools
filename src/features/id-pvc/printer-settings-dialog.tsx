"use client";

import { Save } from "lucide-react";
import { useId } from "react";
import { controlClass, Field } from "@/components/tool/controls";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { PrinterPreference } from "./preference";
import { ALIGNMENTS, PRINTERS, printsOneCard, type Alignment, type Printer } from "./placement";

interface PrinterSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preference: PrinterPreference;
  onPreferenceChange: (preference: PrinterPreference) => void;
  onSave: () => void;
}

export function PrinterSettingsDialog({ open, onOpenChange, preference, onPreferenceChange, onSave }: PrinterSettingsDialogProps) {
  const printerId = useId();
  const alignmentId = useId();

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Printer settings"
      description="Choose the printer this counter uses. Save the preference to start here next time."
    >
      <Field label="Choose Printer" htmlFor={printerId}>
        <select
          id={printerId}
          value={preference.printer}
          onChange={(event) => onPreferenceChange({ ...preference, printer: event.target.value as Printer })}
          className={cn(controlClass, "w-full")}
        >
          {PRINTERS.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </select>
      </Field>

      <div className="flex items-end gap-3">
        <div className="w-36">
          <Field label="Choose Alignment" htmlFor={alignmentId}>
            <select
              id={alignmentId}
              value={preference.alignment}
              disabled={printsOneCard(preference.printer)}
              onChange={(event) => onPreferenceChange({ ...preference, alignment: event.target.value as Alignment })}
              className={cn(controlClass, "w-full disabled:opacity-50")}
            >
              {ALIGNMENTS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Button onClick={onSave}>
          <Save aria-hidden="true" />
          Save preference
        </Button>
      </div>
    </Dialog>
  );
}
