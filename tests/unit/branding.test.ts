import { describe, expect, it } from "vitest";
import { brandAssets, getProductName, getWordmark } from "../../lib/config/branding";

describe("getProductName", () => {
  it("uses the configured public product name", () => {
    expect(getProductName({ NEXT_PUBLIC_APP_NAME: "  Nibie  " })).toBe("Nibie");
  });

  it("falls back to the approved product name when unset or blank", () => {
    expect(getProductName({})).toBe("Nibie Chat");
    expect(getProductName({ NEXT_PUBLIC_APP_NAME: "  " })).toBe("Nibie Chat");
  });

  it("reads process.env directly when no env override is passed", () => {
    const previous = process.env.NEXT_PUBLIC_APP_NAME;
    try {
      process.env.NEXT_PUBLIC_APP_NAME = "Nibie";
      expect(getProductName()).toBe("Nibie");
      expect(getWordmark()).toBe("Nibie");
    } finally {
      if (previous === undefined) delete process.env.NEXT_PUBLIC_APP_NAME;
      else process.env.NEXT_PUBLIC_APP_NAME = previous;
    }
  });
});

describe("brand slot", () => {
  it("sets the wordmark with a capital first letter from the product name", () => {
    expect(getWordmark({})).toBe("Nibie Chat");
    expect(getWordmark({ NEXT_PUBLIC_APP_NAME: "Nibie" })).toBe("Nibie");
    expect(getWordmark({ NEXT_PUBLIC_APP_NAME: "nIBIE" })).toBe("Nibie");
    expect(getWordmark({ NEXT_PUBLIC_APP_NAME: "nibie CHAT" })).toBe("Nibie Chat");
  });

  it("points the mark slot at the logo asset", () => {
    expect(brandAssets.mark).toBe("/brand/mark.svg");
  });
});
