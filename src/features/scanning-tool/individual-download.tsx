"use client";

import { Download, HardDrive, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { controlClass, Field } from "@/components/tool/controls";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import type { ImagePage } from "@/features/pdf-manager/image-pages";
import { cn, formatBytes } from "@/lib/utils";
import {
  DEFAULT_SIZE,
  loadSizePreference,
  saveSizePreference,
  SIZE_CHOICES,
  sizeLimit,
  type SizeChoiceId,
  type SizePreference,
  type SizeUnit,
} from "./download-size";
import { PAGE_FORMATS, type PageFormat } from "./image-export";

interface IndividualDownloadProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pages: ImagePage[];
  busy: boolean;
  /** Saves one scan, as the format the person picked for it, no bigger than `maxBytes` (or as it is, when that is null). */
  onDownload: (page: ImagePage, index: number, format: PageFormat, maxBytes: number | null) => Promise<void>;
}

/**
 * Every scan in a list, each with its own Download button. At the top the person sets how big the files may be, and
 * pressing Download on a scan asks which format. The size applies to every download until it is changed, and is remembered.
 */
export function IndividualDownload({ open, onOpenChange, pages, busy, onDownload }: IndividualDownloadProps) {
  const [choosing, setChoosing] = useState<string | null>(null);
  const [size, setSize] = useState<SizePreference>(DEFAULT_SIZE);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage isn't available during prerendering.
    setSize(loadSizePreference());
  }, []);

  const limit = sizeLimit(size);

  function change(patch: Partial<SizePreference>) {
    const next = { ...size, ...patch };
    setSize(next);
    saveSizePreference(next);
  }

  function close(next: boolean) {
    if (!next) setChoosing(null);
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={close} title="Individual download" description="Download any scan on its own, as a PDF or a picture, at the file size you choose.">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-subtle/50 p-3">
        <p className="flex items-center gap-2 text-sm font-medium">
          <HardDrive className="size-4 text-muted-foreground" aria-hidden="true" />
          File size
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Largest file" htmlFor="download-size">
            <select id="download-size" value={size.choice} onChange={(event) => change({ choice: event.target.value as SizeChoiceId })} className={cn(controlClass, "w-40")}>
              {SIZE_CHOICES.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>
          {size.choice === "custom" && (
            <div className="flex items-end gap-2">
              <Field label="Size" htmlFor="download-size-amount">
                <input
                  id="download-size-amount"
                  type="text"
                  inputMode="decimal"
                  placeholder="e.g. 200"
                  value={size.amount}
                  onChange={(event) => change({ amount: event.target.value.replace(/[^\d.]/g, "") })}
                  className={cn(controlClass, "w-24")}
                />
              </Field>
              <select aria-label="Size unit" value={size.unit} onChange={(event) => change({ unit: event.target.value as SizeUnit })} className={controlClass}>
                <option value="KB">KB</option>
                <option value="MB">MB</option>
              </select>
            </div>
          )}
        </div>
        {limit.problem ? (
          <p role="alert" className="flex items-start gap-2 text-sm font-medium text-danger">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {limit.problem}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            {limit.bytes === null
              ? "Each file is saved as it is, at full quality."
              : `Each file is made no bigger than ${formatBytes(limit.bytes)}. JPG, WebP and PDF are made smaller by lowering the quality, then the resolution. PNG can't be compressed, so only its resolution is lowered. A PDF keeps its page size, so it still prints true size.`}
          </p>
        )}
      </div>

      {pages.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing scanned yet.</p>
      ) : (
        <ol aria-label="Scanned images" className="flex flex-col gap-2">
          {pages.map((page, index) => (
            <li key={page.id} className="flex flex-col gap-2 rounded-lg border border-border p-2">
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- Local data URL, not optimisable. */}
                <img src={page.thumbnail} alt="" className="h-16 w-12 shrink-0 rounded border border-border bg-white object-contain" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">Scan {index + 1}</p>
                  <p className="truncate text-xs text-muted-foreground" title={page.name}>{page.name}</p>
                </div>
                {choosing !== page.id && (
                  <Button variant="secondary" disabled={busy} aria-label={`Download scan ${index + 1}`} onClick={() => setChoosing(page.id)}>
                    <Download aria-hidden="true" />
                    Download
                  </Button>
                )}
              </div>
              {choosing === page.id && (
                <div role="group" aria-label={`Format for scan ${index + 1}`} className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-muted-foreground">
                    Download as{limit.bytes !== null && ` (up to ${formatBytes(limit.bytes)})`}
                  </span>
                  {PAGE_FORMATS.map((format) => (
                    <Button
                      key={format.id}
                      variant="secondary"
                      className="h-8 px-3 text-xs"
                      disabled={busy || limit.problem !== null}
                      onClick={() => {
                        setChoosing(null);
                        void onDownload(page, index, format.id, limit.bytes);
                      }}
                    >
                      {format.label}
                    </Button>
                  ))}
                  <Button variant="ghost" className="h-8 px-3 text-xs" onClick={() => setChoosing(null)}>
                    Cancel
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </Dialog>
  );
}
