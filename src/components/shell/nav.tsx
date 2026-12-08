"use client";

import { House, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as Tooltip from "@radix-ui/react-tooltip";
import { categories, toolHref, tools, toolsInCategory } from "@/config/tools";
import { cn } from "@/lib/utils";

function NavLink({
  href,
  label,
  icon: Icon,
  compact,
  onNavigate,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  compact: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  // A tool's sub-pages count as the tool, unless another tool owns that exact page.
  const ownedElsewhere = tools.some((tool) => toolHref(tool) === pathname && toolHref(tool) !== href);
  const active = pathname === href || (href !== "/" && pathname.startsWith(`${href}/`) && !ownedElsewhere);
  const link = (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      aria-label={compact ? label : undefined}
      className={cn(
        "relative flex h-9 items-center gap-3 rounded-lg px-2.5 text-sm transition-colors",
        compact && "w-9 justify-center px-0 lg:w-full lg:justify-start lg:px-2.5",
        // On the ink rail the current tool is a lime pill, as elsewhere lime is only ever a fill.
        active
          ? "bg-accent font-medium text-accent-foreground"
          : "text-sidebar-muted hover:bg-sidebar-foreground/10 hover:text-sidebar-foreground",
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      <span className={cn("truncate", compact && "hidden lg:inline")}>{label}</span>
    </Link>
  );

  if (!compact) return link;
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{link}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side="right"
          sideOffset={8}
          className="z-50 rounded-md bg-foreground px-2 py-1 text-xs text-background lg:hidden"
        >
          {label}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

/** `compact` collapses to an icon rail on tablet widths and expands at the lg breakpoint. */
export function Nav({ compact = false, onNavigate }: { compact?: boolean; onNavigate?: () => void }) {
  return (
    <nav aria-label="Tools" className="flex flex-col gap-5">
      <div>
        <NavLink href="/" label="Dashboard" icon={House} compact={compact} onNavigate={onNavigate} />
      </div>
      {categories.map((category) => (
        <div key={category.id} className="flex flex-col gap-0.5">
          <h2
            className={cn(
              "mb-1 px-2.5 text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-sidebar-muted",
              compact && "sr-only lg:not-sr-only",
            )}
          >
            {category.label}
          </h2>
          {toolsInCategory(category.id).map((tool) => (
            <NavLink
              key={tool.slug}
              href={toolHref(tool)}
              label={tool.name}
              icon={tool.icon}
              compact={compact}
              onNavigate={onNavigate}
            />
          ))}
        </div>
      ))}
    </nav>
  );
}
