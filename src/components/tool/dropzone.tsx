"use client";

import { CloudUpload } from "lucide-react";
import { useCallback, useEffect, useId, useState, type DragEvent } from "react";
import { toast } from "sonner";
import { acceptAttribute, describeKinds, MAX_FILE_BYTES, validateFile, type FileKind } from "@/lib/files/validate";
import { cn } from "@/lib/utils";

interface FileIntakeOptions {
  accepts: FileKind[];
  multiple: boolean;
  onFiles: (files: File[]) => void;
  /** Also take files pasted anywhere on the page. Enable on one target per tool. */
  paste?: boolean;
}

/** Validation, drag state and paste handling for any element that receives files. */
export function useFileIntake({ accepts, multiple, onFiles, paste = false }: FileIntakeOptions) {
  const inputId = useId();
  const [dragging, setDragging] = useState(false);

  const handleFiles = useCallback(
    async (incoming: File[]) => {
      if (incoming.length === 0) return;
      const candidates = multiple ? incoming : incoming.slice(0, 1);
      if (candidates.length < incoming.length) {
        toast.info("This takes one file at a time, so only the first was used.");
      }
      const results = await Promise.all(candidates.map((file) => validateFile(file, accepts)));
      const valid: File[] = [];
      results.forEach((result, index) => {
        if (result.ok) valid.push(candidates[index]);
        else toast.error(result.message);
      });
      if (valid.length > 0) onFiles(valid);
    },
    [accepts, multiple, onFiles],
  );

  useEffect(() => {
    if (!paste) return;
    function onPaste(event: ClipboardEvent) {
      const files = Array.from(event.clipboardData?.files ?? []);
      if (files.length > 0) {
        event.preventDefault();
        void handleFiles(files);
      }
    }
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [paste, handleFiles]);

  return {
    inputId,
    dragging,
    dragProps: {
      onDragOver: (event: DragEvent) => {
        event.preventDefault();
        setDragging(true);
      },
      onDragLeave: (event: DragEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      },
      onDrop: (event: DragEvent) => {
        event.preventDefault();
        setDragging(false);
        void handleFiles(Array.from(event.dataTransfer.files));
      },
    },
    inputProps: {
      id: inputId,
      type: "file" as const,
      className: "sr-only",
      accept: acceptAttribute(accepts),
      multiple,
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
        void handleFiles(Array.from(event.target.files ?? []));
        event.target.value = "";
      },
    },
  };
}

/** Shared upload target: click, keyboard, drag-and-drop or paste from the clipboard. */
export function Dropzone({ accepts, multiple, onFiles }: Omit<FileIntakeOptions, "paste">) {
  const { inputId, dragging, dragProps, inputProps } = useFileIntake({ accepts, multiple, onFiles, paste: true });

  return (
    <label
      htmlFor={inputId}
      {...dragProps}
      className={cn(
        "flex min-h-72 cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border border-dashed p-8 text-center transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent-strong",
        dragging ? "border-accent-strong bg-accent-soft" : "border-border-strong bg-surface hover:bg-subtle/60",
      )}
    >
      <input {...inputProps} />
      <span
        className={cn(
          "flex size-11 items-center justify-center rounded-xl border border-border bg-background transition-transform",
          dragging && "-translate-y-1 text-accent-strong",
        )}
      >
        <CloudUpload className="size-5" aria-hidden="true" />
      </span>
      <span className="text-sm font-medium">
        {dragging ? "Drop to add" : multiple ? "Drop files here, or click to browse" : "Drop a file here, or click to browse"}
      </span>
      <span className="text-sm text-muted-foreground">
        You can also paste from the clipboard. {describeKinds(accepts)}, up to {MAX_FILE_BYTES / (1024 * 1024)} MB.
      </span>
    </label>
  );
}
