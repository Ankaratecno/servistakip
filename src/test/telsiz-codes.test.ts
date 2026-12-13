import { describe, expect, it } from "vitest";
import { ALL_CODES, assignCode, callLabel, DRIVER_CODE, normalizeCode } from "@/lib/telsiz-codes";

describe("telsiz kodları", () => {
  it("şoför 0600, yolcular 0601–0650", () => {
    expect(DRIVER_CODE).toBe("0600");
    expect(ALL_CODES[0]).toBe("0601");
    expect(ALL_CODES.at(-1)).toBe("0650");
    expect(ALL_CODES).toHaveLength(50);
  });

  it("aralık dışı kodu kabul etmez", () => {
    expect(normalizeCode("0619")).toBe("0619");
    expect(normalizeCode("0600")).toBeNull();
    expect(normalizeCode("0651")).toBeNull();
    expect(normalizeCode("619")).toBeNull();
    expect(normalizeCode(619)).toBeNull();
  });

  it("istenen kod boşsa onu verir", () => {
    expect(assignCode("0619", ["0601", "0658"])).toBe("0619");
  });

  it("istenen kod doluysa en küçük boş kodu verir", () => {
    expect(assignCode("0619", ["0601", "0619"])).toBe("0602");
  });

  it("kod seçmeyene en küçük boş kodu verir", () => {
    expect(assignCode(null, [])).toBe("0601");
    expect(assignCode(null, ["0601", "0602"])).toBe("0603");
  });

  it("50 kod da doluysa kod vermez", () => {
    expect(assignCode("0619", ALL_CODES)).toBeNull();
  });

  it("etikette önce ad, yoksa durak yazar", () => {
    expect(callLabel({ code: "0658", name: "Yaren Azra", stopName: "Pazar Sokak" })).toBe(
      "0658 · Yaren Azra",
    );
    expect(callLabel({ code: "0658", name: " ", stopName: "Pazar Sokak" })).toBe(
      "0658 · Pazar Sokak",
    );
    expect(callLabel({ code: "0658" })).toBe("0658");
  });
});
