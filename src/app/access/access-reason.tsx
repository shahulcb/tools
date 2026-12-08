"use client";

import { useSearchParams } from "next/navigation";

const MESSAGES: Record<string, string> = {
  expired: "That link expired before it opened. Go back and choose Tools again.",
  invalid:
    "We couldn't confirm the link came from your main website. Go back and try again. If it keeps happening, contact support.",
  ended: "Your session has ended. Open Tools again from your main website.",
};

export function AccessReason() {
  const reason = useSearchParams().get("reason") ?? "";
  return (
    <p className="text-base leading-relaxed text-muted-foreground">
      {MESSAGES[reason] ?? "For security, these tools only open from your main website. Log in there and choose Tools."}
    </p>
  );
}
