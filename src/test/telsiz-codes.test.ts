import { describe, expect, it } from "vitest";
import {
  ALL_CODES,
  assignCode,
  callLabel,
  DRIVER_CODE,
  DRIVER_PRIVATE_CODE,
  normalizeCode,
} from "@/lib/telsiz-codes";

describe("telsiz kodları", () => {
  it("genel 0600, kaptan özel 0601, yolcular 0602–0650", () => {
    expect(DRIVER_CODE).toBe("0600");
    expect(DRIVER_PRIVATE_CODE).toBe("0601");
    expect(ALL_CODES[0]).toBe("0602");
    expect(ALL_CODES.at(-1)).toBe("0650");
    expect(ALL_CODES).toHaveLength(49);
    expect(ALL_CODES).not.toContain(DRIVER_PRIVATE_CODE);
  });

  it("aralık dışı kodu kabul etmez", () => {
    expect(normalizeCode("0619")).toBe("0619");
    expect(normalizeCode("0600")).toBeNull();
    expect(normalizeCode("0601")).toBeNull();
    expect(normalizeCode("0651")).toBeNull();
    expect(normalizeCode("619")).toBeNull();
    expect(normalizeCode(619)).toBeNull();
  });

  it("istenen kod boşsa onu verir", () => {
    expect(assignCode("0619", ["0602", "0658"])).toBe("0619");
  });

  it("istenen kod doluysa en küçük boş kodu verir", () => {
    expect(assignCode("0619", ["0602", "0619"])).toBe("0603");
  });

  it("kod seçmeyene en küçük boş kodu verir", () => {
    expect(assignCode(null, [])).toBe("0602");
    expect(assignCode(null, ["0602", "0603"])).toBe("0604");
    expect(assignCode("0601", [])).toBe("0602");
  });

  it("49 kod da doluysa kod vermez", () => {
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
