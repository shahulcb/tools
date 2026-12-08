import { AlertTriangle, CircleCheck } from "lucide-react";
import { cn } from "@/lib/utils";

export interface Requirement {
  label: string;
  ok: boolean;
  /** Warnings don't block, but are worth checking. */
  warning?: boolean;
}

export function Requirements({ items }: { items: Requirement[] }) {
  const blocking = items.filter((item) => !item.ok && !item.warning);
  return (
    <section aria-label="Requirements check" className={cn("flex flex-col gap-2 rounded-xl border p-3", blocking.length === 0 ? "border-success/40 bg-success/5" : "border-border bg-surface")}>
      <p className={cn("flex items-center gap-2 text-sm font-medium", blocking.length === 0 ? "text-success" : "text-foreground")}>
        {blocking.length === 0 ? <CircleCheck className="size-4" aria-hidden="true" /> : null}
        {blocking.length === 0 ? "Meets requirements" : "Not ready yet"}
      </p>
      <ul className="flex flex-col gap-1.5">
        {items.map((item) => {
          const Icon = item.ok ? CircleCheck : AlertTriangle;
          return (
            <li key={item.label} className="flex items-start gap-2 text-xs">
              <Icon className={cn("mt-px size-3.5 shrink-0", item.ok ? "text-success" : item.warning ? "text-muted-foreground" : "text-danger")} aria-hidden="true" />
              <span>
                <span className="sr-only">{item.ok ? "Passes: " : item.warning ? "Check: " : "Fails: "}</span>
                {item.label}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
