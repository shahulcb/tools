"use client";

import type { ComponentType } from "react";
import { getOperation } from "./config";
import { CompressOperation } from "./ops/compress";
import { CropOperation } from "./ops/crop";
import { ImageToPdfOperation } from "./ops/image-to-pdf";
import { MergeOperation } from "./ops/merge";
import { OrganizeOperation } from "./ops/organize";
import { PdfToImageOperation } from "./ops/pdf-to-image";
import { ProtectOperation } from "./ops/protect";
import { SplitOperation } from "./ops/split";
import { UnlockOperation } from "./ops/unlock";

const VIEWS: Record<string, ComponentType> = {
  merge: MergeOperation,
  split: SplitOperation,
  compress: CompressOperation,
  "image-to-pdf": ImageToPdfOperation,
  "pdf-to-image": PdfToImageOperation,
  unlock: UnlockOperation,
  protect: ProtectOperation,
  organize: OrganizeOperation,
  crop: CropOperation,
};

export function OperationView({ slug }: { slug: string }) {
  const operation = getOperation(slug);
  const View = VIEWS[slug];
  if (!operation || !View) return null;
  const Icon = operation.icon;
  return (
    <section aria-labelledby="operation-title" className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5 shadow-card">
      <header>
        <h2 id="operation-title" className="font-display flex items-center gap-2 text-xl font-medium">
          <Icon className="size-5 text-accent-strong" aria-hidden="true" />
          {operation.name}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{operation.description}</p>
      </header>
      <View />
      <p className="text-xs text-muted-foreground">Your files stay in this browser. Nothing is uploaded.</p>
    </section>
  );
}
