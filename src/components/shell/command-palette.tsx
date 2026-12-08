"use client";

import { Command } from "cmdk";
import { House, Monitor, Moon, Search, Sun, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect, type ReactNode } from "react";
import { categories, toolHref, toolsInCategory } from "@/config/tools";
import { usePalette } from "./palette-store";

const groupClass =
  "px-2 pb-2 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground";

function Item({
  icon: Icon,
  value,
  keywords,
  onSelect,
  children,
}: {
  icon: LucideIcon;
  value: string;
  keywords?: string[];
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <Command.Item
      value={value}
      keywords={keywords}
      onSelect={onSelect}
      className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm data-[selected=true]:bg-subtle"
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      {children}
    </Command.Item>
  );
}

export function CommandPalette() {
  const { open, setOpen, toggle } = usePalette();
  const router = useRouter();
  const { setTheme } = useTheme();

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        toggle();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggle]);

  function run(action: () => void) {
    setOpen(false);
    action();
  }

  return (
    <Command.Dialog
      open={open}
      onOpenChange={setOpen}
      label="Search tools and commands"
      overlayClassName="glass-dim fixed inset-0 z-50"
      contentClassName="fixed left-1/2 top-[14vh] z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-surface shadow-2xl outline-none"
    >
      <div className="flex items-center gap-3 border-b border-border px-4">
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <Command.Input
          placeholder="Search tools, e.g. merge, aadhaar, passport…"
          className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
      </div>
      <Command.List className="max-h-[min(24rem,60vh)] overflow-y-auto pt-2">
        <Command.Empty className="px-4 py-8 text-center text-sm text-muted-foreground">
          No tools match that search.
        </Command.Empty>
        {categories.map((category) => (
          <Command.Group key={category.id} heading={category.label} className={groupClass}>
            {toolsInCategory(category.id).map((tool) => (
              <Item
                key={tool.slug}
                icon={tool.icon}
                value={tool.name}
                keywords={[...tool.keywords, tool.description]}
                onSelect={() => run(() => router.push(toolHref(tool)))}
              >
                {tool.name}
              </Item>
            ))}
          </Command.Group>
        ))}
        <Command.Group heading="General" className={groupClass}>
          <Item icon={House} value="Go to dashboard" keywords={["home"]} onSelect={() => run(() => router.push("/"))}>
            Go to dashboard
          </Item>
          <Item icon={Sun} value="Use light theme" onSelect={() => run(() => setTheme("light"))}>
            Use light theme
          </Item>
          <Item icon={Moon} value="Use dark theme" onSelect={() => run(() => setTheme("dark"))}>
            Use dark theme
          </Item>
          <Item icon={Monitor} value="Use system theme" onSelect={() => run(() => setTheme("system"))}>
            Use system theme
          </Item>
        </Command.Group>
      </Command.List>
    </Command.Dialog>
  );
}
