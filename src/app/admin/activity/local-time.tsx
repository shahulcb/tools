"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

function format(iso: string, timeZone?: string): string {
  const text = new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "medium", timeZone });
  return timeZone ? `${text} ${timeZone}` : text;
}

/**
 * A time shown in the viewer's own time zone. The server doesn't know it, so the first paint is in UTC, labelled,
 * and the browser then swaps in its local time. Nothing is ever shown as local time that isn't.
 */
export function LocalTime({ iso }: { iso: string }) {
  const text = useSyncExternalStore(
    subscribe,
    () => format(iso),
    () => format(iso, "UTC"),
  );
  return (
    <time dateTime={iso} className="tabular-nums">
      {text}
    </time>
  );
}
