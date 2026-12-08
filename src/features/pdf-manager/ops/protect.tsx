"use client";

import { Eye, EyeOff, Lock } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { Check, controlClass, Field } from "@/components/tool/controls";
import { Dropzone } from "@/components/tool/dropzone";
import { Button } from "@/components/ui/button";
import { baseName, type OutputFile } from "@/lib/download";
import { encryptPdf } from "@/lib/pdf/qpdf";
import { PdfSummary } from "../pdf-summary";
import { Panel, pdfOutput, Result } from "../shared";
import { useSinglePdf } from "../use-single-pdf";

const MIN_LENGTH = 4;

export function ProtectOperation() {
  const { pdf, load, reset, task, passwordDialog } = useSinglePdf();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [permissions, setPermissions] = useState({ print: true, copy: true, modify: false });
  const [result, setResult] = useState<OutputFile[] | null>(null);
  const passwordId = useId();
  const confirmId = useId();
  const errorId = useId();

  const tooShort = password.length > 0 && password.length < MIN_LENGTH;
  const mismatch = confirm.length > 0 && confirm !== password;
  const ready = password.length >= MIN_LENGTH && confirm === password;

  async function protect(event: FormEvent) {
    event.preventDefault();
    if (!pdf || !ready) return;
    await task.run("Protecting…", async () => {
      const bytes = await encryptPdf(pdf.bytes, password, permissions);
      setResult([pdfOutput(`${baseName(pdf.file.name)}-protected.pdf`, bytes)]);
    });
  }

  function clear() {
    reset();
    setResult(null);
    setPassword("");
    setConfirm("");
  }

  if (!pdf) {
    return (
      <div className="flex flex-col gap-4">
        <Dropzone accepts={["pdf"]} multiple={false} onFiles={([file]) => void load(file)} />
        {task.progress}
        {passwordDialog}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <PdfSummary pdf={pdf} onRemove={clear} />
      {!result && (
        <form onSubmit={(event) => void protect(event)}>
          <Panel>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Password to open the PDF" htmlFor={passwordId}>
                <input id={passwordId} type={show ? "text" : "password"} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} aria-describedby={tooShort || mismatch ? errorId : undefined} className={controlClass} />
              </Field>
              <Field label="Repeat the password" htmlFor={confirmId}>
                <input id={confirmId} type={show ? "text" : "password"} autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} aria-invalid={mismatch} className={controlClass} />
              </Field>
            </div>
            <Button variant="ghost" className="-mt-2 self-start" onClick={() => setShow((value) => !value)}>
              {show ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
              {show ? "Hide password" : "Show password"}
            </Button>
            {(tooShort || mismatch) && (
              <p id={errorId} role="alert" className="text-sm font-medium text-danger">
                {tooShort ? `Use at least ${MIN_LENGTH} characters.` : "The two passwords don't match."}
              </p>
            )}
            <fieldset className="flex flex-col gap-1 border-t border-border pt-4">
              <legend className="mb-1 text-xs font-medium text-muted-foreground">People who open it may</legend>
              <Check label="Print" checked={permissions.print} onChange={(print) => setPermissions({ ...permissions, print })} />
              <Check label="Copy text & images" checked={permissions.copy} onChange={(copy) => setPermissions({ ...permissions, copy })} />
              <Check label="Edit / change pages" checked={permissions.modify} onChange={(modify) => setPermissions({ ...permissions, modify })} />
            </fieldset>
            <p className="text-xs text-muted-foreground">Uses AES-256 encryption. Anyone opening the PDF will need this password, and it can&apos;t be recovered if it&apos;s forgotten.</p>
            <Button type="submit" className="self-start" disabled={!ready || task.busy}>
              <Lock aria-hidden="true" />
              Protect with password
            </Button>
          </Panel>
        </form>
      )}
      {task.progress}
      {result && <Result files={result} zipName="protected.zip" summary="The PDF now needs the password to open." onReset={clear} />}
      {passwordDialog}
    </div>
  );
}
