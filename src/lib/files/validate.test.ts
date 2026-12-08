import { describe, expect, it } from "vitest";
import { acceptAttribute, describeKinds, detectKind, validateFile } from "./validate";

const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37];
const JPEG = [0xff, 0xd8, 0xff, 0xe0];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const WEBP = [0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50];
const WAV = [0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45];

function fileOf(bytes: number[], name = "upload.bin") {
  return new File([new Uint8Array(bytes)], name);
}

describe("detectKind", () => {
  it.each([
    ["pdf", PDF],
    ["jpeg", JPEG],
    ["png", PNG],
    ["webp", WEBP],
  ])("recognises %s", (kind, bytes) => {
    expect(detectKind(new Uint8Array(bytes))).toBe(kind);
  });

  it("rejects RIFF files that aren't WebP", () => {
    expect(detectKind(new Uint8Array(WAV))).toBeNull();
  });

  it("rejects truncated and empty headers", () => {
    expect(detectKind(new Uint8Array([0xff, 0xd8]))).toBeNull();
    expect(detectKind(new Uint8Array())).toBeNull();
  });
});

describe("validateFile", () => {
  it("accepts a file whose bytes match an allowed kind", async () => {
    expect(await validateFile(fileOf(PNG), ["png"])).toEqual({ ok: true, kind: "png" });
  });

  it("judges by content, so a renamed file is rejected", async () => {
    const result = await validateFile(fileOf(JPEG, "scan.pdf"), ["pdf"]);
    expect(result).toEqual({
      ok: false,
      message: "scan.pdf isn't a valid file for this tool. Use PDF.",
    });
  });

  it("rejects empty files", async () => {
    const result = await validateFile(fileOf([], "blank.pdf"), ["pdf"]);
    expect(result).toEqual({ ok: false, message: "blank.pdf is empty." });
  });

  it("rejects files over the size limit", async () => {
    const result = await validateFile(fileOf(PDF, "big.pdf"), ["pdf"], 4);
    expect(result.ok).toBe(false);
  });
});

describe("labels", () => {
  it("formats kinds for messages", () => {
    expect(describeKinds(["pdf"])).toBe("PDF");
    expect(describeKinds(["jpeg", "png", "webp"])).toBe("JPG, PNG or WebP");
  });

  it("builds the input accept attribute", () => {
    expect(acceptAttribute(["jpeg", "pdf"])).toBe(".jpg,.jpeg,.pdf");
  });
});
