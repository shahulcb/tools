"use client";

import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { CARD_H, CARD_W, cutMarks, paginate, type Layout } from "./layout";
import type { SheetItem } from "./store";

function SheetPage({ items, layout, showCuts, firstNumber }: { items: SheetItem[]; layout: Layout; showCuts: boolean; firstNumber: number }) {
  return (
    <svg
      viewBox={`0 0 ${layout.pageWidth} ${layout.pageHeight}`}
      role="img"
      aria-label={`Sheet with cards ${firstNumber} to ${firstNumber + items.length - 1}`}
      className="h-auto w-full bg-white shadow-sm ring-1 ring-black/10"
    >
      {items.map((item, index) => {
        const slot = layout.slots[index];
        const cards = item.back
          ? [{ position: slot.front, url: item.front.url }, { position: slot.back, url: item.back.url }]
          : [{ position: slot.front, url: item.front.url }];
        return (
          <g key={item.id}>
            {showCuts &&
              cards
                .flatMap((card) => cutMarks(card.position))
                .map((line, lineIndex) => <line key={lineIndex} {...line} stroke="#000" strokeWidth={0.12} />)}
            {cards.map((card) => (
              <image key={card.url} href={card.url} x={card.position.x} y={card.position.y} width={CARD_W} height={CARD_H} preserveAspectRatio="none" />
            ))}
          </g>
        );
      })}
    </svg>
  );
}

interface SheetPreviewProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: SheetItem[];
  layout: Layout;
  showCuts: boolean;
  onRemove: (id: string) => void;
}

export function SheetPreview({ open, onOpenChange, items, layout, showCuts, onRemove }: SheetPreviewProps) {
  const pages = paginate(items, layout.capacity);
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Preview sheet"
      description={`${items.length} ${items.length === 1 ? "card" : "cards"} on ${pages.length} ${pages.length === 1 ? "page" : "pages"}. Print at 100% with no scaling to keep true card size.`}
      className="max-w-3xl"
    >
      <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_14rem]">
        <div className="flex max-h-[68vh] flex-col gap-4 overflow-y-auto rounded-lg bg-subtle p-4">
          {pages.map((page, index) => (
            <SheetPage key={index} items={page} layout={layout} showCuts={showCuts} firstNumber={index * layout.capacity + 1} />
          ))}
        </div>
        <ul className="flex max-h-[68vh] flex-col gap-2 overflow-y-auto">
          {items.map((item, index) => (
            <li key={item.id} className="flex items-center gap-2 rounded-lg border border-border p-2 text-sm">
              {/* Local object URL, so next/image optimisation doesn't apply. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={item.front.url} alt="" className="h-9 w-14 rounded object-cover" />
              <span className="min-w-0 flex-1 truncate">Card {index + 1}</span>
              <Button variant="ghost" size="icon" className="size-8" aria-label={`Remove card ${index + 1}`} onClick={() => onRemove(item.id)}>
                <Trash2 aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}
