import { Check } from "lucide-react";
import type { Tool } from "@/config/tools";
import { cn } from "@/lib/utils";

const steps = ["Upload", "Adjust", "Export"] as const;

function Stepper({ current }: { current: number }) {
  return (
    <ol aria-label="Progress" className="flex items-center gap-2 text-sm">
      {steps.map((step, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li key={step} aria-current={active ? "step" : undefined} className="flex items-center gap-2">
            {index > 0 && <span aria-hidden="true" className="h-px w-6 bg-border-strong" />}
            <span
              className={cn(
                "flex size-5 items-center justify-center rounded-full text-xs font-medium",
                done || active ? "bg-accent text-accent-foreground" : "bg-subtle text-muted-foreground",
              )}
            >
              {done ? <Check className="size-3" aria-label="Done" /> : index + 1}
            </span>
            <span className={active ? "font-medium" : "text-muted-foreground"}>{step}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Title block and Upload → Adjust → Export progress shared by every tool. */
export function ToolHeader({ tool, step }: { tool: Tool; step?: number }) {
  const Icon = tool.icon;
  return (
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-strong ring-1 ring-brass/50">
          <Icon className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h1 className="text-2xl font-medium">{tool.name}</h1>
          <p className="text-sm text-muted-foreground">{tool.description}</p>
        </div>
      </div>
      {step !== undefined && <Stepper current={step} />}
    </header>
  );
}
