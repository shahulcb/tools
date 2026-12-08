"use client";

import { CircleCheck, Download, Plug, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { Check, controlClass, Field } from "@/components/tool/controls";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { AGENT_DOWNLOAD, listScanners, type ScannerDevice, type ScannerSettings } from "./scanner";

interface ScannerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: ScannerSettings;
  onSave: (settings: ScannerSettings) => void;
}

/** Where the scanner is set up: the agent's address, then which scanner and at what quality. */
export function ScannerDialog({ open, onOpenChange, settings, onSave }: ScannerDialogProps) {
  const [draft, setDraft] = useState(settings);
  const [devices, setDevices] = useState<ScannerDevice[] | null>(null);
  const [state, setState] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);

  function change(patch: Partial<ScannerSettings>) {
    setDraft((current) => ({ ...current, ...patch }));
    setState(null);
  }

  async function test() {
    setTesting(true);
    setState(null);
    try {
      const found = await listScanners(draft.address);
      setDevices(found);
      if (found.length > 0 && !found.some((device) => device.id === draft.scanner)) {
        setDraft((current) => ({ ...current, scanner: found[0].id }));
      }
      setState({
        ok: true,
        message: found.length > 0 ? `Connected. ${found.length} scanner${found.length === 1 ? "" : "s"} found.` : "Connected, but the agent reported no scanner.",
      });
    } catch (error) {
      setDevices(null);
      setState({ ok: false, message: error instanceof Error ? error.message : "Couldn't reach the scan agent." });
    } finally {
      setTesting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Scanner settings"
      description="The scan agent is found automatically. Only change the address if yours listens somewhere else."
    >
      <Field label="Agent address" htmlFor="scan-address">
        <input
          id="scan-address"
          value={draft.address}
          spellCheck={false}
          placeholder="http://127.0.0.1:17654"
          onChange={(event) => change({ address: event.target.value })}
          className={cn(controlClass, "w-full font-mono text-xs")}
        />
      </Field>

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" disabled={testing || draft.address.trim() === ""} onClick={() => void test()}>
          <Plug aria-hidden="true" />
          {testing ? "Testing…" : "Test connection"}
        </Button>
        {state && (
          <p role="status" className={cn("flex items-center gap-1.5 text-xs", state.ok ? "text-success" : "font-medium text-danger")}>
            {state.ok ? <CircleCheck className="size-3.5" aria-hidden="true" /> : <TriangleAlert className="size-3.5" aria-hidden="true" />}
            {state.message}
          </p>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Scanner" htmlFor="scan-device">
          {devices && devices.length > 0 ? (
            <select id="scan-device" value={draft.scanner} onChange={(event) => change({ scanner: event.target.value })} className={controlClass}>
              {devices.map((device) => (
                <option key={device.id} value={device.id}>{device.name}</option>
              ))}
            </select>
          ) : (
            <input
              id="scan-device"
              value={draft.scanner}
              placeholder="First scanner (0)"
              onChange={(event) => change({ scanner: event.target.value })}
              className={controlClass}
            />
          )}
        </Field>
        <Field label="Resolution" htmlFor="scan-dpi">
          <select id="scan-dpi" value={draft.dpi} onChange={(event) => change({ dpi: Number(event.target.value) })} className={controlClass}>
            <option value={100}>100 DPI — fastest</option>
            <option value={150}>150 DPI — small files</option>
            <option value={200}>200 DPI — good</option>
            <option value={300}>300 DPI — documents</option>
            <option value={600}>600 DPI — fine detail</option>
          </select>
        </Field>
        <Field label="Colour" htmlFor="scan-colour">
          <select
            id="scan-colour"
            value={draft.colour}
            onChange={(event) => change({ colour: event.target.value as ScannerSettings["colour"] })}
            className={controlClass}
          >
            <option value="colour">Colour</option>
            <option value="grey">Greyscale</option>
            <option value="bw">Black and white</option>
          </select>
        </Field>
      </div>

      <Button variant="secondary" asChild className="self-start">
        <a href={AGENT_DOWNLOAD} download>
          <Download aria-hidden="true" />
          Download scan agent (Windows)
        </a>
      </Button>

      <Check label="Also keep a copy in this computer's Pictures folder" checked={draft.saveCopy} onChange={(saveCopy) => change({ saveCopy })} />

      <ol className="list-decimal rounded-lg bg-subtle py-3 pl-8 pr-3 text-xs text-muted-foreground">
        <li>Connect the scanner to this computer and install its driver.</li>
        <li>Download the scan agent above, unzip it, and double-click <span className="font-mono">Install-ScanAgent.bat</span>.</li>
        <li>It starts by itself at sign-in. The badge on the page turns green when it is running. If the browser asks to allow access to devices on your network, choose Allow.</li>
      </ol>

      <p className="rounded-lg bg-subtle p-3 text-xs text-muted-foreground">
        The agent runs on this computer and talks to the scanner directly. Pages come straight into this browser — nothing is
        uploaded. The agent must allow this site to call it, or the browser will block the request.
      </p>

      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button onClick={() => onSave(draft)}>Save settings</Button>
      </div>
    </Dialog>
  );
}
