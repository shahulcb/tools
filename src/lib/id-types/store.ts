import type { BuiltInIdTypeId } from "@/features/id-card/config";
import { MAX_CUSTOM_TYPES, type BuiltInCutRule, type BuiltInOverride, type CustomIdType, type CustomIdTypeInput } from "@/features/id-card/custom-types";

export type InsertResult = "ok" | "duplicate-name" | "limit";
export type UpdateResult = "ok" | "missing" | "duplicate-name";

/** Where the ID types an admin added are kept. Only names, where each is listed, and where to cut: never a document. */
export interface IdTypeStore {
  /** Every added type, oldest first. */
  list(): Promise<CustomIdType[]>;
  get(id: string): Promise<CustomIdType | null>;
  insert(type: CustomIdType): Promise<InsertResult>;
  update(id: string, input: CustomIdTypeInput, now: number): Promise<UpdateResult>;
  remove(id: string): Promise<boolean>;
  /** The new cutting rules set for fixed types. A fixed type with none is cut as the tool always did. */
  listOverrides(): Promise<BuiltInOverride[]>;
  getOverride(id: BuiltInIdTypeId): Promise<BuiltInOverride | null>;
  /** Sets or replaces the rule for a fixed type. */
  setOverride(id: BuiltInIdTypeId, rule: BuiltInCutRule, now: number): Promise<void>;
  /** Back to the tool's own cutting. True when there was a rule to remove. */
  removeOverride(id: BuiltInIdTypeId): Promise<boolean>;
}

/** A store that lives in memory. It follows the same rules as the MongoDB one, so they can be tested without a database. */
export function createMemoryIdTypeStore(): IdTypeStore {
  const types = new Map<string, CustomIdType>();
  const overrides = new Map<BuiltInIdTypeId, BuiltInOverride>();
  const clash = (name: string, except?: string) =>
    [...types.values()].some((type) => type.id !== except && type.name.toLowerCase() === name.toLowerCase());
  return {
    async list() {
      return [...types.values()].sort((a, b) => a.createdAt - b.createdAt).map((type) => structuredClone(type));
    },
    async get(id) {
      const found = types.get(id);
      return found ? structuredClone(found) : null;
    },
    async insert(type) {
      if (types.size >= MAX_CUSTOM_TYPES) return "limit";
      if (clash(type.name)) return "duplicate-name";
      types.set(type.id, structuredClone(type));
      return "ok";
    },
    async update(id, input, now) {
      const found = types.get(id);
      if (!found) return "missing";
      if (clash(input.name, id)) return "duplicate-name";
      types.set(id, { ...structuredClone(input), id: found.id, createdAt: found.createdAt, updatedAt: now });
      return "ok";
    },
    async remove(id) {
      return types.delete(id);
    },
    async listOverrides() {
      return [...overrides.values()].map((item) => structuredClone(item));
    },
    async getOverride(id) {
      const found = overrides.get(id);
      return found ? structuredClone(found) : null;
    },
    async setOverride(id, rule, now) {
      overrides.set(id, { ...structuredClone(rule), id, updatedAt: now });
    },
    async removeOverride(id) {
      return overrides.delete(id);
    },
  };
}
