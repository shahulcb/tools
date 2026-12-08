"use client";

import { Download, FileText, Printer, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { controlClass } from "@/components/tool/controls";
import { ToolHeader } from "@/components/tool/tool-header";
import { Button } from "@/components/ui/button";
import { getTool } from "@/config/tools";
import { downloadBlob } from "@/lib/print";
import { cn } from "@/lib/utils";
import { FORMS, type ApplicationForm } from "./forms";

/** Where the form files live once they're added to the project. */
const FORMS_PATH = "/forms";

function fileUrl(form: ApplicationForm) {
  return form.file ? `${FORMS_PATH}/${form.file}` : null;
}

function FormRow({ form, onPreview }: { form: ApplicationForm; onPreview: (form: ApplicationForm) => void }) {
  const url = fileUrl(form);

  async function download() {
    if (!url) return;
    const response = await fetch(url);
    downloadBlob(await response.blob(), form.file!);
  }

  return (
    <li className="flex flex-wrap items-start gap-3 rounded-xl border border-border bg-surface p-4">
      <span
        aria-hidden="true"
        className={cn(
          "mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg text-[10px] font-bold uppercase",
          form.format === "pdf" ? "bg-danger/10 text-danger" : "bg-accent-soft text-accent-strong",
        )}
      >
        {form.format}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-medium">{form.title}</h3>
        <p lang="ml" className="mt-1 text-sm text-muted-foreground">
          {form.description}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {url ? (
          <>
            <Button variant="secondary" className="h-8" onClick={() => onPreview(form)}>
              <FileText aria-hidden="true" />
              Preview
            </Button>
            <Button variant="secondary" className="h-8" onClick={() => void download()}>
              <Download aria-hidden="true" />
              Download
            </Button>
            {form.format === "pdf" && (
              <Button variant="secondary" className="h-8" onClick={() => window.open(url, "_blank")}>
                <Printer aria-hidden="true" />
                Print
              </Button>
            )}
          </>
        ) : (
          <span className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground">File not added yet</span>
        )}
      </div>
    </li>
  );
}

export function ApplicationFormsTool() {
  const tool = getTool("application-forms")!;
  const [query, setQuery] = useState("");
  const [preview, setPreview] = useState<ApplicationForm | null>(null);

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return FORMS;
    // Malayalam has no case, so lowercasing only affects the English titles.
    return FORMS.filter((form) => `${form.title} ${form.description}`.toLowerCase().includes(needle));
  }, [query]);

  const withFiles = FORMS.filter((form) => form.file).length;
  const previewUrl = preview ? fileUrl(preview) : null;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <ToolHeader tool={tool} />

      <section aria-label="Search" className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface p-4">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            aria-label="Search forms"
            placeholder="Search by name or Malayalam description"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className={cn(controlClass, "w-full pl-9")}
          />
        </div>
        <p role="status" className="text-xs text-muted-foreground tabular-nums">
          {matches.length} of {FORMS.length} forms
          {withFiles === 0 ? " · no files added yet" : withFiles < FORMS.length ? ` · ${withFiles} with files` : ""}
        </p>
      </section>

      {matches.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border-strong p-8 text-center text-sm text-muted-foreground">
          No form matches &ldquo;{query}&rdquo;.
        </p>
      ) : (
        <ul aria-label="Application forms" className="flex flex-col gap-2">
          {matches.map((form) => (
            <FormRow key={form.id} form={form} onPreview={setPreview} />
          ))}
        </ul>
      )}

      {preview && previewUrl && (
        <section aria-label="Form preview" className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-medium">{preview.title}</h2>
            <Button variant="ghost" className="h-8" onClick={() => setPreview(null)}>
              Close
            </Button>
          </div>
          <iframe src={previewUrl} title={`${preview.title} preview`} className="h-[36rem] w-full rounded-lg border border-border bg-white" />
        </section>
      )}
    </div>
  );
}
