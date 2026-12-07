import { describe, expect, it } from "vitest";
import { shouldPlayStationJingle } from "@/lib/station-jingle";

describe("istasyon jingle sırası", () => {
  it("Enteresan her parça sonrası çalar, önce durak anonsu olsa da atlanmaz", () => {
    for (const count of [0, 1, 2, 3, 4]) {
      expect(shouldPlayStationJingle("enterasan", count, 3, false, true)).toBe(true);
      expect(shouldPlayStationJingle("enterasan", count, 3, true, true)).toBe(true);
    }
  });
  it("Elektro mevcut üç parçalık sırasını korur ve durak anonsunu önceler", () => {
    expect(shouldPlayStationJingle("elektro", 1, 3, false, true)).toBe(false);
    expect(shouldPlayStationJingle("elektro", 3, 3, false, true)).toBe(true);
    expect(shouldPlayStationJingle("elektro", 3, 3, true, true)).toBe(false);
  });
  it("telsiz müzik jingle çalmaz", () => {
    expect(shouldPlayStationJingle("telsiz", 3, 3, false, true)).toBe(false);
  });
});
