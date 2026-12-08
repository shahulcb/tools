"use client";

import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

interface PasswordDialogProps {
  wrongAttempt: boolean;
  isAadhaar: boolean;
  onSubmit: (password: string | null) => void;
}

/** Mount with a new key per prompt. The password is passed on to open the PDF and is never kept. */
export function PasswordDialog({ wrongAttempt, isAadhaar, onSubmit }: PasswordDialogProps) {
  const [password, setPassword] = useState("");
  const inputId = useId();
  const errorId = useId();

  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit(password);
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onSubmit(null);
      }}
      title="This PDF is password protected"
      description={
        isAadhaar
          ? "For e-Aadhaar, the password is the first 4 letters of the name in capitals, then the birth year."
          : "Enter the file's password to open it."
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <label htmlFor={inputId} className="text-sm font-medium">
          Password
        </label>
        <input
          id={inputId}
          type="password"
          autoFocus
          autoComplete="off"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          aria-invalid={wrongAttempt}
          aria-describedby={wrongAttempt ? errorId : undefined}
          className="h-9 rounded-lg border border-border-strong bg-background px-3 text-sm"
        />
        {wrongAttempt && (
          <p id={errorId} role="alert" className="text-sm font-medium text-danger">
            That password didn&apos;t work. Check it and try again.
          </p>
        )}
        <div className="mt-1 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => onSubmit(null)}>
            Cancel
          </Button>
          <Button type="submit" disabled={password.length === 0}>
            Open PDF
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
