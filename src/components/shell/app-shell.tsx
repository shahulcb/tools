"use client";

import { ArrowLeft, Menu, Moon, Printer, Search, ShieldCheck, Sun, X } from "lucide-react";
import Link from "next/link";
import { useTheme } from "next-themes";
import * as Dialog from "@radix-ui/react-dialog";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useBrand } from "./brand-store";
import { CommandPalette } from "./command-palette";
import { Nav } from "./nav";
import { usePalette } from "./palette-store";

const subscribeNever = () => () => {};

function useIsMac() {
  return useSyncExternalStore(
    subscribeNever,
    () => /mac|iphone|ipad/i.test(navigator.userAgent),
    () => false,
  );
}

function Logo({ compact = false }: { compact?: boolean }) {
  const brand = useBrand();
  const nameClass = compact ? "font-display hidden truncate text-lg font-medium lg:inline" : "font-display truncate text-lg font-medium";

  // The brand comes from a browser cookie, so the server renders a placeholder of the same size.
  if (!brand) {
    return (
      <span className="flex items-center gap-2.5" aria-hidden="true">
        <span className="size-7 rounded-lg bg-subtle" />
        <span className={compact ? "hidden h-4 w-24 rounded bg-subtle lg:block" : "h-4 w-24 rounded bg-subtle"} />
      </span>
    );
  }

  return (
    <Link href="/" aria-label={`${brand.name} tools home`} className="flex min-w-0 items-center gap-2.5 rounded-lg">
      {brand.logoSrc ? (
        // Served from this site by /brand/logo; a plain img keeps any logo shape.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={brand.logoSrc} alt="" className="h-7 w-auto max-w-9 shrink-0 object-contain lg:max-w-24" />
      ) : (
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
          <Printer className="size-4" aria-hidden="true" />
        </span>
      )}
      <span className={nameClass}>{brand.name}</span>
    </Link>
  );
}

/** Back to the main website, plus who is signed in there. */
function MainSiteLink() {
  const brand = useBrand();
  if (!brand?.fromMainSite) return null;
  return (
    <>
      {brand.userName && (
        <span className="hidden max-w-40 truncate text-sm text-muted-foreground lg:inline">{brand.userName}</span>
      )}
      <Button variant="secondary" asChild>
        {/* /leave redirects to the main website, so a full page load, not client routing. */}
        { }
        <a href="/leave" aria-label={`Back to ${brand.name}`}>
          <ArrowLeft aria-hidden="true" />
          <span className="hidden sm:inline">Back to {brand.name}</span>
        </a>
      </Button>
    </>
  );
}

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Switch between light and dark theme"
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
    >
      <Sun className="hidden dark:block" aria-hidden="true" />
      <Moon className="dark:hidden" aria-hidden="true" />
    </Button>
  );
}

function SearchButton() {
  const setOpen = usePalette((state) => state.setOpen);
  const isMac = useIsMac();
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      aria-keyshortcuts={isMac ? "Meta+K" : "Control+K"}
      className="flex h-9 w-full max-w-xs items-center gap-2 rounded-lg border border-border bg-surface px-3 text-sm text-muted-foreground transition-colors hover:bg-subtle"
    >
      <Search className="size-4 shrink-0" aria-hidden="true" />
      <span className="truncate">Search tools</span>
      <kbd className="ml-auto hidden rounded border border-border bg-subtle px-1.5 font-sans text-xs sm:block">
        {isMac ? "⌘K" : "Ctrl K"}
      </kbd>
    </button>
  );
}

function MobileNav() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button variant="ghost" size="icon" className="md:hidden" aria-label="Open navigation">
          <Menu aria-hidden="true" />
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content className="fixed inset-y-0 left-0 z-50 w-72 overflow-y-auto border-r border-sidebar-border bg-sidebar p-4 text-sidebar-foreground outline-none">
          <Dialog.Title className="sr-only">Navigation</Dialog.Title>
          <div className="mb-5 flex items-center justify-between">
            <Logo />
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Close navigation">
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>
          <Nav onNavigate={() => setOpen(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh">
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-accent px-3 py-2 text-sm text-accent-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to content
      </a>

      <aside className="sticky top-0 hidden h-dvh w-16 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground md:flex lg:w-60">
        <div className="flex h-14 shrink-0 items-center justify-center px-4 lg:justify-start">
          <Logo compact />
        </div>
        <div className="flex-1 overflow-y-auto px-3.5 pb-4 pt-2 lg:px-3">
          <Nav compact />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="glass sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border px-4 lg:px-8">
          <MobileNav />
          <SearchButton />
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden items-center gap-1.5 text-xs text-muted-foreground sm:flex">
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              Files stay on this device
            </span>
            <ThemeToggle />
            <MainSiteLink />
          </div>
        </header>
        <main id="main" tabIndex={-1} className="flex-1 px-4 py-8 outline-none lg:px-8">
          {children}
        </main>
      </div>

      <CommandPalette />
    </div>
  );
}
