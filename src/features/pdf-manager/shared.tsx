"use client";

import { Download, RotateCcw } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { PasswordDialog } from "@/features/id-card/password-dialog";
import { toBlob, zipFiles, type OutputFile } from "@/lib/download";
import { DamagedPdfError } from "@/lib/pdf/open";
import { PdfCancelledError, type AskPassword } from "@/lib/pdf/render";
import { downloadBlob } from "@/lib/print";
import { formatBytes } from "@/lib/utils";

/** Runs one long job at a time, with progress and friendly errors. */
export function useTask() {
  const [state, setState] = useState<{ label: string; value: number | null } | null>(null);

  async function run<T>(label: string, job: (progress: (value: number | null, label?: string) => void) => Promise<T>): Promise<T | undefined> {
    setState({ label, value: null });
    try {
      return await job((value, nextLabel) => setState({ label: nextLabel ?? label, value }));
    } catch (error) {
      if (error instanceof PdfCancelledError) return undefined;
      if (error instanceof DamagedPdfError) toast.error("This PDF couldn't be read. It may be damaged, so try downloading it again.");
      else if (error instanceof RangeError) toast.error(error.message);
      else toast.error("Something went wrong. Try again, and reload the page if it keeps happening.");
      return undefined;
    } finally {
      setState(null);
    }
  }

  return {
    busy: state !== null,
    run,
    progress: state ? <Progress label={state.label} value={state.value} /> : null,
  };
}

/**
 * Runs jobs one after another. Adding files twice in quick succession would otherwise let the
 * second, faster batch finish first and land ahead of the first.
 */
export function useQueue() {
  const tail = useRef<Promise<unknown>>(Promise.resolve());
  return function enqueue(job: () => Promise<unknown>) {
    tail.current = tail.current.then(job, job);
    return tail.current;
  };
}

/** A password prompt that can be awaited, for opening protected PDFs. */
export function usePasswordPrompt() {
  const [prompt, setPrompt] = useState<{ id: number; wrong: boolean; resolve: (password: string | null) => void } | null>(null);
  const askPassword: AskPassword = (wrong) => new Promise((resolve) => setPrompt({ id: Date.now(), wrong, resolve }));
  const dialog = prompt ? (
    <PasswordDialog
      key={prompt.id}
      wrongAttempt={prompt.wrong}
      isAadhaar={false}
      onSubmit={(password) => {
        prompt.resolve(password);
        setPrompt(null);
      }}
    />
  ) : null;
  return { askPassword, dialog };
}

export function Panel({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-4">{children}</div>;
}

export function OptionGroup<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; description?: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-xs font-medium text-muted-foreground">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className="flex cursor-pointer flex-col rounded-lg border border-border-strong px-3 py-2 text-sm has-[:checked]:border-accent-strong has-[:checked]:bg-accent-soft has-[:checked]:text-accent-strong has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent-strong"
          >
            <span className="flex items-center gap-2">
              <input
                type="radio"
                className="sr-only"
                checked={value === option.value}
                onChange={() => onChange(option.value)}
              />
              <span className="font-medium">{option.label}</span>
            </span>
            {option.description && <span className="mt-0.5 text-xs text-muted-foreground">{option.description}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

interface ResultProps {
  files: OutputFile[];
  zipName: string;
  summary?: ReactNode;
  onReset: () => void;
}

/** The finished files, ready to download. */
export function Result({ files, zipName, summary, onReset }: ResultProps) {
  const total = files.reduce((sum, file) => sum + file.bytes.length, 0);
  return (
    <section aria-label="Result" className="flex flex-col gap-3 rounded-xl border border-success/40 bg-success/5 p-4">
      <p className="text-sm font-medium">
        {files.length === 1 ? `${files[0].name} is ready` : `${files.length} files are ready`} ({formatBytes(total)})
      </p>
      {summary && <div className="text-sm text-muted-foreground">{summary}</div>}
      <div className="flex flex-wrap gap-2">
        {files.length === 1 ? (
          <Button onClick={() => downloadBlob(toBlob(files[0]), files[0].name)}>
            <Download aria-hidden="true" />
            Download
          </Button>
        ) : (
          <Button onClick={() => downloadBlob(zipFiles(files), zipName)}>
            <Download aria-hidden="true" />
            Download all (.zip)
          </Button>
        )}
        <Button variant="ghost" onClick={onReset}>
          <RotateCcw aria-hidden="true" />
          Start again
        </Button>
      </div>
      {files.length > 1 && (
        <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto text-sm">
          {files.map((file) => (
            <li key={file.name} className="flex items-center justify-between gap-2">
              <span className="truncate">{file.name}</span>
              <Button variant="ghost" className="h-7 px-2 text-xs" onClick={() => downloadBlob(toBlob(file), file.name)} aria-label={`Download ${file.name}`}>
                {formatBytes(file.bytes.length)}
                <Download aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function pdfOutput(name: string, bytes: Uint8Array): OutputFile {
  return { name, bytes, type: "application/pdf" };
}
