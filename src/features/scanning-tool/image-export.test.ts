import { describe, expect, it } from "vitest";
import { pageFileName, pageFormat, PAGE_FORMATS } from "./image-export";

describe("pageFileName", () => {
  it("numbers each page by its place in the list, with the chosen format's extension", () => {
    expect(pageFileName(0, "pdf")).toBe("scan-1.pdf");
    expect(pageFileName(1, "jpeg")).toBe("scan-2.jpg");
    expect(pageFileName(2, "png")).toBe("scan-3.png");
    expect(pageFileName(9, "webp")).toBe("scan-10.webp");
  });
});

describe("pageFormat", () => {
  it("offers PDF and three picture formats, PDF first", () => {
    expect(PAGE_FORMATS.map((format) => format.label)).toEqual(["PDF", "JPG", "PNG", "WebP"]);
  });

  it("falls back to PDF for an unknown format", () => {
    expect(pageFormat("bmp" as never).extension).toBe("pdf");
  });
});
