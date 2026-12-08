import { IdCard, Plus, SquarePen } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  BUILT_IN_ID_TYPES,
  type BuiltInIdTypeId,
} from "@/features/id-card/config";
import type { CustomIdType } from "@/features/id-card/custom-types";
import { DeleteIdTypeButton } from "./delete-id-type-button";
import { ResetBuiltInButton } from "./reset-built-in-button";

/** Where a type is listed, as small labels. */
function ToolBadges({ type }: { type: CustomIdType }) {
  const names = [
    type.tools.lamination && "ID Lamination",
    type.tools.pvc && "ID PVC Print",
  ].filter(Boolean) as string[];
  return (
    <ul aria-label="Listed in" className="flex flex-wrap gap-1.5">
      {names.map((name) => (
        <li
          key={name}
          className="rounded-full bg-subtle px-2.5 py-0.5 text-xs font-medium text-muted-foreground"
        >
          {name}
        </li>
      ))}
    </ul>
  );
}

/** Which tools list a built-in type, as short text. */
const toolNames = (type: (typeof BUILT_IN_ID_TYPES)[number]) =>
  [type.tools.lamination && "Lamination", type.tools.pvc && "PVC"]
    .filter(Boolean)
    .join(" · ");

/** The built-in types whose cutting an admin changed, apart from the rest, each with Edit and Reset. */
function AdjustedList({ adjusted }: { adjusted: BuiltInIdTypeId[] }) {
  const types = BUILT_IN_ID_TYPES.filter((type) => adjusted.includes(type.id));
  return (
    <section aria-labelledby="adjusted-heading" className="flex flex-col gap-4">
      <div className="max-w-2xl">
        <h2 id="adjusted-heading" className="text-base font-semibold">
          Adjusted ID types
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Built-in types you changed the cutting of. Staff get the new cutting
          the next time they open the tool. Reset one to go back to the
          tool&apos;s own cutting.
        </p>
      </div>
      {types.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border-strong p-6 text-center text-sm text-muted-foreground">
          No built-in ID types adjusted yet.
        </p>
      ) : (
        <ul
          aria-label="Adjusted ID types"
          className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
        >
          {types.map((type) => (
            <li
              key={type.id}
              className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-5"
            >
              <div className="min-w-0">
                <h3
                  className="font-display truncate text-base font-medium"
                  title={type.name}
                >
                  {type.name}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {toolNames(type)}
                </p>
              </div>
              <div className="mt-auto flex flex-wrap items-center justify-end gap-1 border-t border-border pt-3">
                <Button variant="ghost" asChild>
                  <Link
                    href={`/admin/id-types/builtin/${type.id}`}
                    aria-label={`Edit ${type.name}`}
                  >
                    <SquarePen aria-hidden="true" />
                    Edit
                  </Link>
                </Button>
                <ResetBuiltInButton id={type.id} name={type.name} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The built-in types still cut by the tools' own rules. Adjusting one moves it to the list above. */
function BuiltInList({
  adjusted,
  problem,
}: {
  adjusted: BuiltInIdTypeId[];
  problem: string | null;
}) {
  const types = BUILT_IN_ID_TYPES.filter((type) => !adjusted.includes(type.id));
  return (
    <section aria-labelledby="built-in-heading" className="flex flex-col gap-4">
      <div className="max-w-2xl">
        <h2 id="built-in-heading" className="text-base font-semibold">
          Built-in ID types
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          These come with the tools and are cut by the tools&apos; own rules.
          When a document&apos;s layout changes, open a new sample of it and
          mark where to cut.
        </p>
      </div>
      <ul
        aria-label="Built-in ID types"
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
      >
        {types.map((type) => (
          <li
            key={type.id}
            className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4"
          >
            <div className="min-w-0">
              <h3 className="truncate text-sm font-medium" title={type.name}>
                {type.name}
              </h3>
              <p className="text-xs text-muted-foreground">{toolNames(type)}</p>
            </div>
            {problem === null && (
              <Button variant="ghost" asChild>
                <Link
                  href={`/admin/id-types/builtin/${type.id}`}
                  aria-label={`Adjust ${type.name}`}
                >
                  <SquarePen aria-hidden="true" />
                  Adjust
                </Link>
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The ID types an admin added, one card each, with a New ID type button, then the tools' own types with a way to adjust
 * where each is cut. The built-in names, tools and ids can't be changed: they are written in code.
 */
export function IdTypeCards({
  types,
  adjusted,
  problem,
}: {
  types: CustomIdType[];
  adjusted: BuiltInIdTypeId[];
  problem: string | null;
}) {
  return (
    <div className="flex flex-col gap-10">
      <section
        aria-labelledby="id-types-heading"
        className="flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h2 id="id-types-heading" className="text-base font-semibold">
              ID types
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Add a new ID type for ID Lamination, ID PVC Print or both. It
              appears after the built-in types, with the cutting rule you set. A
              sample document is only used to mark where to cut. It is never
              uploaded or kept.
            </p>
          </div>
          <Button asChild>
            <Link href="/admin/id-types/new">
              <Plus aria-hidden="true" />
              New ID type
            </Link>
          </Button>
        </div>

        {problem ? (
          <p role="alert" className="text-sm font-medium text-danger">
            {problem}
          </p>
        ) : types.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border-strong p-10 text-center text-sm text-muted-foreground">
            No ID types added yet.
          </p>
        ) : (
          <ul
            aria-label="Added ID types"
            className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
          >
            {types.map((type) => (
              <li
                key={type.id}
                className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5"
              >
                <div className="flex items-start gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-strong">
                    <IdCard className="size-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h3
                      className="font-display truncate text-base font-medium"
                      title={type.name}
                    >
                      {type.name}
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {type.back ? "Front and back" : "Front only"}
                    </p>
                  </div>
                </div>
                <ToolBadges type={type} />
                <div className="mt-auto flex justify-end gap-1 border-t border-border pt-3">
                  <Button variant="ghost" asChild>
                    <Link
                      href={`/admin/id-types/${type.id}`}
                      aria-label={`Edit ${type.name}`}
                    >
                      <SquarePen aria-hidden="true" />
                      Edit
                    </Link>
                  </Button>
                  <DeleteIdTypeButton id={type.id} name={type.name} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <AdjustedList adjusted={adjusted} />
      <BuiltInList adjusted={adjusted} problem={problem} />
    </div>
  );
}
