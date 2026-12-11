import { describe, expect, it } from "vitest";
import { autoFrame, crownOf, faceCentre, placeHead, toPhoto } from "./geometry";

const face = { leftEye: { x: 420, y: 380 }, rightEye: { x: 520, y: 380 }, chin: { x: 470, y: 560 }, foreheadTop: { x: 470, y: 300 } };
const size = { widthMm: 150, heightMm: 164, headMm: { min: 82, max: 98 } };

describe("placeHead", () => {
  it("puts the face on the centre line and the top of the head at the margin, keeping size and tilt", () => {
    const framing = autoFrame(face, size);
    const moved = placeHead(framing, face, size, { x: 75, y: 6 });
    expect(toPhoto(faceCentre(face), moved, size).x).toBeCloseTo(75, 6);
    expect(toPhoto(crownOf(face), moved, size).y).toBeCloseTo(6, 6);
    expect(moved.scale).toBe(framing.scale);
    expect(moved.rotation).toBe(framing.rotation);
  });
});

describe("keepInside with a tilt", () => {
  it("zooms until the tilted frame no longer reaches past the picture", async () => {
    const { keepInside } = await import("./geometry");
    const photo = { widthMm: 150, heightMm: 200, headMm: null };
    const tilted = keepInside({ cx: 300, cy: 400, scale: 0.1, rotation: 0.1 }, 600, 800, photo);
    const cos = Math.cos(0.1);
    const sin = Math.sin(0.1);
    expect((150 * cos + 200 * sin) / tilted.scale).toBeLessThanOrEqual(600 + 1e-6);
    expect((150 * sin + 200 * cos) / tilted.scale).toBeLessThanOrEqual(800 + 1e-6);
  });
});
