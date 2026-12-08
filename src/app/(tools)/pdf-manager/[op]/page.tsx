import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { getOperation, OPERATIONS } from "@/features/pdf-manager/config";
import { OperationView } from "@/features/pdf-manager/operation-view";

interface OperationPageProps {
  params: Promise<{ op: string }>;
}

export function generateStaticParams() {
  return OPERATIONS.map((operation) => ({ op: operation.slug }));
}

export async function generateMetadata({ params }: OperationPageProps): Promise<Metadata> {
  const operation = getOperation((await params).op);
  return operation ? { title: operation.name, description: operation.description } : {};
}

function OperationSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5 shadow-card">
      <Skeleton className="h-7 w-56" />
      <Skeleton className="h-72 rounded-xl" />
      <Skeleton className="h-28 rounded-xl" />
    </div>
  );
}

/** Reads the slug from the URL. Kept in its own component so the page shell can render at once. */
async function Operation({ params }: OperationPageProps) {
  const { op } = await params;
  if (!getOperation(op)) notFound();
  return <OperationView slug={op} />;
}

export default function OperationPage({ params }: OperationPageProps) {
  // Switching operations shows the skeleton immediately, rather than waiting on the URL's params.
  return (
    <Suspense fallback={<OperationSkeleton />}>
      <Operation params={params} />
    </Suspense>
  );
}
