"use client";

import { LockOpen, X } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { controlClass, Field } from "@/components/tool/controls";
import { Dropzone } from "@/components/tool/dropzone";
import { Button } from "@/components/ui/button";
import { baseName, type OutputFile } from "@/lib/download";
import { decryptPdf, encryptionState, WrongPasswordError, type EncryptionState } from "@/lib/pdf/qpdf";
import { cn, formatBytes } from "@/lib/utils";
import { Panel, pdfOutput, Result, useQueue, useTask } from "../shared";

interface Locked {
  id: string;
  file: File;
  bytes: Uint8Array;
  state: EncryptionState;
  /** A password typed on this card, used instead of the shared one. */
  password: string;
  wrong: boolean;
}

const STATE_NOTES: Record<EncryptionState, string> = {
  none: "Not password protected — nothing to unlock.",
  "needs-password": "Needs a password to open.",
  "restrictions-only": "Opens without a password; printing or copying is restricted.",
};

export function UnlockOperation() {
  const [files, setFiles] = useState<Locked[]>([]);
  const [shared, setShared] = useState("");
  const [result, setResult] = useState<OutputFile[] | null>(null);
  const task = useTask();
  const enqueue = useQueue();
  const sharedId = useId();

  async function add(chosen: File[]) {
    setResult(null);
    await task.run("Checking the PDFs…", async (progress) => {
      const loaded: Locked[] = [];
      for (const [index, file] of chosen.entries()) {
        progress(index / chosen.length, `Checking ${file.name}…`);
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          loaded.push({ id: crypto.randomUUID(), file, bytes, state: await encryptionState(bytes), password: "", wrong: false });
        } catch {
          toast.error(`Couldn't read ${file.name}, so it was left out.`);
        }
      }
      setFiles((previous) => [...previous, ...loaded]);
    });
  }

  function patch(id: string, change: Partial<Locked>) {
    setFiles((previous) => previous.map((item) => (item.id === id ? { ...item, ...change } : item)));
    setResult(null);
  }

  async function unlock(event?: FormEvent) {
    event?.preventDefault();
    await task.run("Unlocking…", async (progress) => {
      const outputs: OutputFile[] = [];
      const failed: string[] = [];
      for (const [index, item] of files.entries()) {
        progress(index / files.length, `Unlocking ${item.file.name}…`);
        try {
          const password = item.state === "needs-password" ? item.password || shared : "";
          const bytes = await decryptPdf(item.bytes, password);
          patch(item.id, { wrong: false });
          outputs.push(pdfOutput(`${baseName(item.file.name)}-unlocked.pdf`, bytes));
        } catch (error) {
          if (!(error instanceof WrongPasswordError)) throw error;
          patch(item.id, { wrong: true });
          failed.push(item.file.name);
        }
      }
      if (failed.length > 0) toast.error(`The password didn't work for ${failed.join(", ")}.`);
      if (outputs.length > 0) setResult(outputs);
    });
  }

  function clear() {
    setFiles([]);
    setResult(null);
    setShared("");
  }

  const needsAny = files.some((item) => item.state === "needs-password");
  const ready = files.length > 0 && files.every((item) => item.state !== "needs-password" || item.password !== "" || shared !== "");

  return (
    <div className="flex flex-col gap-4">
      <Dropzone accepts={["pdf"]} multiple onFiles={(chosen) => void enqueue(() => add(chosen))} />

      {files.length > 0 && (
        <ul className="flex flex-col gap-2">
          {files.map((item) => (
            <li key={item.id} className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-surface p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{item.file.name}</p>
                <p className={cn("text-xs", item.wrong ? "font-medium text-danger" : "text-muted-foreground")}>
                  {item.wrong ? "That password didn't work." : `${formatBytes(item.file.size)} · ${STATE_NOTES[item.state]}`}
                </p>
              </div>
              {item.state === "needs-password" && (
                <input
                  type="password"
                  autoComplete="off"
                  aria-label={`Password for ${item.file.name}`}
                  placeholder="Password for this file"
                  value={item.password}
                  aria-invalid={item.wrong}
                  onChange={(event) => patch(item.id, { password: event.target.value, wrong: false })}
                  className={cn(controlClass, "w-52")}
                />
              )}
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${item.file.name}`}
                onClick={() => { setFiles(files.filter((other) => other.id !== item.id)); setResult(null); }}
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}

      {files.length > 0 && !result && (
        <form onSubmit={(event) => void unlock(event)}>
          <Panel>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Password (used for every file that has no password of its own)" htmlFor={sharedId}>
                <input
                  id={sharedId}
                  type="password"
                  autoComplete="off"
                  placeholder="PDF password"
                  value={shared}
                  onChange={(event) => { setShared(event.target.value); setResult(null); }}
                  className={controlClass}
                />
              </Field>
              <p className="self-end text-sm text-muted-foreground">
                Files that open without a password (only printing / copying is restricted) are unlocked without typing
                anything.
              </p>
            </div>
            {!needsAny && files.every((item) => item.state === "none") && (
              <p role="status" className="text-sm text-muted-foreground">
                None of these PDFs is password protected, so there&apos;s nothing to unlock.
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Only unlock files you&apos;re allowed to open. Passwords are used on this device and aren&apos;t kept.
            </p>
            <Button type="submit" className="self-start" disabled={!ready || task.busy}>
              <LockOpen aria-hidden="true" />
              Unlock
            </Button>
          </Panel>
        </form>
      )}

      {task.progress}
      {result && <Result files={result} zipName="unlocked.zip" summary="The password has been removed." onReset={clear} />}
    </div>
  );
}
