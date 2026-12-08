import { Skeleton } from "@/components/ui/skeleton";

/** Shown while a tool's page loads, shaped like the tool itself so nothing jumps. */
export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="mx-auto flex max-w-6xl flex-col gap-5">
      <div className="flex items-center gap-3">
        <Skeleton className="size-11 rounded-xl" />
        <div className="flex flex-col gap-2">
          <Skeleton className="h-6 w-56" />
          <Skeleton className="h-4 w-80" />
        </div>
        <Skeleton className="ml-auto hidden h-6 w-60 rounded-full sm:block" />
      </div>
      <Skeleton className="h-20 rounded-xl" />
      <div className="grid gap-5 sm:grid-cols-2">
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
      <Skeleton className="h-16 rounded-xl" />
    </div>
  );
}
