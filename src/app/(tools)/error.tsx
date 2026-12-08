"use client";

import { TriangleAlert } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export default function ToolError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-3 py-20 text-center">
      <TriangleAlert className="size-6 text-muted-foreground" aria-hidden="true" />
      <h1 className="text-lg font-semibold tracking-tight">This tool hit a problem</h1>
      <p className="text-sm text-muted-foreground">
        Your files weren&apos;t uploaded anywhere. Try again, and if it keeps happening, reload the page.
      </p>
      <Button variant="secondary" onClick={retry}>
        Try again
      </Button>
    </div>
  );
}
