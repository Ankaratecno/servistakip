import { beforeEach, describe, expect, it } from "vitest";
import { beginTrip, endTrip, readTrip, saveTripPlan } from "@/lib/trip-session";
import { restoreTripPassed, serializePassed } from "@/lib/passed-stops";

const plan = { startStopId: "a", skipped: ["c"] };
// Türkiye saatiyle 7 Aralık 2026 sabahı
const morning = new Date("2026-12-07T04:30:00Z");

describe("sefer kopma: kimlik ve son geçilen durak", () => {
  beforeEach(() => localStorage.clear());

  it("sayfa yenilenince ya da bağlantı yeniden kurulunca sefer kimliği aynı kalır", () => {
    const first = beginTrip(plan, morning);
    const again = beginTrip({ startStopId: "", skipped: [] }, new Date("2026-12-07T09:00:00Z"));
    expect(again.id).toBe(first.id);
    expect(again.startStopId).toBe("a");
    expect(again.skipped).toEqual(["c"]);
  });

  it("şoför seferi bitirince kimlik sıfırlanır", () => {
    const first = beginTrip(plan, morning);
    endTrip();
    expect(readTrip(morning)).toBeNull();
    expect(beginTrip(plan, morning).id).not.toBe(first.id);
  });

  it("gün değişince (Türkiye saatiyle) yeni sefer başlar", () => {
    const first = beginTrip(plan, morning);
    // 7 Aralık 23:30 TR hâlâ aynı gün, 8 Aralık 00:30 TR yeni gün
    expect(readTrip(new Date("2026-12-07T20:30:00Z"))?.id).toBe(first.id);
    expect(readTrip(new Date("2026-12-07T21:30:00Z"))).toBeNull();
    expect(beginTrip(plan, new Date("2026-12-07T21:30:00Z")).id).not.toBe(first.id);
  });

  it("seferde atlanan duraklar yenilemeden sonra da atlanmış kalır", () => {
    beginTrip(plan, morning);
    saveTripPlan("b", new Set(["c", "d"]), morning);
    expect(readTrip(morning)).toMatchObject({ startStopId: "b", skipped: ["c", "d"] });
  });

  it("geçilen duraklar saatler sonra ve güzergâh değişse de korunur, ertesi gün sıfırlanır", () => {
    const at = new Date(2026, 11, 7, 7, 30);
    const saved = serializePassed(["a", "b"], "a,b,c,d", at);
    // 6 saat sonra, "c" atlanmış yeni güzergâhla
    expect(restoreTripPassed(saved, ["a", "b", "d"], new Date(2026, 11, 7, 13, 30))).toEqual([
      "a",
      "b",
    ]);
    expect(restoreTripPassed(saved, ["a", "b", "d"], new Date(2026, 11, 8, 7, 0))).toEqual([]);
    expect(restoreTripPassed("bozuk", ["a"], at)).toEqual([]);
  });
});
