"use client";

import { Crop as CropIcon, Eye, FileUp } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { controlClass, Field } from "@/components/tool/controls";
import { useFileIntake } from "@/components/tool/dropzone";
import { Button } from "@/components/ui/button";
import type { FileKind } from "@/lib/files/validate";
import { rotateQuadClockwise } from "@/lib/image/quad";
import { PdfCancelledError, type AskPassword } from "@/lib/pdf/render";
import { cn } from "@/lib/utils";
import { CardPanel, type PanelFrame } from "./card-panel";
import { AUTO_ID_TYPE, isBuiltInId, isCustomId, type IdType, type IdTypeId } from "./config";
import { withCustomTypes } from "./custom-types";
import { CropDialog } from "./crop-dialog";
import { loadFile, planFile, recogniseFile, type LoadedFile, type Plan } from "./intake";
import { PasswordDialog } from "./password-dialog";
import type { SidesStore } from "./sides-store";
import { useIdTypeSetup } from "./use-custom-types";
import { getTemplate, saveTemplateSide, type SideKey } from "./templates";

const DEFAULT_ACCEPTS: FileKind[] = ["pdf", "jpeg", "png", "webp"];
const SIDE_NAMES: Record<SideKey, string> = { front: "Front", back: "Back" };

function friendlyLoadError(file: File) {
  return `Couldn't read ${file.name}. The file may be damaged, so try saving or downloading it again.`;
}

export interface CardWorkflowOptions {
  /** The tool's fixed ID types, in the order they appear in the picker. The admin panel can't change them. */
  idTypes: readonly IdType[];
  /** Which tool this is, so the types an admin added for it can be listed after the fixed ones. */
  tool: "lamination" | "pvc";
  /** Shows how the card will print, for tools that change its border or corners. */
  frame?: PanelFrame;
  /** File types this tool takes. Defaults to PDFs and images. */
  accepts?: FileKind[];
}

/** The steps both ID card tools share: choose an ID type, load a file, then crop and adjust each side. */
export function useCardWorkflow(useSides: SidesStore, { idTypes: fixedTypes, tool, frame, accepts = DEFAULT_ACCEPTS }: CardWorkflowOptions) {
  const { idType, autoCrop, adjustments, front, back, set, placeSide, clearSide } = useSides();

  const [loadingSides, setLoadingSides] = useState<SideKey[]>([]);
  const [cropping, setCropping] = useState<{ side: SideKey; opening: number } | null>(null);
  const [passwordPrompt, setPasswordPrompt] = useState<{
    id: number;
    wrongAttempt: boolean;
    resolve: (password: string | null) => void;
  } | null>(null);

  // The fixed types, then any the admin added for this tool. The picker shows them all; only the fixed ones are written in code.
  const { added, overrides } = useIdTypeSetup(tool);
  const idTypes = useMemo(() => withCustomTypes(fixedTypes, added), [fixedTypes, added]);
  const addedType = (id: IdTypeId) => (isCustomId(id) ? added.find((type) => type.id === id) : undefined);
  // New cutting an admin set for a fixed type takes the place of the tool's own.
  const overrideFor = (id: IdTypeId) => (isBuiltInId(id) ? overrides[id] : undefined);

  const sides = { front, back };
  const named = (id: IdTypeId) => idTypes.find((type) => type.id === id)?.name ?? "";
  // "Other (Auto detect)" is no particular document, and an added type already has its position set by the admin,
  // so neither has anything worth remembering.
  const rememberAs = idType === AUTO_ID_TYPE || isCustomId(idType) ? null : named(idType);

  const askPassword: AskPassword = (wrongAttempt) =>
    new Promise((resolve) => {
      setPasswordPrompt({ id: Date.now(), wrongAttempt, resolve });
    });

  async function readFile(file: File): Promise<LoadedFile | null> {
    try {
      const loaded = await loadFile(file, askPassword);
      if (loaded.skippedPages > 0) {
        toast.info(`Using the first ${loaded.pages.length} pages of ${file.name}.`);
      }
      return loaded;
    } catch (error) {
      if (!(error instanceof PdfCancelledError)) toast.error(friendlyLoadError(file));
      return null;
    }
  }

  /**
   * Works out which document a PDF is, from its text and from how its pages are laid out, and switches the ID type
   * to match, so nobody has to pick it first. A type the picker already holds stays when it fits, because some
   * documents (the NORKA cards) fit several types. A type this tool doesn't offer still shapes the crop, but is
   * left out of the picker.
   */
  function recognise(loaded: LoadedFile): IdTypeId {
    // A type the admin added was chosen on purpose, so a look-alike fixed type doesn't take its place.
    if (isCustomId(idType)) return idType;
    const found = recogniseFile(loaded);
    const candidates = [...new Set<IdTypeId>([...(found ? [found.idType] : []), ...loaded.hints])];
    if (candidates.length === 0 || candidates.includes(idType)) return idType;
    const recognised = candidates.find((id) => idTypes.some((type) => type.id === id)) ?? candidates[0];
    if (idTypes.some((type) => type.id === recognised)) {
      set({ idType: recognised });
      toast.success(`Recognised ${named(recognised)}. The ID type was changed to match.`);
    }
    return recognised;
  }

  function plan(pages: HTMLCanvasElement[], type: IdTypeId) {
    if (type === AUTO_ID_TYPE) return planFile(pages, { autoCrop: true });
    return planFile(pages, { autoCrop, idType: type, template: getTemplate(type), custom: addedType(type), override: overrideFor(type) });
  }

  function applyPlan(pages: HTMLCanvasElement[], filePlan: Plan, only?: SideKey) {
    const placements: [SideKey, Plan["front"]][] = only
      ? [[only, filePlan[only] ?? filePlan.front]]
      : [["front", filePlan.front], ["back", filePlan.back]];
    for (const [side, placement] of placements) {
      if (placement) placeSide(side, pages, placement.pageIndex, placement.quad);
    }
  }

  function explainPlan(filePlan: Plan) {
    if (!filePlan.located) {
      toast.info(autoCrop ? "Couldn't find the card automatically. Use File Crop to mark it." : "Use File Crop to mark the card.");
    } else if (!filePlan.back) {
      toast.info("Found one card. Add the back side if the card has one.");
    }
  }

  /** One file may hold both sides. Two files are treated as front, then back. */
  async function intakeBoth(files: File[]) {
    setLoadingSides(["front", "back"]);
    try {
      if (files.length >= 2) {
        const first = await readFile(files[0]);
        const second = await readFile(files[1]);
        if (first) applyPlan(first.pages, plan(first.pages, recognise(first)), "front");
        if (second) {
          const secondPlan = planFile(second.pages, { autoCrop, template: undefined });
          placeSide("back", second.pages, secondPlan.front!.pageIndex, secondPlan.front!.quad);
        }
        if (files.length > 2) toast.info("Only the first two files were used, as front and back.");
        return;
      }
      const loaded = await readFile(files[0]);
      if (!loaded) return;
      clearSide("back");
      const filePlan = plan(loaded.pages, recognise(loaded));
      applyPlan(loaded.pages, filePlan);
      explainPlan(filePlan);
    } finally {
      setLoadingSides([]);
    }
  }

  async function intakeSide(side: SideKey, file: File) {
    setLoadingSides([side]);
    try {
      const loaded = await readFile(file);
      if (!loaded) return;
      const type = recognise(loaded);
      const template = type === AUTO_ID_TYPE ? undefined : getTemplate(type)?.[side];
      const sidePlan =
        type === AUTO_ID_TYPE
          ? planFile(loaded.pages, { autoCrop: true })
          : planFile(loaded.pages, { autoCrop, idType: type, template: template ? { [side]: template } : undefined, custom: addedType(type), override: overrideFor(type) });
      const placement = sidePlan[side] ?? sidePlan.front!;
      placeSide(side, loaded.pages, placement.pageIndex, placement.quad);
      if (!sidePlan.located) toast.info("Use File Crop to mark the card.");
    } finally {
      setLoadingSides([]);
    }
  }

  // Preview and File Crop act on the file already loaded. Both sides must have come from it,
  // or re-planning would throw away a back side that was loaded separately.
  const loadedPages = front?.pages ?? back?.pages ?? null;
  const oneFile = !front || !back || front.pages === back.pages;
  const canPreview = loadedPages !== null && oneFile;
  const cropTarget: SideKey | null = front ? "front" : back ? "back" : null;

  /** Re-reads the loaded file with the ID type and Auto crop setting as they stand now. */
  function previewFile() {
    if (!loadedPages) return;
    const filePlan = plan(loadedPages, idType);
    clearSide("back");
    applyPlan(loadedPages, filePlan);
    explainPlan(filePlan);
  }

  function openCrop(side: SideKey) {
    setCropping((current) => ({ side, opening: (current?.opening ?? 0) + 1 }));
  }

  const topIntake = useFileIntake({
    accepts,
    multiple: true,
    paste: true,
    onFiles: (files) => void intakeBoth(files),
  });

  const fileLabel = accepts.length === 1 && accepts[0] === "pdf" ? "Choose PDF" : "Choose PDF or images";

  const sourceFields: ReactNode = (
    <>
      <Field label="Choose ID Type" htmlFor="id-type">
        <select
          id="id-type"
          value={idType}
          onChange={(event) => set({ idType: event.target.value as typeof idType })}
          className={cn(controlClass, "w-48")}
        >
          {idTypes.map((type) => (
            <option key={type.id} value={type.id}>
              {type.name}
            </option>
          ))}
        </select>
      </Field>

      <div className="flex min-w-0 flex-col gap-1.5">
        <span className="text-xs font-medium text-muted-foreground">{fileLabel}</span>
        <input {...topIntake.inputProps} aria-label={fileLabel} />
        <label
          htmlFor={topIntake.inputId}
          {...topIntake.dragProps}
          className={cn(
            "flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-dashed px-3 text-sm transition-colors [input:focus-visible+&]:outline-2 [input:focus-visible+&]:outline-offset-2 [input:focus-visible+&]:outline-accent-strong",
            topIntake.dragging ? "border-accent-strong bg-accent-soft" : "border-border-strong hover:bg-subtle",
          )}
        >
          <FileUp className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          Choose, drop or paste a file
        </label>
      </div>
    </>
  );

  /** Re-runs the crop on the loaded file. Sits next to the file chooser. */
  const previewButton: ReactNode = (
    <Button variant="secondary" className="h-9" disabled={!canPreview} onClick={previewFile}>
      <Eye aria-hidden="true" />
      Preview
    </Button>
  );

  /** Opens the crop dialog on the whole source page, rather than on one panel. */
  const fileCropButton: ReactNode = (
    <Button className="h-9" disabled={cropTarget === null} onClick={() => cropTarget && openCrop(cropTarget)}>
      <CropIcon aria-hidden="true" />
      File Crop
    </Button>
  );

  const panels: ReactNode = (
    <div className="grid gap-5 sm:grid-cols-2">
      {(["front", "back"] as const).map((key) => (
        <CardPanel
          key={key}
          name={SIDE_NAMES[key]}
          accepts={accepts}
          side={sides[key]}
          adjustments={adjustments}
          loading={loadingSides.includes(key)}
          frame={frame}
          onFile={(file) => void intakeSide(key, file)}
          onCrop={() => openCrop(key)}
          onRotate={() => {
            const side = sides[key];
            if (side) placeSide(key, side.pages, side.pageIndex, rotateQuadClockwise(side.quad));
          }}
          onClear={() => clearSide(key)}
        />
      ))}
    </div>
  );

  const cropSide = cropping ? sides[cropping.side] : null;
  const dialogs: ReactNode = (
    <>
      {cropping && cropSide && (
        <CropDialog
          key={cropping.opening}
          sideName={SIDE_NAMES[cropping.side]}
          side={cropSide}
          idTypeName={rememberAs}
          onClose={() => setCropping(null)}
          onApply={({ pageIndex, quad, remember }) => {
            placeSide(cropping.side, cropSide.pages, pageIndex, quad);
            if (remember) saveTemplateSide(idType, cropping.side, { pageIndex, quad });
            setCropping(null);
          }}
        />
      )}
      {passwordPrompt && (
        <PasswordDialog
          key={passwordPrompt.id}
          wrongAttempt={passwordPrompt.wrongAttempt}
          isAadhaar={idType === "aadhaar"}
          onSubmit={(password) => {
            passwordPrompt.resolve(password);
            setPasswordPrompt(null);
          }}
        />
      )}
    </>
  );

  return { sourceFields, previewButton, fileCropButton, panels, dialogs };
}
