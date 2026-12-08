"use client";

import { ArrowLeft, ArrowRight, RotateCcw, RotateCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export interface GridPage {
  key: string;
  /** 0-based page in the original PDF. */
  source: number;
  rotation: number;
}

interface PageGridProps {
  pages: GridPage[];
  thumbnails: (string | null)[];
  /** When set, clicking a page selects it. */
  selected?: Set<string>;
  onToggle?: (key: string) => void;
  /** When set, pages can be reordered, turned and deleted. */
  onChange?: (pages: GridPage[]) => void;
}

export function PageGrid({ pages, thumbnails, selected, onToggle, onChange }: PageGridProps) {
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);

  function move(from: number, to: number) {
    if (!onChange || from === to || to < 0 || to >= pages.length) return;
    const next = [...pages];
    const [page] = next.splice(from, 1);
    next.splice(to, 0, page);
    onChange(next);
  }

  function update(index: number, change: Partial<GridPage>) {
    onChange?.(pages.map((page, i) => (i === index ? { ...page, ...change } : page)));
  }

  return (
    <ul aria-label="Pages" className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3">
      {pages.map((page, index) => {
        const thumbnail = thumbnails[page.source];
        const isSelected = selected?.has(page.key) ?? false;
        const label = `Page ${page.source + 1}`;
        return (
          <li
            key={page.key}
            draggable={Boolean(onChange)}
            onDragStart={(event) => {
              setDragging(index);
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", String(index));
            }}
            onDragOver={(event) => {
              if (dragging === null) return;
              event.preventDefault();
              setOver(index);
            }}
            onDragLeave={() => setOver((current) => (current === index ? null : current))}
            onDrop={(event) => {
              event.preventDefault();
              if (dragging !== null) move(dragging, index);
              setDragging(null);
              setOver(null);
            }}
            onDragEnd={() => {
              setDragging(null);
              setOver(null);
            }}
            className={cn(
              "flex flex-col gap-1.5 rounded-lg border bg-background p-2 transition-colors",
              isSelected ? "border-accent-strong ring-2 ring-accent-strong/40" : "border-border",
              over === index && dragging !== index && "border-accent-strong bg-accent-soft",
              dragging === index && "opacity-50",
              onChange && "cursor-grab active:cursor-grabbing",
            )}
          >
            <button
              type="button"
              disabled={!onToggle}
              aria-pressed={onToggle ? isSelected : undefined}
              aria-label={onToggle ? `${isSelected ? "Deselect" : "Select"} ${label.toLowerCase()}` : label}
              onClick={() => onToggle?.(page.key)}
              className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded bg-subtle disabled:cursor-[inherit]"
            >
              {thumbnail ? (
                // eslint-disable-next-line @next/next/no-img-element -- Local data URL, not optimisable.
                <img
                  src={thumbnail}
                  alt=""
                  draggable={false}
                  style={{ transform: `rotate(${page.rotation}deg)` }}
                  className="max-h-full max-w-full bg-white shadow-sm transition-transform"
                />
              ) : (
                <Skeleton className="size-full" />
              )}
            </button>
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs tabular-nums text-muted-foreground">{label}</span>
              {onChange && (
                <span className="flex">
                  <Button variant="ghost" size="icon" className="size-6 [&_svg]:size-3.5" aria-label={`Move ${label.toLowerCase()} earlier`} disabled={index === 0} onClick={() => move(index, index - 1)}>
                    <ArrowLeft aria-hidden="true" />
                  </Button>
                  <Button variant="ghost" size="icon" className="size-6 [&_svg]:size-3.5" aria-label={`Move ${label.toLowerCase()} later`} disabled={index === pages.length - 1} onClick={() => move(index, index + 1)}>
                    <ArrowRight aria-hidden="true" />
                  </Button>
                </span>
              )}
            </div>
            {onChange && (
              <div className="flex justify-between border-t border-border pt-1">
                <Button variant="ghost" size="icon" className="size-7" aria-label={`Rotate ${label.toLowerCase()} left`} onClick={() => update(index, { rotation: page.rotation - 90 })}>
                  <RotateCcw aria-hidden="true" />
                </Button>
                <Button variant="ghost" size="icon" className="size-7" aria-label={`Rotate ${label.toLowerCase()} right`} onClick={() => update(index, { rotation: page.rotation + 90 })}>
                  <RotateCw aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7 hover:text-danger"
                  aria-label={`Delete ${label.toLowerCase()}`}
                  disabled={pages.length === 1}
                  onClick={() => onChange(pages.filter((_, i) => i !== index))}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function initialPages(count: number): GridPage[] {
  return Array.from({ length: count }, (_, source) => ({ key: `p${source}`, source, rotation: 0 }));
}
