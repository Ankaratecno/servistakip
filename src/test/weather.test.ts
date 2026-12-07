import { describe, expect, it } from "vitest";
import { isFoggy } from "@/lib/weather";

describe("sis farı kuralı", () => {
  it("sisli havada (WMO 45, 48) sis farı yanar", () => {
    expect(isFoggy({ code: 45 })).toBe(true);
    expect(isFoggy({ code: 48 })).toBe(true);
  });

  it("açık, yağmurlu ve karlı havada normal far yanar", () => {
    for (const code of [0, 3, 61, 73, 95]) expect(isFoggy({ code })).toBe(false);
  });
});
