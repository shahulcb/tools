"use client";

import { RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { resetBuiltInRule } from "./actions";

/** Puts an adjusted built-in ID type back to the tool's own cutting. */
export function ResetBuiltInButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <>
      <Button
        variant="ghost"
        disabled={pending}
        aria-label={`Reset ${name} to the tool's own cutting`}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const result = await resetBuiltInRule(id);
            if (!result.ok) return setError(result.error);
            router.refresh();
          });
        }}
      >
        <RotateCcw aria-hidden="true" />
        {pending ? "Resetting…" : "Reset"}
      </Button>
      {error && (
        <p role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      )}
    </>
  );
}
