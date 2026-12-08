"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { LAMINATION_ID_TYPES, PVC_ID_TYPES, isBuiltInId, isCustomId } from "@/features/id-card/config";
import { validateCustomIdType, validateCutRule, type CustomIdType } from "@/features/id-card/custom-types";
import { requireAdmin } from "@/lib/admin/auth";
import { getIdTypeStore } from "@/lib/id-types/mongo";

export type SaveResult = { ok: true; id: string } | { ok: false; error: string };
export type DeleteResult = { ok: true } | { ok: false; error: string };

const NO_DATABASE = "Couldn't reach the database. Try again in a moment.";
/** The names of the fixed types. An added type can't take one, so the two can't be mistaken for each other. */
const FIXED_NAMES = [...new Set([...LAMINATION_ID_TYPES, ...PVC_ID_TYPES].map((type) => type.name))];

/**
 * Adds an ID type. What arrives from the browser is never trusted: the sign-in is checked again, and every field is
 * checked on the server before anything is kept. Only the name, where it is listed and where to cut are saved.
 */
export async function createIdType(input: unknown): Promise<SaveResult> {
  await requireAdmin();
  try {
    const store = await getIdTypeStore();
    const taken = [...FIXED_NAMES, ...(await store.list()).map((type) => type.name)];
    const checked = validateCustomIdType(input, taken);
    if (!checked.ok) return { ok: false, error: checked.error };
    const now = Date.now();
    const type: CustomIdType = { ...checked.value, id: `custom-${randomBytes(6).toString("hex")}`, createdAt: now, updatedAt: now };
    const result = await store.insert(type);
    if (result === "limit") return { ok: false, error: "That is as many added ID types as there is room for. Delete one first." };
    if (result === "duplicate-name") return { ok: false, error: `There is already an ID type called "${type.name}".` };
    revalidatePath("/admin");
    return { ok: true, id: type.id };
  } catch (error) {
    console.error("Couldn't add an ID type:", error);
    return { ok: false, error: NO_DATABASE };
  }
}

export async function updateIdType(id: unknown, input: unknown): Promise<SaveResult> {
  await requireAdmin();
  if (typeof id !== "string" || !isCustomId(id)) return { ok: false, error: "That ID type can't be changed." };
  try {
    const store = await getIdTypeStore();
    if (!(await store.get(id))) return { ok: false, error: "That ID type no longer exists." };
    const taken = [...FIXED_NAMES, ...(await store.list()).filter((type) => type.id !== id).map((type) => type.name)];
    const checked = validateCustomIdType(input, taken);
    if (!checked.ok) return { ok: false, error: checked.error };
    const result = await store.update(id, checked.value, Date.now());
    if (result === "missing") return { ok: false, error: "That ID type no longer exists." };
    if (result === "duplicate-name") return { ok: false, error: `There is already an ID type called "${checked.value.name}".` };
    revalidatePath("/admin");
    return { ok: true, id };
  } catch (error) {
    console.error("Couldn't change an ID type:", error);
    return { ok: false, error: NO_DATABASE };
  }
}

export async function deleteIdType(id: unknown): Promise<DeleteResult> {
  await requireAdmin();
  if (typeof id !== "string" || !isCustomId(id)) return { ok: false, error: "That ID type can't be deleted." };
  try {
    await (await getIdTypeStore()).remove(id);
    revalidatePath("/admin");
    return { ok: true };
  } catch (error) {
    console.error("Couldn't delete an ID type:", error);
    return { ok: false, error: NO_DATABASE };
  }
}

/** Sets where a fixed type is cut, for every tool that lists it. The name and the tools it is listed in stay as they are. */
export async function setBuiltInRule(id: unknown, input: unknown): Promise<DeleteResult> {
  await requireAdmin();
  if (typeof id !== "string" || !isBuiltInId(id)) return { ok: false, error: "That isn't one of the tools' ID types." };
  const checked = validateCutRule(input);
  if (!checked.ok) return { ok: false, error: checked.error };
  try {
    await (await getIdTypeStore()).setOverride(id, checked.value, Date.now());
    revalidatePath("/admin");
    return { ok: true };
  } catch (error) {
    console.error("Couldn't save the cutting for a fixed ID type:", error);
    return { ok: false, error: NO_DATABASE };
  }
}

/** Puts a fixed type back to the tool's own cutting. */
export async function resetBuiltInRule(id: unknown): Promise<DeleteResult> {
  await requireAdmin();
  if (typeof id !== "string" || !isBuiltInId(id)) return { ok: false, error: "That isn't one of the tools' ID types." };
  try {
    await (await getIdTypeStore()).removeOverride(id);
    revalidatePath("/admin");
    return { ok: true };
  } catch (error) {
    console.error("Couldn't reset a fixed ID type:", error);
    return { ok: false, error: NO_DATABASE };
  }
}
