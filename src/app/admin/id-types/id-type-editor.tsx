"use client";

import {
  Crop as CropIcon,
  FileUp,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { Check, controlClass, Field } from "@/components/tool/controls";
import { Button } from "@/components/ui/button";
import { CARD_PIXELS } from "@/features/id-card/config";
import { CropDialog } from "@/features/id-card/crop-dialog";
import {
  orientQuad,
  untouchedQuad,
  type BuiltInCutRule,
  type CustomIdType,
  type CustomPlacement,
} from "@/features/id-card/custom-types";
import { detectAll, loadFile } from "@/features/id-card/intake";
import { PasswordDialog } from "@/features/id-card/password-dialog";
import type { Side } from "@/features/id-card/sides-store";
import { canvasToRaster, paintRaster } from "@/lib/image/canvas";
import { warpQuad } from "@/lib/image/perspective";
import { FULL_QUAD } from "@/lib/image/quad";
import { PdfCancelledError } from "@/lib/pdf/render";
import type { BuiltInIdType } from "@/features/id-card/config";
import {
  createIdType,
  resetBuiltInRule,
  setBuiltInRule,
  updateIdType,
} from "./actions";

type SideName = "front" | "back";
const SIDE_LABEL: Record<SideName, string> = { front: "Front", back: "Back" };
/** The crop dialog only needs the pages and the box. The rest of a side is for the tools' own previews. */
const NO_CARD = { data: new Uint8ClampedArray(0), width: 0, height: 0 };

/** How a saved rule cuts the reference, exactly as the tools will cut a file of this type. */
function CutPreview({
  pages,
  placement,
  label,
}: {
  pages: HTMLCanvasElement[];
  placement: CustomPlacement;
  label: string;
}) {
  const page = pages[placement.page];
  const draw = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      if (!canvas || !page) return;
      const quad = orientQuad(placement.quad, page.width, page.height);
      paintRaster(
        canvas,
        warpQuad(
          canvasToRaster(page),
          quad,
          CARD_PIXELS.width,
          CARD_PIXELS.height,
        ),
      );
    },
    [page, placement],
  );
  if (!page) {
    return (
      <p className="rounded-lg bg-subtle p-4 text-sm text-muted-foreground">
        {`Page ${placement.page + 1} isn't in this file, so the ${label.toLowerCase()} can't be shown.`}
      </p>
    );
  }
  return (
    <canvas
      ref={draw}
      role="img"
      aria-label={`${label} as it will be cut`}
      className="h-auto w-full max-w-sm rounded-lg border border-border bg-white"
    />
  );
}

/**
 * Adds or changes an ID type an admin added, or, given `builtIn`, sets where one of the tools' fixed types is cut. A fixed
 * type keeps its name and the tools it is listed in; only where to cut is saved, and it can be put back to the tool's own.
 */
export function IdTypeEditor({
  initial,
  builtIn,
}: {
  initial?: CustomIdType;
  builtIn?: { type: BuiltInIdType; rule: BuiltInCutRule | null };
}) {
  const router = useRouter();
  const start = builtIn?.rule ?? initial;
  const [name, setName] = useState(initial?.name ?? "");
  const [lamination, setLamination] = useState(
    initial?.tools.lamination ?? true,
  );
  const [pvc, setPvc] = useState(initial?.tools.pvc ?? true);
  const [front, setFront] = useState<CustomPlacement | null>(
    start?.front ?? null,
  );
  const [back, setBack] = useState<CustomPlacement | null>(start?.back ?? null);
  const [hasBack, setHasBack] = useState(start ? start.back !== null : true);

  // The reference document is opened here, in this browser, to draw the boxes on. It is never sent anywhere or kept.
  const [reference, setReference] = useState<{
    name: string;
    pages: HTMLCanvasElement[];
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [marking, setMarking] = useState<{
    side: SideName;
    opening: number;
  } | null>(null);
  const [passwordPrompt, setPasswordPrompt] = useState<{
    id: number;
    wrongAttempt: boolean;
    resolve: (password: string | null) => void;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  async function openReference(file: File | undefined) {
    if (!file) return;
    setLoading(true);
    setError(null);
    try {
      const loaded = await loadFile(
        file,
        (wrongAttempt) =>
          new Promise((resolve) =>
            setPasswordPrompt({ id: Date.now(), wrongAttempt, resolve }),
          ),
      );
      setReference({ name: file.name, pages: loaded.pages });
    } catch (caught) {
      if (!(caught instanceof PdfCancelledError))
        setError(
          `Couldn't read ${file.name}. The file may be damaged, so try another copy.`,
        );
    } finally {
      setLoading(false);
    }
  }

  /** A first guess from the card shapes on the reference: the first card as the front, the second as the back. Adjust it afterwards. */
  function suggest() {
    if (!reference) return;
    const found = detectAll(reference.pages).map(({ pageIndex, quad }) => {
      const page = reference.pages[pageIndex];
      return {
        page: pageIndex,
        quad: untouchedQuad(quad, page.width, page.height),
      } satisfies CustomPlacement;
    });
    if (found.length === 0) {
      setError(
        "No card was found on its own. Mark the front and back by hand.",
      );
      return;
    }
    setError(null);
    setFront(found[0]);
    if (found[1]) {
      setBack(found[1]);
      setHasBack(true);
    }
  }

  const sideFor = (current: CustomPlacement | null): Side => ({
    pages: reference?.pages ?? [],
    pageIndex: current?.page ?? 0,
    quad: current?.quad ?? FULL_QUAD,
    card: NO_CARD,
  });

  function save() {
    setError(null);
    if (!builtIn && name.trim() === "")
      return setError("Give the ID type a name.");
    if (!builtIn && !lamination && !pvc)
      return setError("Choose at least one tool to list it in.");
    if (!front) return setError("Mark where the front is.");
    if (hasBack && !back)
      return setError(
        "Mark where the back is, or untick “This card has a back side”.",
      );
    const input = {
      name,
      tools: { lamination, pvc },
      front,
      back: hasBack ? back : null,
    };
    startSaving(async () => {
      const result = builtIn
        ? await setBuiltInRule(builtIn.type.id, {
            front,
            back: hasBack ? back : null,
          })
        : initial
          ? await updateIdType(initial.id, input)
          : await createIdType(input);
      if (!result.ok) return setError(result.error);
      router.push("/admin");
      router.refresh();
    });
  }

  function resetToDefault() {
    if (!builtIn) return;
    setError(null);
    startSaving(async () => {
      const result = await resetBuiltInRule(builtIn.type.id);
      if (!result.ok) return setError(result.error);
      router.push("/admin");
      router.refresh();
    });
  }

  const sideSection = (side: SideName, current: CustomPlacement | null) => (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-sm font-semibold">{SIDE_LABEL[side]}</h3>
        <span className="text-xs text-muted-foreground">
          {current ? `Page ${current.page + 1} marked` : "Not marked yet"}
        </span>
        <Button
          variant="secondary"
          disabled={!reference}
          onClick={() =>
            setMarking({ side, opening: (marking?.opening ?? 0) + 1 })
          }
          aria-label={`${current ? "Change" : "Mark"} the ${side}`}
        >
          <CropIcon aria-hidden="true" />
          {current ? "Change" : "Mark it"}
        </Button>
      </div>
      {current && reference && (
        <CutPreview
          pages={reference.pages}
          placement={current}
          label={SIDE_LABEL[side]}
        />
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      {builtIn ? (
        <section
          aria-labelledby="details-heading"
          className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-6"
        >
          <h2 id="details-heading" className="text-base font-semibold">
            1. {builtIn.type.name}
          </h2>
          <p className="text-sm text-muted-foreground">
            Listed in{" "}
            {[
              builtIn.type.tools.lamination && "ID Lamination",
              builtIn.type.tools.pvc && "ID PVC Print",
            ]
              .filter(Boolean)
              .join(" and ")}
            .{" "}
            {builtIn.rule
              ? "You have adjusted where this type is cut. It takes the place of the tool's own cutting for every file of this type."
              : "It is cut by the tool's own rules now. Once you save, the cutting you mark here takes their place for every file of this type."}
          </p>
        </section>
      ) : (
        <section
          aria-labelledby="details-heading"
          className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-6"
        >
          <h2 id="details-heading" className="text-base font-semibold">
            1. Name and where it is listed
          </h2>
          <Field label="Name" htmlFor="id-type-name">
            <input
              id="id-type-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={40}
              autoComplete="off"
              className={`${controlClass} w-full max-w-sm`}
            />
          </Field>
          <fieldset className="flex flex-col gap-1">
            <legend className="text-xs font-medium text-muted-foreground">
              List it in
            </legend>
            <div className="flex flex-wrap gap-x-6">
              <Check
                label="ID Lamination"
                checked={lamination}
                onChange={setLamination}
              />
              <Check label="ID PVC Print" checked={pvc} onChange={setPvc} />
            </div>
            <p className="text-xs text-muted-foreground">
              It is added after the tool&apos;s fixed ID types. The fixed ones
              are not changed.
            </p>
          </fieldset>
        </section>
      )}

      <section
        aria-labelledby="reference-heading"
        className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-6"
      >
        <div>
          <h2 id="reference-heading" className="text-base font-semibold">
            2. Reference document
          </h2>
          <p className="text-sm text-muted-foreground">
            Open a sample of this document to mark on. It is opened in this
            browser only: it is not uploaded and not kept.
            {(initial || builtIn) &&
              " Only where to cut is saved, so open a sample again whenever you want to change it or check it."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border border-border bg-surface px-3.5 text-sm font-medium hover:bg-subtle has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent-strong">
            <FileUp className="size-4" aria-hidden="true" />
            {reference ? "Open a different sample" : "Open a sample"}
            <input
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              aria-label="Sample document file"
              className="sr-only"
              onChange={(event) => {
                void openReference(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </label>
          {loading && (
            <span className="text-sm text-muted-foreground">Opening…</span>
          )}
          {reference && (
            <>
              <span className="text-sm text-muted-foreground">
                {reference.name} · {reference.pages.length}{" "}
                {reference.pages.length === 1 ? "page" : "pages"}
              </span>
              <Button variant="secondary" onClick={suggest}>
                <Sparkles aria-hidden="true" />
                Find the cards for me
              </Button>
            </>
          )}
        </div>
      </section>

      <section
        aria-labelledby="cutting-heading"
        className="flex flex-col gap-5 rounded-2xl border border-border bg-surface p-6"
      >
        <div>
          <h2 id="cutting-heading" className="text-base font-semibold">
            3. Where to cut
          </h2>
          <p className="text-sm text-muted-foreground">
            Mark each side on the sample. The picture under each one is exactly
            what staff will get from a file laid out the same way.
            {!reference && " Open a sample above to mark or check it."}
          </p>
        </div>
        {sideSection("front", front)}
        <Check
          label="This card has a back side"
          checked={hasBack}
          onChange={setHasBack}
        />
        {hasBack && sideSection("back", back)}
      </section>

      {error && (
        <p
          role="alert"
          className="flex items-start gap-2 text-sm font-medium text-danger"
        >
          <TriangleAlert
            className="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={save} disabled={saving}>
          {saving
            ? "Saving…"
            : initial || builtIn
              ? "Save changes"
              : "Add ID type"}
        </Button>
        {builtIn?.rule && (
          <Button
            variant="secondary"
            onClick={resetToDefault}
            disabled={saving}
          >
            Reset to the tool&apos;s own
          </Button>
        )}
        <Button variant="ghost" asChild>
          <Link href="/admin">Cancel</Link>
        </Button>
      </div>

      {marking && reference && (
        <CropDialog
          key={marking.opening}
          sideName={SIDE_LABEL[marking.side]}
          side={sideFor(marking.side === "front" ? front : back)}
          idTypeName={null}
          onApply={({ pageIndex, quad }) => {
            (marking.side === "front" ? setFront : setBack)({
              page: pageIndex,
              quad,
            });
            setMarking(null);
          }}
          onClose={() => setMarking(null)}
        />
      )}
      {passwordPrompt && (
        <PasswordDialog
          key={passwordPrompt.id}
          wrongAttempt={passwordPrompt.wrongAttempt}
          isAadhaar={false}
          onSubmit={(password) => {
            passwordPrompt.resolve(password);
            setPasswordPrompt(null);
          }}
        />
      )}
    </div>
  );
}
