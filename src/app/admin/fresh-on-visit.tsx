"use client";

import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * With Cache Components, a page you navigate away from is kept alive in the background, state and all, and shows exactly as
 * you left it when you return. For a form that's wrong: a typed but unsent password, an old error message, or the previous
 * entry in "New ID type" would all reappear, and so would a half-made change to an ID type's cutting rule.
 *
 * When the page is hidden, the layout effect's cleanup runs, and a moment later the form is given a new key, so it is
 * rebuilt empty while nobody is looking. It is already fresh when you come back, with nothing flashing past.
 *
 * In development React mounts every component, unmounts it and mounts it again on purpose, to catch mistakes. That looks
 * the same as a hide followed at once by a show, so the reset is cancelled if the effect runs again straight away.
 * Without that, the form would be rebuilt just after it appeared and swallow whatever was typed into it first.
 */
export function FreshOnVisit({ children }: { children: ReactNode }) {
  const [generation, setGeneration] = useState(0);
  const reset = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useLayoutEffect(() => {
    clearTimeout(reset.current);
    return () => {
      reset.current = setTimeout(() => setGeneration((current) => current + 1), 0);
    };
  }, []);

  return <Fragment key={generation}>{children}</Fragment>;
}
