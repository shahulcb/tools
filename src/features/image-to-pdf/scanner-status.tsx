"use client";

import { cn } from "@/lib/utils";
import { AGENT_DOWNLOAD } from "./scanner";
import { useScannerAgent } from "./use-scanner-agent";

interface ScannerStatusProps {
  /** The address saved in scanner settings, tried first. */
  address: string | undefined;
  onSetup: () => void;
  /** True while a scan is running; the badge keeps its last answer instead of asking the busy agent. */
  paused?: boolean;
}

/** A small badge that says whether the scan agent is running and which scanner it can see. */
export function ScannerStatus({ address, onSetup, paused }: ScannerStatusProps) {
  const agent = useScannerAgent(address, paused);

  const view =
    agent.status === "checking"
      ? { tone: "text-muted-foreground", dot: "bg-muted-foreground/50", text: "Checking for the scanner agent…" }
      : agent.status === "offline"
        ? { tone: "text-danger", dot: "bg-danger", text: "Scanner agent not running" }
        : agent.scanners.length === 0
          ? { tone: "text-warning", dot: "bg-warning", text: "Scanner agent running · no scanner found" }
          : {
              tone: "text-success",
              dot: "bg-success",
              text:
                agent.scanners.length === 1
                  ? `Scanner agent running · ${agent.scanners[0].name}`
                  : `Scanner agent running · ${agent.scanners.length} scanners`,
            };

  return (
    <p role="status" className={cn("flex min-w-0 items-center gap-2 text-xs font-medium", view.tone)}>
      <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", view.dot)} />
      <span className="truncate">{view.text}</span>
      {agent.status === "offline" && (
        <>
          <a href={AGENT_DOWNLOAD} download className="shrink-0 underline underline-offset-2 hover:no-underline">
            Download agent
          </a>
          <button type="button" onClick={onSetup} className="shrink-0 underline underline-offset-2 hover:no-underline">
            How to set up
          </button>
        </>
      )}
    </p>
  );
}
