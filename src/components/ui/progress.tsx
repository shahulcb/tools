import { cn } from "@/lib/utils";

/** A labelled progress bar. Without a value it shows ongoing work of unknown length. */
export function Progress({ label, value, className }: { label: string; value: number | null; className?: string }) {
  return (
    <div role="status" className={cn("flex flex-col gap-1.5", className)}>
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{label}</span>
        {value !== null && <span className="tabular-nums">{Math.round(value * 100)}%</span>}
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value === null ? undefined : Math.round(value * 100)}
        className="h-1.5 overflow-hidden rounded-full bg-subtle"
      >
        <div
          className={cn("h-full rounded-full bg-accent transition-[width]", value === null && "w-1/3 animate-pulse motion-reduce:animate-none")}
          style={value === null ? undefined : { width: `${Math.max(2, value * 100)}%` }}
        />
      </div>
    </div>
  );
}
