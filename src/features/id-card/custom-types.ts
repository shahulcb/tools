import { rotateQuadClockwise, type Quad } from "@/lib/image/quad";
import { AUTO_ID_TYPE, type BuiltInIdTypeId, type CustomIdTypeId, type IdType } from "./config";
import type { Placement } from "./templates";

// ID types an admin adds. Everything here is plain data and plain functions, so the admin panel, the server and the
// tools all use it the same way, and nothing in it is a document: only a name, where it is listed, and where to cut.

/** Where one side of a card is: which page, and the card's four corners as fractions of that page. */
export interface CustomPlacement {
  page: number;
  quad: Quad;
}

export interface CustomTools {
  lamination: boolean;
  pvc: boolean;
}

/** What an admin fills in. */
export interface CustomIdTypeInput {
  name: string;
  /** Which tools list this type, in addition to their fixed types. */
  tools: CustomTools;
  front: CustomPlacement;
  /** Null for a card with no back, or one that has only a front to cut. */
  back: CustomPlacement | null;
}

export interface CustomIdType extends CustomIdTypeInput {
  id: CustomIdTypeId;
  createdAt: number;
  updatedAt: number;
}

/** A new cutting rule for one of the tools' fixed types. Only where to cut: the name and the tools stay as written in code. */
export interface BuiltInCutRule {
  front: CustomPlacement;
  back: CustomPlacement | null;
}

export interface BuiltInOverride extends BuiltInCutRule {
  id: BuiltInIdTypeId;
  updatedAt: number;
}

export const MAX_CUSTOM_TYPES = 100;
export const MIN_NAME = 2;
export const MAX_NAME = 40;
/** The tools read at most this many pages of a file, so a page further on can never be reached. */
export const MAX_PAGE_INDEX = 5;
/** A card smaller than this share of its page is a slip, not a card. */
const MIN_AREA = 0.002;
/** Two corners closer than this (as a fraction of the page) are one corner, not a box. */
const MIN_SIDE = 0.02;

export type Validated = { ok: true; value: CustomIdTypeInput } | { ok: false; error: string };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function cross(a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }) {
  return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
}

/** Why a placement can't be used, or null when it can. */
function placementProblem(value: unknown, label: string): string | null {
  if (!isObject(value)) return `${label}: where to cut is missing.`;
  const { page, quad } = value;
  if (typeof page !== "number" || !Number.isInteger(page) || page < 0 || page > MAX_PAGE_INDEX) return `${label}: the page is not valid.`;
  if (!Array.isArray(quad) || quad.length !== 4) return `${label}: the box needs four corners.`;
  const corners: { x: number; y: number }[] = [];
  for (const corner of quad) {
    if (!isObject(corner) || typeof corner.x !== "number" || typeof corner.y !== "number") return `${label}: a corner is not valid.`;
    if (!Number.isFinite(corner.x) || !Number.isFinite(corner.y) || corner.x < 0 || corner.x > 1 || corner.y < 0 || corner.y > 1) {
      return `${label}: a corner is outside the page.`;
    }
    corners.push({ x: corner.x, y: corner.y });
  }
  let twiceArea = 0;
  for (let i = 0; i < 4; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % 4];
    twiceArea += a.x * b.y - b.x * a.y;
    if (Math.hypot(a.x - b.x, a.y - b.y) < MIN_SIDE) return `${label}: the box is too small.`;
  }
  if (Math.abs(twiceArea) / 2 < MIN_AREA) return `${label}: the box is too small.`;
  // A box whose corners cross over itself, like a bow tie, can't be cut out.
  const signs = corners.map((_, i) => Math.sign(cross(corners[i], corners[(i + 1) % 4], corners[(i + 2) % 4])));
  if (signs.some((sign) => sign === 0 || sign !== signs[0])) return `${label}: the corners must make a four-sided box.`;
  return null;
}

const copyPlacement = (value: CustomPlacement): CustomPlacement => ({
  page: value.page,
  quad: value.quad.map((corner) => ({ x: corner.x, y: corner.y })) as Quad,
});

/**
 * Checks what an admin sent, and returns a clean copy with nothing extra in it. `taken` is every name already in use
 * (the fixed types and the other added ones), compared without regard to case.
 */
export function validateCustomIdType(input: unknown, taken: readonly string[] = []): Validated {
  if (!isObject(input)) return { ok: false, error: "Nothing was sent." };
  const name = typeof input.name === "string" ? input.name.replace(/\s+/g, " ").trim() : "";
  if (name.length < MIN_NAME || name.length > MAX_NAME) return { ok: false, error: `The name needs ${MIN_NAME} to ${MAX_NAME} characters.` };
  if (/[\u0000-\u001f\u007f<>]/.test(name)) return { ok: false, error: "The name can't contain control characters, < or >." };
  const lower = name.toLowerCase();
  if (taken.some((other) => other.trim().toLowerCase() === lower)) return { ok: false, error: `There is already an ID type called "${name}".` };

  const tools = input.tools;
  if (!isObject(tools) || typeof tools.lamination !== "boolean" || typeof tools.pvc !== "boolean") return { ok: false, error: "Choose where this type is listed." };
  if (!tools.lamination && !tools.pvc) return { ok: false, error: "Choose at least one tool to list it in." };

  const rule = validateCutRule(input);
  if (!rule.ok) return rule;
  return { ok: true, value: { name, tools: { lamination: tools.lamination, pvc: tools.pvc }, ...rule.value } };
}

/** Checks the front and back boxes alone, and returns a clean copy. Used for added types and for fixed types' new rules. */
export function validateCutRule(input: unknown): { ok: true; value: BuiltInCutRule } | { ok: false; error: string } {
  if (!isObject(input)) return { ok: false, error: "Nothing was sent." };
  const frontProblem = placementProblem(input.front, "Front");
  if (frontProblem) return { ok: false, error: frontProblem };
  let back: CustomPlacement | null = null;
  if (input.back !== null && input.back !== undefined) {
    const backProblem = placementProblem(input.back, "Back");
    if (backProblem) return { ok: false, error: backProblem };
    back = copyPlacement(input.back as CustomPlacement);
  }
  return { ok: true, value: { front: copyPlacement(input.front as CustomPlacement), back } };
}

/**
 * Corners as the tools cut them. The card frame is landscape, so a box that is taller than it is wide on the page is
 * turned, as the tools already do for portrait cards.
 */
export function orientQuad(quad: Quad, pageWidth: number, pageHeight: number): Quad {
  const xs = quad.map((point) => point.x);
  const ys = quad.map((point) => point.y);
  const width = (Math.max(...xs) - Math.min(...xs)) * pageWidth;
  const height = (Math.max(...ys) - Math.min(...ys)) * pageHeight;
  return height > width ? rotateQuadClockwise(quad) : quad;
}

/**
 * The opposite of orientQuad: corners as they lie on the page, from corners the tools had already turned. The automatic
 * card finder gives turned corners for a portrait card, and a saved rule keeps corners as drawn, turning them only when a
 * file is cut, so a saved rule is never turned twice.
 */
export function untouchedQuad(quad: Quad, pageWidth: number, pageHeight: number): Quad {
  const xs = quad.map((point) => point.x);
  const ys = quad.map((point) => point.y);
  const width = (Math.max(...xs) - Math.min(...xs)) * pageWidth;
  const height = (Math.max(...ys) - Math.min(...ys)) * pageHeight;
  return height > width ? rotateQuadClockwise(rotateQuadClockwise(rotateQuadClockwise(quad))) : quad;
}

/**
 * Where to cut each side of a file for this type, or null when the file has no page the front is on. A back whose
 * page isn't in the file is simply left out, so a file with only a front still gives one card.
 */
export function customPlan(
  type: Pick<CustomIdType, "front" | "back">,
  pages: readonly { width: number; height: number }[],
): { front: Placement; back?: Placement } | null {
  const place = (placement: CustomPlacement): Placement | undefined => {
    const page = pages[placement.page];
    return page ? { pageIndex: placement.page, quad: orientQuad(placement.quad, page.width, page.height) } : undefined;
  };
  const front = place(type.front);
  if (!front) return null;
  const back = type.back ? place(type.back) : undefined;
  return { front, ...(back && { back }) };
}

/** The tool's own types, then the added ones. "Other (Auto detect)" stays last, because it stands for no type at all. */
export function withCustomTypes(builtIn: readonly IdType[], custom: readonly Pick<CustomIdType, "id" | "name">[]): IdType[] {
  if (custom.length === 0) return [...builtIn];
  const added: IdType[] = custom.map((type) => ({ id: type.id, name: type.name }));
  const autoAt = builtIn.findIndex((type) => type.id === AUTO_ID_TYPE);
  return autoAt < 0 ? [...builtIn, ...added] : [...builtIn.slice(0, autoAt), ...added, ...builtIn.slice(autoAt)];
}
