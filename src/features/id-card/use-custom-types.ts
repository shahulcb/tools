"use client";

import { useEffect, useMemo, useState } from "react";
import { isBuiltInId, isCustomId, type BuiltInIdTypeId } from "./config";
import { validateCustomIdType, validateCutRule, type BuiltInCutRule, type CustomIdType } from "./custom-types";

/** What the tools get: everything but the bookkeeping dates. */
export type PublicIdType = Omit<CustomIdType, "createdAt" | "updatedAt">;

/** Reads the answer carefully, and drops anything that isn't a well-formed type, so bad data can't reach the picker. */
export function parseIdTypes(body: unknown): PublicIdType[] {
  const list = typeof body === "object" && body !== null ? (body as { types?: unknown }).types : undefined;
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const types: PublicIdType[] = [];
  for (const item of list) {
    const id = typeof item === "object" && item !== null ? (item as { id?: unknown }).id : undefined;
    if (typeof id !== "string" || !isCustomId(id) || seen.has(id)) continue;
    const checked = validateCustomIdType(item);
    if (!checked.ok) continue;
    seen.add(id);
    types.push({ id, ...checked.value });
  }
  return types;
}

/** The new cutting an admin set for fixed types, by type. Anything that isn't a fixed type with a well-formed rule is dropped. */
export function parseOverrides(body: unknown): Partial<Record<BuiltInIdTypeId, BuiltInCutRule>> {
  const list = typeof body === "object" && body !== null ? (body as { overrides?: unknown }).overrides : undefined;
  const rules: Partial<Record<BuiltInIdTypeId, BuiltInCutRule>> = {};
  if (!Array.isArray(list)) return rules;
  for (const item of list) {
    const id = typeof item === "object" && item !== null ? (item as { id?: unknown }).id : undefined;
    if (typeof id !== "string" || !isBuiltInId(id) || rules[id]) continue;
    const checked = validateCutRule(item);
    if (checked.ok) rules[id] = checked.value;
  }
  return rules;
}

/**
 * What an admin set up for one of the tools: the types they added, and the new cutting for fixed types. Empty until it
 * arrives, and empty if it never does, because the tool's own types and cutting work without it. It is read again each
 * time the page opens.
 */
export function useIdTypeSetup(tool: "lamination" | "pvc") {
  const [all, setAll] = useState<{ types: PublicIdType[]; overrides: Partial<Record<BuiltInIdTypeId, BuiltInCutRule>> }>({
    types: [],
    overrides: {},
  });

  useEffect(() => {
    let cancelled = false;
    fetch("/id-types", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: unknown) => {
        if (!cancelled && body) setAll({ types: parseIdTypes(body), overrides: parseOverrides(body) });
      })
      .catch(() => {
        // No list, no harm: the fixed types and their own cutting are all there is.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const added = useMemo(() => all.types.filter((type) => type.tools[tool]), [all.types, tool]);
  return { added, overrides: all.overrides };
}
