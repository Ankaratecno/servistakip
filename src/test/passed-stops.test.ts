import { describe, expect, it } from "vitest";
import { restorePassed, serializePassed } from "@/lib/passed-stops";

describe("geçilen durakların hatırlanması", () => {
  const morning = new Date(2026, 11, 7, 7, 30);
  const saved = serializePassed(["a", "b"], "a,b,c", morning);

  it("aynı sefer içinde sayfa yenilense de geçilen duraklar geri gelmez", () => {
    expect(restorePassed(saved, "a,b,c", new Date(2026, 11, 7, 8, 10))).toEqual(["a", "b"]);
  });

  it("ertesi gün liste yeniden 1. duraktan başlar", () => {
    expect(restorePassed(saved, "a,b,c", new Date(2026, 11, 8, 7, 0))).toEqual([]);
  });

  it("aynı gün saatler sonraki yeni seferde liste baştan başlar", () => {
    expect(restorePassed(saved, "a,b,c", new Date(2026, 11, 7, 17, 0))).toEqual([]);
  });

  it("güzergâh değişince eski kayıt kullanılmaz", () => {
    expect(restorePassed(saved, "a,b,d", new Date(2026, 11, 7, 8, 0))).toEqual([]);
    expect(restorePassed("bozuk", "a,b,c", morning)).toEqual([]);
  });
});
