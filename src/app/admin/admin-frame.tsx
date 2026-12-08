"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { History, LayoutDashboard, LogOut, Menu, Moon, Settings, ShieldCheck, Sun, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { brand } from "@/config/brand";
import { cn } from "@/lib/utils";
import { logout } from "./actions";

const LINKS = [
  { id: "panel", href: "/admin", label: "Panel", icon: LayoutDashboard },
  { id: "activity", href: "/admin/activity", label: "Login activity", icon: History },
  { id: "settings", href: "/admin/settings", label: "Settings", icon: Settings },
] as const satisfies readonly { id: string; href: string; label: string; icon: LucideIcon }[];

export type AdminPageId = (typeof LINKS)[number]["id"];

function Logo() {
  return (
    <Link href="/admin" className="flex min-w-0 items-center gap-2.5 rounded-lg" aria-label={`${brand.name} admin home`}>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
        <ShieldCheck className="size-4" aria-hidden="true" />
      </span>
      <span className="min-w-0 leading-tight">
        <span className="font-display block truncate text-base font-medium">{brand.name}</span>
        <span className="block text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-sidebar-muted">Admin</span>
      </span>
    </Link>
  );
}

function Nav({ current, onNavigate }: { current: AdminPageId; onNavigate?: () => void }) {
  return (
    <nav aria-label="Admin" className="flex flex-col gap-0.5">
      {LINKS.map(({ id, href, label, icon: Icon }) => {
        const active = id === current;
        return (
          <Link
            key={id}
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-10 items-center gap-3 rounded-lg px-3 text-sm transition-colors",
              // As in the tools, the current page is a lime pill: lime is only ever a fill on the dark rail.
              active ? "bg-accent font-medium text-accent-foreground" : "text-sidebar-muted hover:bg-sidebar-foreground/10 hover:text-sidebar-foreground",
            )}
          >
            <Icon className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** Who is signed in, and Sign out, at the foot of the sidebar. */
function Account({ username }: { username: string }) {
  return (
    <div className="flex flex-col gap-3 border-t border-sidebar-border pt-4">
      <div className="flex min-w-0 items-center gap-3 px-1">
        <span
          aria-hidden="true"
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sidebar-foreground/10 text-sm font-semibold uppercase"
        >
          {username.slice(0, 1)}
        </span>
        <p className="min-w-0 text-sm leading-tight text-sidebar-muted">
          Signed in as <span className="block truncate font-medium text-sidebar-foreground">{username}</span>
        </p>
      </div>
      <form action={logout}>
        <Button type="submit" variant="secondary" className="w-full">
          <LogOut aria-hidden="true" />
          Sign out
        </Button>
      </form>
    </div>
  );
}

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <Button variant="ghost" size="icon" aria-label="Switch between light and dark theme" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
      <Sun className="hidden dark:block" aria-hidden="true" />
      <Moon className="dark:hidden" aria-hidden="true" />
    </Button>
  );
}

function MobileMenu({ username, current }: { username: string; current: AdminPageId }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation">
          <Menu aria-hidden="true" />
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col gap-5 overflow-y-auto border-r border-sidebar-border bg-sidebar p-4 text-sidebar-foreground outline-none"
        >
          <Dialog.Title className="sr-only">Admin navigation</Dialog.Title>
          <div className="flex items-center justify-between gap-2">
            <Logo />
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Close navigation">
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>
          <div className="flex-1">
            <Nav current={current} onNavigate={() => setOpen(false)} />
          </div>
          <Account username={username} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * The frame of every signed-in admin page: a dark sidebar on wide screens (a slide-in menu on small ones), a slim top bar,
 * and the page itself. It matches the tools' own sidebar, so the admin panel looks like part of the same product.
 */
export function AdminFrame({ username, current, children }: { username: string; current: AdminPageId; children: ReactNode }) {
  const section = LINKS.find((link) => link.id === current)?.label ?? "";
  return (
    <div className="flex min-h-dvh">
      <a
        href="#admin-main"
        className="sr-only z-50 rounded-lg bg-accent px-3 py-2 text-sm text-accent-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to content
      </a>

      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-6 border-r border-sidebar-border bg-sidebar p-4 text-sidebar-foreground lg:flex">
        <div className="flex h-10 items-center px-1">
          <Logo />
        </div>
        <div className="flex-1 overflow-y-auto">
          <Nav current={current} />
        </div>
        <Account username={username} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="glass sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border px-4 lg:px-8">
          <MobileMenu username={username} current={current} />
          <p className="text-sm font-medium text-muted-foreground">{section}</p>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </header>
        <main id="admin-main" tabIndex={-1} className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8 outline-none lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
