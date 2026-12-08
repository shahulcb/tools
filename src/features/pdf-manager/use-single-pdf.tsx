"use client";

import { useEffect, useRef, useState } from "react";
import { openPdf, type OpenedPdf } from "@/lib/pdf/open";
import { PdfRenderer } from "@/lib/pdf/render";
import { usePasswordPrompt, useTask } from "./shared";

const THUMB_WIDTH = 180;

export interface LoadedPdf extends OpenedPdf {
  file: File;
  renderer: PdfRenderer;
}

/** Loads one PDF for an operation, with password handling and page thumbnails drawn as they're ready. */
export function useSinglePdf() {
  const [pdf, setPdf] = useState<LoadedPdf | null>(null);
  const [thumbnails, setThumbnails] = useState<(string | null)[]>([]);
  const task = useTask();
  const password = usePasswordPrompt();
  const current = useRef<LoadedPdf | null>(null);

  useEffect(
    () => () => {
      void current.current?.renderer.destroy();
    },
    [],
  );

  async function load(file: File) {
    await task.run("Opening the PDF…", async () => {
      const opened = await openPdf(file, password.askPassword);
      await current.current?.renderer.destroy();
      current.current = null;
      const renderer = await PdfRenderer.open(opened.bytes);
      const loaded = { ...opened, file, renderer };
      current.current = loaded;
      setPdf(loaded);
      setThumbnails(Array(opened.pageCount).fill(null));
      void drawThumbnails(loaded);
    });
  }

  async function drawThumbnails(loaded: LoadedPdf) {
    for (let index = 0; index < loaded.pageCount; index++) {
      if (current.current !== loaded) return;
      try {
        const canvas = await loaded.renderer.render(index, { width: THUMB_WIDTH });
        const url = canvas.toDataURL("image/jpeg", 0.75);
        if (current.current !== loaded) return;
        setThumbnails((previous) => previous.map((value, i) => (i === index ? url : value)));
      } catch {
        // A page that can't be drawn keeps its placeholder. It still works in the output.
      }
    }
  }

  function reset() {
    void current.current?.renderer.destroy();
    current.current = null;
    setPdf(null);
    setThumbnails([]);
  }

  return { pdf, thumbnails, load, reset, task, passwordDialog: password.dialog };
}
