import { describe, expect, it } from "vitest";
import type { Quad, Raster } from "@/lib/image/quad";
import type { BuiltInIdTypeId, IdTypeId } from "./config";
import { identifyIdType, identifyIdTypes, LAYOUTS, locateAadhaarCards, recogniseLayout } from "./layouts";

type Rgb = [number, number, number];
const W = 850;
const H = 1100;

function page(): Raster {
  return { data: new Uint8ClampedArray(W * H * 4).fill(255), width: W, height: H };
}

function fill(raster: Raster, x: number, y: number, w: number, h: number, colour: Rgb = [0, 0, 0]) {
  for (let row = y; row < y + h; row++) {
    for (let col = x; col < x + w; col++) raster.data.set([...colour, 255], (row * raster.width + col) * 4);
  }
}

function dashed(raster: Raster, y: number, from: number, to: number) {
  for (let x = from; x < to; x += 8) fill(raster, x, y, Math.min(5, to - x), 2);
}

/** A page laid out like a UIDAI e-Aadhaar letter, at 100 DPI on US Letter, with the measured proportions. */
function aadhaarLike(options: { dashes?: boolean; cardColours?: [Rgb, Rgb] } = {}): Raster {
  const raster = page();
  fill(raster, 66, 150, 2, 870); // outer left
  fill(raster, 783, 150, 2, 870); // outer right
  fill(raster, 66, 150, 719, 2); // outer top
  fill(raster, 66, 1019, 719, 2); // outer bottom
  fill(raster, 418, 150, 2, 870); // centre divider, left line
  fill(raster, 430, 150, 2, 870); // centre divider, right line
  fill(raster, 68, 790, 350, 2); // solid border under the upper left panel
  fill(raster, 432, 771, 351, 2); // solid border under the upper right panel
  // Uneven marks, like the text just above the cut line.
  for (let y = 700; y < 786; y += 9) {
    for (let x = 75; x < 775; x += 3 + ((x * 7 + y) % 9)) fill(raster, x, y, 1 + ((x + y) % 6), 3);
  }
  if (options.dashes !== false) {
    dashed(raster, 795, 68, 418);
    dashed(raster, 795, 432, 783);
  }
  if (options.cardColours) {
    fill(raster, 68, 797, 350, 222, options.cardColours[0]);
    fill(raster, 432, 797, 351, 222, options.cardColours[1]);
  }
  return raster;
}

function expectRect(quad: Quad, left: number, top: number, right: number, bottom: number) {
  expect(quad[0].x * W).toBeCloseTo(left, 0);
  expect(quad[0].y * H).toBeCloseTo(top, 0);
  expect(quad[2].x * W).toBeCloseTo(right, 0);
  expect(quad[2].y * H).toBeCloseTo(bottom, 0);
}

describe("locateAadhaarCards", () => {
  it("takes the cards below the cut line, front on the left and back on the right", () => {
    const cards = locateAadhaarCards(aadhaarLike())!;
    expect(cards).not.toBeNull();
    expectRect(cards[0], 68, 797, 418, 1019);
    expectRect(cards[1], 432, 797, 783, 1019);
  });

  it("isn't misled by solid, dark card designs", () => {
    const cards = locateAadhaarCards(aadhaarLike({ cardColours: [[20, 40, 120], [130, 20, 40]] }))!;
    expect(cards).not.toBeNull();
    expectRect(cards[0], 68, 797, 418, 1019);
  });

  it("ignores solid borders and text near the cut line", () => {
    const cards = locateAadhaarCards(aadhaarLike())!;
    expect(cards[0][0].y * H).toBeGreaterThan(792);
    expect(cards[1][0].y * H).toBeGreaterThan(792);
  });

  it("returns null with no cut line, so other methods are tried", () => {
    expect(locateAadhaarCards(aadhaarLike({ dashes: false }))).toBeNull();
  });

  it("returns null for blank pages, plain cards and tiny images", () => {
    expect(locateAadhaarCards(page())).toBeNull();
    const card = page();
    fill(card, 100, 100, 326, 206, [20, 40, 120]);
    expect(locateAadhaarCards(card)).toBeNull();
    expect(locateAadhaarCards({ data: new Uint8ClampedArray(40 * 40 * 4), width: 40, height: 40 })).toBeNull();
  });
});

describe("identifyIdType", () => {
  it("recognises e-Aadhaar text", () => {
    expect(identifyIdType("Government of India Unique   Identification Authority\nof India")).toBe("aadhaar");
    expect(identifyIdType("Your Aadhaar No. 0000 VID : 0000")).toBe("aadhaar");
  });

  it("doesn't guess from unrelated text or none", () => {
    expect(identifyIdType("Income Tax Department")).toBeNull();
    expect(identifyIdType("Aadhaar card print shop")).toBeNull();
    expect(identifyIdType("")).toBeNull();
  });
});

// ---- Layouts of other official PDFs. Pages are drawn from measured proportions; no real cards are used. ----

function blank(width: number, height: number): Raster {
  return { data: new Uint8ClampedArray(width * height * 4).fill(255), width, height };
}

function paint(raster: Raster, x: number, y: number, w: number, h: number, colour: Rgb = [0, 0, 0]) {
  for (let row = y; row < y + h; row++) {
    for (let col = x; col < x + w; col++) raster.data.set([...colour, 255], (row * raster.width + col) * 4);
  }
}

/** A line of marks, standing in for text. */
function text(raster: Raster, x: number, y: number, w: number, h = 6, colour: Rgb = [0, 0, 0]) {
  for (let col = x; col < x + w; col += 9) paint(raster, col, y, 5, h, colour);
}

function outline(raster: Raster, x: number, y: number, w: number, h: number, colour: Rgb = [190, 190, 190], thickness = 2) {
  paint(raster, x, y, w, thickness, colour);
  paint(raster, x, y + h - thickness, w, thickness, colour);
  paint(raster, x, y, thickness, h, colour);
  paint(raster, x + w - thickness, y, thickness, h, colour);
}

const source = (...pages: Raster[]) => ({ count: pages.length, raster: (index: number) => pages[index] });

/** The pixel box of a placement on its page. Portrait cards are turned, which doesn't change the box. */
function boxOf(page: Raster, quad: Quad) {
  const xs = quad.map((point) => point.x * page.width);
  const ys = quad.map((point) => point.y * page.height);
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

function expectBox(page: Raster, quad: Quad, left: number, top: number, right: number, bottom: number, tolerance = 2) {
  const box = boxOf(page, quad);
  for (const [actual, expected] of [[box.left, left], [box.top, top], [box.right, right], [box.bottom, bottom]]) {
    expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
  }
}

// One builder per document, shared by the layout tests and the "which document is this" tests.

function abhaPage() {
  const page = blank(600, 780);
  for (const top of [15, 395]) {
    outline(page, 15, top, 570, 360);
    paint(page, 15, top, 570, 70, [35, 55, 150]);
    text(page, 40, top + 120, 300);
    text(page, 40, top + 200, 420);
  }
  return page;
}

function cardPage(width: number, height: number, card: [number, number, number, number], fillColour: Rgb) {
  const page = blank(width, height);
  paint(page, card[0], card[1], card[2], card[3], fillColour);
  outline(page, card[0], card[1], card[2], card[3], [40, 40, 40], 3);
  text(page, card[0] + 30, card[1] + 80, card[2] - 80, 8);
  text(page, card[0] + 30, card[1] + 160, card[2] - 160, 8);
  return page;
}

const licencePages = () => [
  cardPage(700, 450, [5, 4, 690, 420], [215, 235, 245]),
  cardPage(700, 450, [5, 6, 690, 430], [215, 235, 245]),
];

function rcPages() {
  const front = blank(500, 700);
  paint(front, 0, 0, 225, 141, [205, 228, 240]);
  text(front, 10, 30, 150);
  text(front, 10, 90, 150);
  const back = blank(500, 700);
  paint(back, 0, 0, 225, 20, [253, 254, 255]);
  paint(back, 0, 20, 225, 121, [205, 228, 240]);
  text(back, 10, 60, 150);
  text(back, 10, 110, 150);
  return [front, back];
}

function welfarePages() {
  const makePage = () => {
    const page = blank(750, 740);
    paint(page, 0, 20, 495, 715, [254, 254, 254]);
    paint(page, 0, 120, 495, 220, [55, 115, 20]);
    paint(page, 0, 540, 505, 70, [255, 200, 0]); // the bars run 10px wider than the card
    paint(page, 0, 690, 505, 40, [255, 200, 0]);
    text(page, 40, 400, 300, 10);
    return page;
  };
  return [makePage(), makePage()];
}

function norkaPage() {
  const page = blank(530, 750);
  text(page, 25, 100, 200, 8);
  paint(page, 25, 90, 220, 90, [20, 90, 50]);
  paint(page, 76, 352, 139, 221, [20, 90, 50]); // front card
  paint(page, 90, 450, 110, 80, [240, 240, 240]);
  text(page, 90, 470, 100, 6);
  paint(page, 76, 540, 139, 33, [190, 150, 50]);
  text(page, 330, 365, 100, 6); // back: text on white
  text(page, 330, 400, 100, 6);
  paint(page, 316, 490, 139, 83, [190, 150, 50]); // back: coloured band along the bottom
  return page;
}

function voterPage() {
  const page = blank(530, 750);
  text(page, 190, 20, 150, 12);
  paint(page, 130, 48, 270, 2);
  for (const y of [63, 245]) for (let x = 5; x < 520; x += 8) paint(page, x, y, 4, 1);
  for (const x of [28, 290]) {
    paint(page, x, 84, 221, 139, [245, 225, 190]);
    outline(page, x, 84, 221, 139, [120, 120, 120], 1);
    text(page, x + 20, 120, 120);
    text(page, x + 20, 170, 140);
  }
  return page;
}

function panPage() {
  const page = blank(580, 750);
  paint(page, 40, 550, 500, 160, [220, 231, 251]);
  for (let x = 42; x < 538; x += 7) {
    paint(page, x, 551, 4, 1, [30, 30, 30]);
    paint(page, x, 708, 4, 1, [30, 30, 30]);
  }
  for (let y = 552; y < 708; y += 7) {
    paint(page, 41, y, 1, 4, [30, 30, 30]);
    paint(page, 538, y, 1, 4, [30, 30, 30]);
  }
  for (const x of [57, 299]) {
    paint(page, x, 558, 224, 142, [186, 190, 222]);
    text(page, x + 15, 600, 140, 8, [20, 20, 20]);
    text(page, x + 15, 660, 120, 8, [20, 20, 20]);
  }
  return page;
}

describe("ABHA card", () => {
  it("cuts the card from the instruction card below it", () => {
    const page = abhaPage();
    const cards = LAYOUTS.abha!(source(page))!;
    expect(cards.front.pageIndex).toBe(0);
    expectBox(page, cards.front.quad, 15, 15, 585, 375);
    expectBox(page, cards.back!.quad, 15, 395, 585, 755);
  });

  it("returns null for a page with one card or none", () => {
    const one = blank(600, 780);
    outline(one, 15, 15, 570, 360);
    expect(LAYOUTS.abha!(source(one))).toBeNull();
    expect(LAYOUTS.abha!(source(blank(600, 780)))).toBeNull();
  });
});

describe("driving licence and vehicle RC", () => {
  it("takes the card from each page of a driving licence, front then back", () => {
    const [front, back] = licencePages();
    const cards = LAYOUTS.license!(source(front, back))!;
    expect(cards.front.pageIndex).toBe(0);
    expect(cards.back!.pageIndex).toBe(1);
    expectBox(front, cards.front.quad, 5, 4, 695, 424);
    expectBox(back, cards.back!.quad, 5, 6, 695, 436);
  });

  it("returns a licence's front alone when there is no second page", () => {
    expect(LAYOUTS.license!(source(licencePages()[0]))!.back).toBeUndefined();
  });

  it("cuts an RC's back with the front's rectangle, because its top edge fades to white", () => {
    const [front, back] = rcPages();
    const cards = LAYOUTS.vrc!(source(front, back))!;
    expectBox(front, cards.front.quad, 0, 0, 225, 141);
    expect(cards.back!.pageIndex).toBe(1);
    expectBox(back, cards.back!.quad, 0, 0, 225, 141);
  });

  it("returns null for pages that aren't a card", () => {
    expect(LAYOUTS.license!(source(blank(700, 450)))).toBeNull();
    expect(LAYOUTS.vrc!(source(cardPage(500, 700, [0, 0, 400, 60], [205, 228, 240])))).toBeNull();
  });
});

describe("Kerala Pravasi Welfare Board card", () => {
  it("finds a card whose top is white on a white page, and leaves out bars that stick out past its edge", () => {
    const [front, back] = welfarePages();
    const cards = LAYOUTS.knrk!(source(front, back))!;
    expect(cards.back!.pageIndex).toBe(1);
    expectBox(front, cards.front.quad, 0, 20, 495, 735, 3);
    expectBox(back, cards.back!.quad, 0, 20, 495, 735, 3);
  });
});

describe("NORKA Pravasi ID letter", () => {
  it("cuts the front, then the back at the front's height under the coloured band", () => {
    const page = norkaPage();
    for (const type of ["norka", "norka_new", "norka_care"] as const) {
      const cards = LAYOUTS[type]!(source(page))!;
      expectBox(page, cards.front.quad, 76, 352, 215, 573);
      expectBox(page, cards.back!.quad, 316, 352, 455, 573);
    }
  });

  it("returns null for a page without a portrait card", () => {
    expect(LAYOUTS.norka_new!(source(blank(530, 750)))).toBeNull();
  });
});

describe("voter card (e-EPIC)", () => {
  it("takes the two cards between the dashed lines, left then right, and ignores the header", () => {
    const page = voterPage();
    const cards = LAYOUTS.voterid_new!(source(page))!;
    expectBox(page, cards.front.quad, 28, 84, 249, 223);
    expectBox(page, cards.back!.quad, 290, 84, 511, 223);
  });
});

describe("Instant e-PAN", () => {
  it("cuts the two cards out of the tinted dashed box, whatever the tint", () => {
    const page = panPage();
    const cards = LAYOUTS.ipan!(source(page))!;
    expectBox(page, cards.front.quad, 57, 558, 281, 700, 3);
    expectBox(page, cards.back!.quad, 299, 558, 523, 700, 3);
  });

  it("returns null when the page has no cards", () => {
    expect(LAYOUTS.ipan!(source(blank(580, 750)))).toBeNull();
  });
});

describe("recogniseLayout", () => {
  const documents: [string, IdTypeId, () => Raster[]][] = [
    ["e-Aadhaar", "aadhaar", () => [aadhaarLike()]],
    ["ABHA", "abha", () => [abhaPage()]],
    ["Instant PAN", "ipan", () => [panPage()]],
    ["voter card", "voterid_new", () => [voterPage()]],
    ["NORKA letter", "norka_new", () => [norkaPage()]],
    ["driving licence", "license", licencePages],
    ["vehicle RC", "vrc", rcPages],
    ["welfare card", "knrk", welfarePages],
  ];

  it.each(documents)("names the %s from its layout alone, with no text and no picker", (_name, expected, build) => {
    const pages = build();
    expect(recogniseLayout(source(...pages))?.idType).toBe(expected);
  });

  it("never takes one document for another", () => {
    for (const [name, , build] of documents) {
      const pages = build();
      const accepting = (Object.keys(LAYOUTS) as BuiltInIdTypeId[]).filter(
        (type) => type !== "norka" && type !== "norka_care" && LAYOUTS[type]!(source(...pages)),
      );
      expect(accepting, name).toHaveLength(1);
    }
  });

  it("lets the text decide between types that share a layout", () => {
    const page = norkaPage();
    expect(recogniseLayout(source(page), ["norka_care"])?.idType).toBe("norka_care");
    expect(recogniseLayout(source(page), ["norka"])?.idType).toBe("norka");
  });

  it("returns null for a blank page, a plain card and a text page", () => {
    expect(recogniseLayout(source(blank(600, 780)))).toBeNull();
    expect(recogniseLayout(source(cardPage(600, 780, [100, 100, 330, 208], [20, 40, 120])))?.idType).toBeUndefined();
    const letter = blank(600, 780);
    for (let y = 60; y < 720; y += 14) text(letter, 50, y, 500, 8);
    expect(recogniseLayout(source(letter))?.idType).toBeUndefined();
  });
});

describe("identifyIdType for other documents", () => {
  it("recognises a driving licence, an RC and an ABHA card from their text", () => {
    expect(identifyIdType("Issued by KERALA Indian Union Driving Licence")).toBe("license");
    expect(identifyIdType("Indian Union Vehicle Registration Certificate Issued by GOVERNMENT OF KERALA")).toBe("vrc");
    expect(identifyIdType("NAME 91-0000-0000-0000 00000000000000@abdm 01-01-1980")).toBe("abha");
  });

  it("points a NORKA letter at all three NORKA types and a welfare card at KNRK", () => {
    expect(identifyIdTypes("NORKA PRAVASI ID CARD Photo ID Card")).toEqual(["norka_new", "norka_care", "norka"]);
    expect(identifyIdTypes("Finder may return this card Kerala Pravasi Welfare Board")).toEqual(["knrk"]);
  });

  it("doesn't take other pages for them", () => {
    expect(identifyIdType("Driving school fees")).toBeNull();
    expect(identifyIdType("Vehicle service invoice")).toBeNull();
    expect(identifyIdType("a 123@abdm b")).toBeNull();
  });
});
