"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { OPERATIONS } from "./config";

export function OperationNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="PDF tools" className="rounded-xl border border-border bg-surface p-2 lg:p-3">
      <ul className="flex gap-1 overflow-x-auto lg:flex-col">
        {OPERATIONS.map((operation) => {
          const href = `/pdf-manager/${operation.slug}`;
          const active = pathname === href;
          const Icon = operation.icon;
          return (
            <li key={operation.slug} className="shrink-0">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-10 items-center gap-3 rounded-lg px-3 text-sm whitespace-nowrap transition-colors",
                  active ? "bg-accent text-accent-foreground font-medium" : "text-muted-foreground hover:bg-subtle hover:text-foreground",
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                {operation.name}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
