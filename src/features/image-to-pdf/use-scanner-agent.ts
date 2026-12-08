"use client";

import { useEffect, useState } from "react";
import { findAgent, listScanners, type ScannerDevice } from "./scanner";

export type AgentState =
  | { status: "checking" }
  | { status: "offline" }
  | { status: "running"; address: string; scanners: ScannerDevice[] };

const POLL_MS = 8000;

/**
 * Keeps an eye on whether the scan agent is running on this computer, so the page can say so
 * before anyone presses Scan. Re-checks every few seconds and whenever the tab comes back.
 * `paused` stops the checks, for the time a scan is running.
 */
export function useScannerAgent(preferredAddress: string | undefined, paused = false): AgentState {
  const [state, setState] = useState<AgentState>({ status: "checking" });

  useEffect(() => {
    if (paused) return; // the agent handles one request at a time, so leave it alone while it scans
    let cancelled = false;

    async function check() {
      if (document.visibilityState === "hidden") return;
      const address = await findAgent(preferredAddress);
      if (cancelled) return;
      if (!address) {
        setState({ status: "offline" });
        return;
      }
      try {
        const scanners = await listScanners(address);
        if (!cancelled) setState({ status: "running", address, scanners });
      } catch {
        if (!cancelled) setState({ status: "offline" });
      }
    }

    void check();
    const timer = setInterval(() => void check(), POLL_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [preferredAddress, paused]);

  return state;
}
