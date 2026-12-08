import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildPhotoSheetPdf } from "@/features/photo-sheet/export";
import { computeSheet, markSegments, orientPaper, PAPERS } from "@/features/photo-sheet/layout";
import { setJpegDpi } from "@/lib/image/dpi";
import type { Raster } from "@/lib/image/quad";
import { applyTone, NEUTRAL_TONE } from "@/lib/image/tone";
import { autoFrame, checkHead, coverFrame, crownOf, findCrown, guideGeometry, panFraming, toPhoto, toSource, type FaceGeometry, type PersonMap } from "./geometry";
import { outputPixels, PRESETS } from "./presets";
import { alphaToRgba } from "./render";

const india = PRESETS.find((preset) => preset.id === "india-35x45")!;
const uk = PRESETS.find((preset) => preset.id === "uk-35x45")!;
const a4 = PAPERS.find((paper) => paper.id === "a4")!;
const jpeg = new Uint8Array(readFileSync(join(__dirname, "../../../e2e/fixtures/card.jpg")));

const level: FaceGeometry = {
  leftEye: { x: 400, y: 500 },
  rightEye: { x: 600, y: 500 },
  chin: { x: 500, y: 800 },
  foreheadTop: { x: 500, y: 300 },
};

/** The same face tilted around a point. */
function tilted(face: FaceGeometry, degrees: number): FaceGeometry {
  const angle = (degrees * Math.PI) / 180;
  const turn = ({ x, y }: { x: number; y: number }) => ({
    x: 500 + (x - 500) * Math.cos(angle) - (y - 500) * Math.sin(angle),
    y: 500 + (x - 500) * Math.sin(angle) + (y - 500) * Math.cos(angle),
  });
  return { leftEye: turn(face.leftEye), rightEye: turn(face.rightEye), chin: turn(face.chin), foreheadTop: turn(face.foreheadTop) };
}

describe("autoFrame", () => {
  it("sizes the head to the middle of the allowed range and passes the check", () => {
    const framing = autoFrame(level, uk);
    const check = checkHead(level, framing, uk);
    expect(check.headMm).toBeCloseTo(31.5, 1);
    expect(check).toMatchObject({ meetsSize: true, fullyInFrame: true, centred: true });
  });

  it("meets India's 80–85% face rule", () => {
    const check = checkHead(level, autoFrame(level, india), india);
    expect(check.headMm / 45).toBeGreaterThanOrEqual(0.8);
    expect(check.headMm / 45).toBeLessThanOrEqual(0.85);
    expect(check.fullyInFrame).toBe(true);
  });

  it.each([-20, -5, 8, 25])("levels a face tilted %d degrees", (degrees) => {
    const face = tilted(level, degrees);
    const framing = autoFrame(face, uk);
    const left = toPhoto(face.leftEye, framing, uk);
    const right = toPhoto(face.rightEye, framing, uk);
    expect(left.y).toBeCloseTo(right.y, 6);
    expect((left.x + right.x) / 2).toBeCloseTo(uk.widthMm / 2, 6);
    expect(checkHead(face, framing, uk).meetsSize).toBe(true);
  });

  it("places the crown at the same height whatever the tilt", () => {
    const straight = toPhoto(crownOf(level), autoFrame(level, uk), uk).y;
    const face = tilted(level, 15);
    expect(toPhoto(crownOf(face), autoFrame(face, uk), uk).y).toBeCloseTo(straight, 6);
  });

  it("aims for a default size when no head figure exists", () => {
    const size = { widthMm: 51, heightMm: 51, headMm: null };
    const check = checkHead(level, autoFrame(level, size), size);
    expect(check.headMm).toBeCloseTo(51 * 0.65, 1);
    expect(check.meetsSize).toBeNull();
  });
});

describe("findCrown", () => {
  /** A person map where everything from `top` down, within a column range, is the person. */
  function personFrom(top: number, left = 0, right = 1000): PersonMap {
    const alpha = new Float32Array(1000 * 1000);
    for (let y = top; y < 1000; y++) {
      for (let x = left; x < right; x++) alpha[y * 1000 + x] = 1;
    }
    return { alpha, width: 1000, height: 1000, rect: { x: 0, y: 0, width: 1000, height: 1000 } };
  }

  it("finds the top of the hair above the forehead", () => {
    expect(findCrown(level, personFrom(150))!.y).toBeCloseTo(150, -1);
  });

  it("still finds the top when the middle of the head is lower, as with a parting", () => {
    const map = personFrom(250);
    for (let y = 120; y < 250; y++) {
      for (let x = 550; x < 700; x++) map.alpha[y * 1000 + x] = 1;
    }
    expect(findCrown(level, map)!.y).toBeLessThan(135);
  });

  it("ignores a small gap of stray hair", () => {
    const map = personFrom(200);
    for (let y = 200; y < 205; y++) map.alpha.fill(0, y * 1000, y * 1000 + 1000);
    map.alpha.fill(1, 195 * 1000, 195 * 1000 + 1000);
    expect(findCrown(level, map)!.y).toBeLessThan(200);
  });

  it("works along a tilted head", () => {
    const face = tilted(level, 20);
    const crown = findCrown(face, personFrom(100))!;
    const upAngle = Math.atan2(face.foreheadTop.y - face.chin.y, face.foreheadTop.x - face.chin.x);
    const crownAngle = Math.atan2(crown.y - face.foreheadTop.y, crown.x - face.foreheadTop.x);
    expect(crownAngle).toBeCloseTo(upAngle, 3);
  });

  it("rejects readings too small or too large to be a head", () => {
    expect(findCrown(level, personFrom(295))).toBeNull();
    // Person pixels running far above a low forehead, as when a dark wall is mistaken for the person.
    const lowFace = { ...level, foreheadTop: { x: 500, y: 700 }, chin: { x: 500, y: 1000 } };
    expect(findCrown(lowFace, personFrom(0))).toBeNull();
  });

  it("returns null with no person at the forehead", () => {
    expect(findCrown(level, { alpha: new Float32Array(100), width: 10, height: 10, rect: { x: 0, y: 0, width: 1000, height: 1000 } })).toBeNull();
  });

  it("is used for framing when found, so hair fits in the head size", () => {
    const measured = { ...level, crown: { x: 500, y: 100 } };
    const check = checkHead(measured, autoFrame(measured, uk), uk);
    expect(check.headMm).toBeCloseTo(31.5, 1);
    expect(toPhoto(measured.crown, autoFrame(measured, uk), uk).y).toBeGreaterThanOrEqual(0);
  });
});

describe("checkHead", () => {
  it("fails a head that's too small, too large, off-centre or cut off", () => {
    const framing = autoFrame(level, uk);
    expect(checkHead(level, { ...framing, scale: framing.scale * 0.7 }, uk).meetsSize).toBe(false);
    expect(checkHead(level, { ...framing, scale: framing.scale * 1.3 }, uk).meetsSize).toBe(false);
    expect(checkHead(level, panFraming(framing, 10, 0), uk).centred).toBe(false);
    expect(checkHead(level, panFraming(framing, 0, -15), uk).fullyInFrame).toBe(false);
  });
});

describe("framing maths", () => {
  it("toSource reverses toPhoto", () => {
    const framing = { cx: 321, cy: 654, scale: 0.07, rotation: 0.3 };
    const back = toSource(toPhoto({ x: 100, y: 200 }, framing, uk), framing, uk);
    expect(back.x).toBeCloseTo(100, 6);
    expect(back.y).toBeCloseTo(200, 6);
  });

  it("panning moves the picture by exactly that distance, even when rotated", () => {
    const framing = { cx: 321, cy: 654, scale: 0.07, rotation: 0.4 };
    const before = toPhoto({ x: 100, y: 200 }, framing, uk);
    const after = toPhoto({ x: 100, y: 200 }, panFraming(framing, 3, -2), uk);
    expect(after.x - before.x).toBeCloseTo(3, 6);
    expect(after.y - before.y).toBeCloseTo(-2, 6);
  });

  it("coverFrame leaves no gap at the photo's edges", () => {
    const framing = coverFrame(4000, 1000, uk);
    expect(1000 * framing.scale).toBeCloseTo(45);
    expect(4000 * framing.scale).toBeGreaterThanOrEqual(35);
  });
});

describe("guideGeometry", () => {
  it("draws the outer oval at the maximum head size and centres it", () => {
    const guides = guideGeometry(uk);
    expect(guides.outer.ry * 2).toBeCloseTo(34);
    expect(guides.inner!.ry * 2).toBeCloseTo(29);
    expect(guides.centreX).toBeCloseTo(17.5);
  });

  it("omits the inner oval with no head figure", () => {
    expect(guideGeometry({ widthMm: 51, heightMm: 51, headMm: null }).inner).toBeNull();
  });
});

describe("presets", () => {
  it("gives India the exact pixels in its guidelines", () => {
    expect(outputPixels(india)).toEqual({ width: 630, height: 810 });
  });

  it("computes 300 DPI for presets with no pixel rule", () => {
    expect(outputPixels(uk)).toEqual({ width: 413, height: 531 });
  });

  it("shows no source for anything not confirmed officially", () => {
    for (const preset of PRESETS) {
      if (preset.source) expect(preset.source.url).toMatch(/^https:\/\/.*(gov\.in|state\.gov|gov\.uk)/);
      else expect(preset.note).toBeTruthy();
    }
  });
});

describe("applyTone", () => {
  const pixel = (r: number, g: number, b: number): Raster => ({ data: new Uint8ClampedArray([r, g, b, 200]), width: 1, height: 1 });

  it("changes nothing when neutral", () => {
    expect(Array.from(applyTone(pixel(10, 120, 240), NEUTRAL_TONE).data)).toEqual([10, 120, 240, 200]);
  });

  it("turns colour to grey at -100 saturation, keeping alpha", () => {
    const [r, g, b, a] = applyTone(pixel(200, 50, 50), { ...NEUTRAL_TONE, saturation: -100 }).data;
    expect(Math.abs(r - g)).toBeLessThanOrEqual(1);
    expect(Math.abs(g - b)).toBeLessThanOrEqual(1);
    expect(a).toBe(200);
  });

  it("leaves greys alone when rotating hue", () => {
    const [r, g, b] = applyTone(pixel(128, 128, 128), { ...NEUTRAL_TONE, hue: 90 }).data;
    expect(Math.abs(r - 128)).toBeLessThanOrEqual(1);
    expect(Math.abs(g - 128)).toBeLessThanOrEqual(1);
    expect(Math.abs(b - 128)).toBeLessThanOrEqual(1);
  });

  it("returns to the same colour after a full hue turn", () => {
    const [r, g, b] = applyTone(pixel(200, 80, 30), { ...NEUTRAL_TONE, hue: 180 }).data;
    const back = applyTone({ data: new Uint8ClampedArray([r, g, b, 255]), width: 1, height: 1 }, { ...NEUTRAL_TONE, hue: -180 }).data;
    expect(Math.abs(back[1] - 80)).toBeLessThanOrEqual(3);
  });

  it("warmth adds red and removes blue", () => {
    const [r, g, b] = applyTone(pixel(100, 100, 100), { ...NEUTRAL_TONE, warmth: 50 }).data;
    expect(r).toBeGreaterThan(100);
    expect(g).toBe(100);
    expect(b).toBeLessThan(100);
  });
});

describe("alphaToRgba", () => {
  it("clears below low, fills above high, and blends between", () => {
    const rgba = alphaToRgba(new Float32Array([0.1, 0.9, 0.5]), 0.2, 0.8);
    expect(rgba[3]).toBe(0);
    expect(rgba[7]).toBe(255);
    expect(rgba[11]).toBeGreaterThan(120);
    expect(rgba[11]).toBeLessThan(135);
  });
});

describe("computeSheet", () => {
  const base = { paper: a4, photoWidth: 35, photoHeight: 45, border: 1, spacing: 2, copies: 8 };

  it("fits 25 framed 35 × 45 mm photos on A4", () => {
    expect(computeSheet(base).perPage).toBe(25);
  });

  it("places exactly the requested copies", () => {
    expect(computeSheet(base).pages.flat()).toHaveLength(8);
  });

  it("starts a new page when one fills", () => {
    const { pages } = computeSheet({ ...base, copies: 26 });
    expect(pages.map((page) => page.length)).toEqual([25, 1]);
  });

  it("keeps every photo inside the margins, without overlap", () => {
    for (const paper of PAPERS) {
      const sheet = computeSheet({ ...base, paper, copies: 200 });
      expect(sheet.perPage).toBeGreaterThan(0);
      const page = sheet.pages[0];
      for (const [i, a] of page.entries()) {
        expect(a.frameX).toBeGreaterThanOrEqual(paper.margin - 1e-6);
        expect(a.frameX + sheet.frameWidth).toBeLessThanOrEqual(paper.width - paper.margin + 1e-6);
        expect(a.frameY + sheet.frameHeight).toBeLessThanOrEqual(paper.height - paper.margin + 1e-6);
        for (const b of page.slice(i + 1)) {
          const apart = a.frameX + sheet.frameWidth <= b.frameX + 1e-6 || a.frameY + sheet.frameHeight <= b.frameY + 1e-6;
          expect(apart).toBe(true);
        }
      }
    }
  });

  it("insets the photo by the border", () => {
    const [first] = computeSheet(base).pages[0];
    expect(first.x - first.frameX).toBeCloseTo(1);
    expect(first.y - first.frameY).toBeCloseTo(1);
  });

  it("turns the paper for landscape, and back", () => {
    const four = PAPERS.find((paper) => paper.id === "4x6")!;
    expect(orientPaper(four, "landscape")).toMatchObject({ width: 152.4, height: 101.6 });
    expect(orientPaper(orientPaper(four, "landscape"), "portrait")).toMatchObject({ width: 101.6, height: 152.4 });
  });

  it("uses the chosen sheet margin", () => {
    const tight = computeSheet({ ...base, margin: 0, spacing: 0, border: 0 });
    expect(tight.perPage).toBe(36);
    expect(computeSheet({ ...base, margin: 40 }).perPage).toBeLessThan(25);
  });

  it("places photos top-left, top-centre or centred", () => {
    const left = computeSheet({ ...base, copies: 2, placement: "top-left" }).pages[0][0];
    expect(left.frameX).toBeCloseTo(5);
    expect(left.frameY).toBeCloseTo(5);

    const centre = computeSheet({ ...base, copies: 2, placement: "centre" });
    const [a, b] = centre.pages[0];
    // Two frames side by side, centred both ways on the page.
    expect((a.frameX + b.frameX + centre.frameWidth) / 2).toBeCloseTo(a4.width / 2);
    expect(a.frameY + centre.frameHeight / 2).toBeCloseTo(a4.height / 2);
  });

  it("draws the chosen guideline style", () => {
    const sheet = computeSheet(base);
    const [position] = sheet.pages[0];
    const photo = { width: 35, height: 45 };
    expect(markSegments(position, sheet, photo, { guides: "none", outline: false })).toEqual([]);
    expect(markSegments(position, sheet, photo, { guides: "dashed", outline: false }).every((line) => line.dashed)).toBe(true);
    expect(markSegments(position, sheet, photo, { guides: "corners", outline: false })).toHaveLength(8);
    const outline = markSegments(position, sheet, photo, { guides: "none", outline: true });
    expect(outline).toHaveLength(4);
    expect(outline[0]).toMatchObject({ x1: position.x, y1: position.y, kind: "outline" });
  });

  it("reports zero when a photo can't fit", () => {
    expect(computeSheet({ ...base, paper: PAPERS[1], photoWidth: 200 })).toMatchObject({ perPage: 0, pages: [] });
  });
});

describe("buildPhotoSheetPdf", () => {
  it("makes one page per sheet page at the paper's true size", async () => {
    const options = { paper: a4, photoWidth: 35, photoHeight: 45, border: 1, spacing: 2, copies: 26 };
    const bytes = await buildPhotoSheetPdf(jpeg, computeSheet(options), options, { guides: "corners", outline: true });
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getPage(0).getWidth()).toBeCloseTo(595.28, 1);
  });
});

describe("setJpegDpi", () => {
  it("writes the DPI to the JFIF header, leaving the size unchanged", () => {
    const output = setJpegDpi(jpeg, 300);
    expect(output.length).toBe(jpeg.length);
    expect(output[13]).toBe(1);
    expect((output[14] << 8) | output[15]).toBe(300);
    expect((output[16] << 8) | output[17]).toBe(300);
  });

  it("returns other files untouched", () => {
    const other = new Uint8Array([1, 2, 3]);
    expect(setJpegDpi(other, 300)).toBe(other);
  });
});
