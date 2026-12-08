import { describe, expect, it } from "vitest";
import { DEFAULT_SIZE, MAX_MB, MIN_KB, sizeLimit, SIZE_CHOICES } from "./download-size";

const custom = (amount: string, unit: "KB" | "MB" = "KB") => sizeLimit({ choice: "custom", amount, unit });

describe("sizeLimit", () => {
  it("is no limit for the original size", () => {
    expect(sizeLimit({ ...DEFAULT_SIZE, choice: "original" })).toEqual({ bytes: null, problem: null });
  });

  it("turns each ready-made size into bytes", () => {
    const expected: Record<string, number> = { "50": 50 * 1024, "100": 100 * 1024, "200": 200 * 1024, "300": 300 * 1024, "500": 500 * 1024, "1024": 1024 * 1024, "2048": 2048 * 1024 };
    for (const [id, bytes] of Object.entries(expected)) {
      expect(sizeLimit({ ...DEFAULT_SIZE, choice: id as never })).toEqual({ bytes, problem: null });
    }
  });

  it("reads a typed size in KB or MB, including decimals", () => {
    expect(custom("250")).toEqual({ bytes: 250 * 1024, problem: null });
    expect(custom("1.5", "MB")).toEqual({ bytes: 1.5 * 1024 * 1024, problem: null });
    expect(custom(" 80 ")).toEqual({ bytes: 80 * 1024, problem: null });
    expect(custom(String(MIN_KB))).toMatchObject({ problem: null });
  });

  it("says what is wrong with a typed size, and gives no limit", () => {
    for (const bad of ["", " ", "0", "-5", "abc", ".", "1e3x"]) {
      const result = custom(bad);
      expect(result.bytes, bad).toBeNull();
      expect(result.problem, bad).not.toBeNull();
    }
    expect(custom("5")).toMatchObject({ bytes: null, problem: expect.stringContaining("readable") });
    expect(custom(String(MAX_MB + 1), "MB")).toMatchObject({ bytes: null, problem: expect.stringContaining("most") });
    expect(custom(String(MAX_MB * 1024 + 1))).toMatchObject({ bytes: null });
  });

  it("offers the original first and Custom last", () => {
    expect(SIZE_CHOICES[0].id).toBe("original");
    expect(SIZE_CHOICES.at(-1)!.id).toBe("custom");
  });
});
