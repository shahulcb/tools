/**
 * Each tool offers its own list of ID types, in the order staff are used to picking them.
 * The `id` values are stored in crop templates, so renaming one drops its remembered crops.
 * The same id means the same document in both lists, even where the wording differs.
 */
const LAMINATION = [
  { id: "norka_care", name: "NORKA CARE ID" },
  { id: "norka_new", name: "NORKA NEW ID" },
  { id: "abha", name: "ABHA Card" },
  { id: "aadhaar", name: "E Aadhaar" },
  { id: "ehealth", name: "E Health Card" },
  { id: "voterid_new", name: "Voter ID" },
  { id: "voterid", name: "Voter ID Old" },
  { id: "rationcard", name: "Ration Card PVC" },
  { id: "license", name: "Driving License" },
  { id: "vrc", name: "Vehicle RC" },
  { id: "utipan", name: "UTI PAN" },
  { id: "nsdlpan", name: "NSDL PAN" },
  { id: "ipan", name: "INSTANT PAN" },
  { id: "eshram", name: "E Shram Old" },
  { id: "eshram_new", name: "E Shram New" },
  { id: "pmjay", name: "PMJAY CARD" },
  { id: "udid", name: "UDID Card" },
  { id: "medisep", name: "MEDISEP" },
  { id: "kathir", name: "KATHIR ID" },
  { id: "knrk", name: "KNRK ID" },
  { id: "norka", name: "NORKA ID" },
  { id: "epfo", name: "EPFO ID" },
] as const;

const PVC = [
  { id: "abha", name: "ABHA Card" },
  { id: "ehealth", name: "E Health Card" },
  { id: "voterid_new", name: "Voter ID" },
  { id: "voterid", name: "Voter ID Old" },
  { id: "rationcard", name: "Ration Card PVC" },
  { id: "license", name: "Driving License" },
  { id: "vrc", name: "Vehicle RC" },
  { id: "utipan", name: "UTI PAN" },
  { id: "nsdlpan", name: "NSDL PAN" },
  { id: "ipan", name: "INSTANT PAN" },
  { id: "eshram", name: "E Shram UAN" },
  { id: "pmjay", name: "PMJAY CARD" },
  { id: "udid", name: "UDID Card" },
  { id: "medisep", name: "MEDISEP" },
  { id: "kathir", name: "KATHIR ID" },
  { id: "knrk", name: "KNRK ID" },
  { id: "norka", name: "NORKA ID" },
  { id: "norka_new", name: "NORKA NEW ID" },
  { id: "norka_care", name: "NORKA CARE ID" },
  { id: "epfo", name: "EPFO ID" },
  { id: "adr", name: "E Adr" },
  { id: "auto", name: "Other (Auto detect)" },
] as const;

/** The fixed types in the lists above. They are written in code and the admin panel can't change them. */
export type BuiltInIdTypeId = (typeof LAMINATION)[number]["id"] | (typeof PVC)[number]["id"];

/** Types an admin adds in the admin panel. Their ids always start with `custom-`, so they can never clash with a fixed one. */
export type CustomIdTypeId = `custom-${string}`;

export type IdTypeId = BuiltInIdTypeId | CustomIdTypeId;

export function isCustomId(id: string): id is CustomIdTypeId {
  return id.startsWith("custom-");
}

export interface IdType {
  id: IdTypeId;
  name: string;
}

export const LAMINATION_ID_TYPES: readonly IdType[] = LAMINATION;
export const PVC_ID_TYPES: readonly IdType[] = PVC;

/** A fixed type with the tools that list it. The admin panel shows these so their cutting can be adjusted. */
export interface BuiltInIdType {
  id: BuiltInIdTypeId;
  name: string;
  tools: { lamination: boolean; pvc: boolean };
}

/**
 * Every fixed type once, in the order of the Lamination list and then any only PVC has. "Other (Auto detect)" is left out:
 * it stands for no particular document, so there is nothing to adjust.
 */
export const BUILT_IN_ID_TYPES: readonly BuiltInIdType[] = (() => {
  const byId = new Map<BuiltInIdTypeId, BuiltInIdType>();
  for (const [tool, list] of [["lamination", LAMINATION], ["pvc", PVC]] as const) {
    for (const { id, name } of list) {
      if (id === "auto") continue;
      const known = byId.get(id);
      if (known) known.tools[tool] = true;
      else byId.set(id, { id, name, tools: { lamination: tool === "lamination", pvc: tool === "pvc" } });
    }
  }
  return [...byId.values()];
})();

export function isBuiltInId(id: string): id is BuiltInIdTypeId {
  return BUILT_IN_ID_TYPES.some((type) => type.id === id);
}

/**
 * "Other (Auto detect)" stands for no particular document, so it never carries a remembered
 * crop and always looks for the card itself.
 */
export const AUTO_ID_TYPE = "auto" satisfies IdTypeId;

/** 85.6 × 54 mm at 300 DPI. */
export const CARD_PIXELS = { width: 1011, height: 638 };
