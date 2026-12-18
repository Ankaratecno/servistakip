import { describe, expect, it } from "vitest";
import {
  advanceProgress,
  distanceM,
  initialPassState,
  trimRoutePathFrom,
  type PassState,
} from "@/lib/passed-stops";
import { arrivalClock, etaWaypoints } from "@/lib/routing";
import type { Stop } from "@/lib/stops";

// Metre cinsinden yerel koordinat: n = kuzey, e = doğu.
const LAT0 = 39.9;
const LNG0 = 32.6;
const at = (n: number, e = 0) => ({
  lat: LAT0 + n / 111320,
  lng: LNG0 + e / (111320 * Math.cos((LAT0 * Math.PI) / 180)),
});
const point = (
  id: string,
  n: number,
  e = 0,
  kind: Stop["kind"] = "stop",
  linkedTo?: string[],
): Stop => ({
  id,
  name: id,
  ...at(n, e),
  order: 0,
  kind,
  active: true,
  ...(linkedTo ? { linkedTo } : {}),
});
const drive = (state: PassState, points: Stop[], n: number, e = 0, speedKmh = 40) =>
  advanceProgress(state, points, { pos: at(n, e), accuracyM: 20, speedKmh });
/** A durağına uğrayıp kalkmış bir sefer. */
const begun = (points: Stop[]) => {
  const state = initialPassState();
  drive(state, points, 0);
  drive(state, points, 120);
  expect([...state.passed]).toEqual(["A"]);
  return state;
};

describe("tek yönlü ilerleme", () => {
  it("süre hesabına yalnızca sıradaki noktalar girer, geride kalanlar girmez", () => {
    const pending = [point("selcuklular", 0), point("ahi-mesud", 4000)];
    const way = etaWaypoints(at(-200), pending, "ahi-mesud");
    expect(way?.map((p) => p.id)).toEqual([undefined, "selcuklular", "ahi-mesud"]);
    // Geçilmiş (listede olmayan) bir durak için süre üretilmez.
    expect(etaWaypoints(at(-200), pending, "baslangic")).toBeNull();
  });

  it("şoför listeden çıkarmayı unuttuğu durağa uğramadan sonraki durağa varırsa durak kendiliğinden düşer", () => {
    const points = [
      point("A", 0),
      point("r", 800, 900, "waypoint"),
      point("S", 1500, 1500),
      point("T", 3000),
    ];
    const state = begun(points);
    drive(state, points, 2990);
    expect(state.passed.has("S")).toBe(true);
    expect(state.passed.has("r")).toBe(true);
    expect(state.passed.has("T")).toBe(false);
  });

  it("uğranmayan duraktan 500 m uzaklaşıp sonraki durağa 500 m yaklaşınca durak düşer", () => {
    const points = [point("A", 0), point("S", 2000, 1300), point("T", 5000)];
    const state = begun(points);
    drive(state, points, 2000);
    drive(state, points, 2500);
    expect(state.passed.has("S")).toBe(false);
    drive(state, points, 3300);
    expect(state.passed.has("S")).toBe(true);
  });

  it("durağa yaklaşırken ya da durakta beklerken durak düşmez", () => {
    const points = [point("A", 0), point("S", 2000), point("T", 5000)];
    const state = begun(points);
    for (const n of [500, 1000, 1500, 1990, 2000]) drive(state, points, n, 0, n === 2000 ? 0 : 40);
    expect(state.passed.has("S")).toBe(false);
  });

  it("git-gel sokakta dönüş yolundaki ROTA noktası, henüz gidilmemiş durağı düşürmez", () => {
    const points = [
      point("A", 0),
      point("S", 2000),
      point("donus", 1650, 0, "waypoint", ["S"]),
      point("T", 1000, 3000),
    ];
    const state = begun(points);
    drive(state, points, 1650);
    expect(state.passed.has("S")).toBe(false);
    drive(state, points, 2000);
    drive(state, points, 1900);
    expect(state.passed.has("S")).toBe(true);
  });

  it("sefer başlamadan ilerideki bir durağın yanından geçmek en fazla bir durağı atlar", () => {
    const points = [point("A", 0), point("B", 1000), point("C", 2000), point("D", 3000)];
    const state = initialPassState();
    drive(state, points, 3000);
    expect(state.passed.size).toBe(0);
  });

  it("geçilen bir duraktan öncekiler de geçilmiş sayılır", () => {
    const points = [point("A", 0), point("r", 500, 0, "waypoint"), point("B", 1000)];
    const state = initialPassState();
    drive(state, points, 1000);
    drive(state, points, 1100);
    expect([...state.passed].sort()).toEqual(["A", "B", "r"]);
  });
});

describe("ilk durakta kalkış koruması", () => {
  const points = [point("A", 0), point("B", 1000)];

  it("10 km/s altında ve 2. durağa doğru 50 m ilerlemeden kalkış sayılmaz", () => {
    const state = initialPassState();
    drive(state, points, 0, 0, 0);
    // Yürüme hızında durağın 70 m yanına sapma (GPS kayması / araca yürüme)
    drive(state, points, 0, 70, 4);
    drive(state, points, -70, 0, 9);
    expect(state.passed.has("A")).toBe(false);
  });

  it("hız 10 km/s'yi geçince kalkış sayılır", () => {
    const state = initialPassState();
    drive(state, points, 0, 0, 0);
    drive(state, points, 0, 70, 12);
    expect(state.passed.has("A")).toBe(true);
  });

  it("2. durak yönünde 50 m ilerleyince kalkış sayılır", () => {
    const state = initialPassState();
    drive(state, points, 0, 0, 0);
    drive(state, points, 70, 0, 6);
    expect(state.passed.has("A")).toBe(true);
  });
});

describe("rota çizgisi", () => {
  const path: [number, number][] = Array.from({ length: 11 }, (_, i) => {
    const p = at(i * 100);
    return [p.lat, p.lng];
  });

  it("ham GPS noktasından değil, yolun üzerindeki en yakın noktadan başlar", () => {
    const res = trimRoutePathFrom(path, at(250, 20), 0);
    const start = res.path![0]!;
    expect(distanceM({ lat: start[0], lng: start[1] }, at(250, 0))).toBeLessThan(2);
    expect(distanceM({ lat: start[0], lng: start[1] }, at(250, 20))).toBeGreaterThan(15);
    expect(res.path![1]).toEqual(path[3]);
  });

  it("geride kalan kısma geri dönmez", () => {
    const res = trimRoutePathFrom(path, at(100, 5), 6);
    expect(res.idx).toBe(6);
    expect(res.path![0]).toEqual(path[6]);
  });
});

describe("tahmini varış saati", () => {
  it("şimdiki saate kalan süre eklenir", () => {
    expect(arrivalClock(600, new Date(2026, 11, 7, 6, 58, 20))).toBe("07:08");
    expect(arrivalClock(90, new Date(2026, 11, 7, 23, 59, 0))).toBe("00:00");
  });
});
