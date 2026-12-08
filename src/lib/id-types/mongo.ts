import type { Db } from "mongodb";
import type { BuiltInIdTypeId } from "@/features/id-card/config";
import { MAX_CUSTOM_TYPES, type BuiltInOverride, type CustomIdType } from "@/features/id-card/custom-types";
import { getDatabase } from "@/lib/admin/mongo-store";
import type { IdTypeStore } from "./store";

const DUPLICATE_KEY = 11000;

/** The document as stored. `nameKey` is the lower-case name, kept so the database itself refuses two types with the same name. */
type IdTypeDocument = Omit<CustomIdType, "id"> & { _id: string; nameKey: string };

type OverrideDocument = Omit<BuiltInOverride, "id"> & { _id: string };

const isDuplicate = (error: unknown) => typeof error === "object" && error !== null && (error as { code?: number }).code === DUPLICATE_KEY;

export async function createMongoIdTypeStore(db: Db): Promise<IdTypeStore> {
  const collection = db.collection<IdTypeDocument>("id_types");
  await collection.createIndex({ nameKey: 1 }, { unique: true });

  const overrides = db.collection<OverrideDocument>("builtin_overrides");

  const toType = ({ _id, nameKey, ...rest }: IdTypeDocument): CustomIdType => {
    void nameKey;
    return { id: _id as CustomIdType["id"], ...rest };
  };

  return {
    async list() {
      return (await collection.find().sort({ createdAt: 1 }).toArray()).map(toType);
    },
    async get(id) {
      const found = await collection.findOne({ _id: id });
      return found ? toType(found) : null;
    },
    async insert(type) {
      if ((await collection.countDocuments()) >= MAX_CUSTOM_TYPES) return "limit";
      const { id, ...rest } = type;
      try {
        await collection.insertOne({ _id: id, nameKey: type.name.toLowerCase(), ...rest });
        return "ok";
      } catch (error) {
        if (isDuplicate(error)) return "duplicate-name";
        throw error;
      }
    },
    async update(id, input, now) {
      try {
        const result = await collection.updateOne(
          { _id: id },
          { $set: { name: input.name, nameKey: input.name.toLowerCase(), tools: input.tools, front: input.front, back: input.back, updatedAt: now } },
        );
        return result.matchedCount === 0 ? "missing" : "ok";
      } catch (error) {
        if (isDuplicate(error)) return "duplicate-name";
        throw error;
      }
    },
    async remove(id) {
      return (await collection.deleteOne({ _id: id })).deletedCount === 1;
    },
    async listOverrides() {
      return (await overrides.find().toArray()).map(({ _id, ...rest }) => ({ id: _id as BuiltInIdTypeId, ...rest }));
    },
    async getOverride(id) {
      const found = await overrides.findOne({ _id: id });
      if (!found) return null;
      const { _id, ...rest } = found;
      return { id: _id as BuiltInIdTypeId, ...rest };
    },
    async setOverride(id, rule, now) {
      await overrides.updateOne({ _id: id }, { $set: { front: rule.front, back: rule.back, updatedAt: now } }, { upsert: true });
    },
    async removeOverride(id) {
      return (await overrides.deleteOne({ _id: id })).deletedCount === 1;
    },
  };
}

// Rebuilt when this file reloads, so a dev-server reload never leaves an older version in use. The connection it sits on is shared.
let store: Promise<IdTypeStore> | undefined;

export function getIdTypeStore(): Promise<IdTypeStore> {
  if (!store) {
    store = getDatabase()
      .then(createMongoIdTypeStore)
      .catch((error) => {
        store = undefined;
        throw error;
      });
  }
  return store;
}
