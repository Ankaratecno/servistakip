import { describe, expect, it } from "vitest";
import { ingestTravelFix, initialTravelState } from "@/lib/travel-learning";
import { combineLegSeconds, pairKey } from "@/lib/travel-stats";
import { travelAvgKmh, travelPlausible } from "../../deployment/servistakip-push/rules";

// Aynı boylamda ~1 km arayla iki durak (0.009° enlem ≈ 1001 m).
const A = { id: "a", lat: 39.9, lng: 32.6, kind: "stop" };
const B = { id: "b", lat: 39.909, lng: 32.6, kind: "stop" };
const stops = [A, B];
const fix = (lat: number, ts: number, accuracyM = 10) => ({ lat, lng: 32.6, accuracyM, ts });

/** A'ya varır, 1 km yol alır; B'nin yanına ilk iyi konumu verir. */
function driveToB(state = initialTravelState()) {
  ingestTravelFix(state, fix(39.9, 0), stops);
  ingestTravelFix(state, fix(39.9, 2_000), stops);
  for (let i = 1; i <= 8; i++)
    ingestTravelFix(state, fix(39.9 + i * 0.001, 2_000 + i * 20_000), stops);
  return state;
}

describe("gerçek durak süresi öğrenimi", () => {
  it("durağa 50 m içinde art arda 2 iyi konumla geçişi kaydeder", () => {
    const state = driveToB();
    expect(ingestTravelFix(state, fix(39.9088, 180_000), stops)).toBeNull();
    const record = ingestTravelFix(state, fix(39.9089, 182_000), stops);
    expect(record).toMatchObject({ fromStopId: "a", toStopId: "b", seconds: 180 });
    expect(record!.distanceM).toBeGreaterThan(900);
    expect(record!.distanceM).toBeLessThan(1100);
    expect(record!.avgKmh).toBeCloseTo(travelAvgKmh(180, record!.distanceM), 1);
  });
  it("doğruluğu 35 m'den kötü konum varış saymaz ve sayacı sıfırlar", () => {
    const state = driveToB();
    ingestTravelFix(state, fix(39.9088, 180_000), stops);
    expect(ingestTravelFix(state, fix(39.9089, 182_000, 35), stops)).toBeNull();
    expect(ingestTravelFix(state, fix(39.9089, 184_000), stops)).toBeNull();
    expect(ingestTravelFix(state, fix(39.9089, 186_000), stops)).not.toBeNull();
  });
  it("50 m dışındaki konum varış saymaz", () => {
    const state = driveToB();
    // B'ye ~67 m
    expect(ingestTravelFix(state, fix(39.9084, 180_000), stops)).toBeNull();
    expect(ingestTravelFix(state, fix(39.9084, 182_000), stops)).toBeNull();
  });
  it("ilk durakta önceki durak olmadığı için kayıt çıkmaz, aynı durakta beklerken de çıkmaz", () => {
    const state = initialTravelState();
    expect(ingestTravelFix(state, fix(39.9, 0), stops)).toBeNull();
    expect(ingestTravelFix(state, fix(39.9, 2_000), stops)).toBeNull();
    expect(ingestTravelFix(state, fix(39.9, 60_000), stops)).toBeNull();
    expect(state.lastStopId).toBe("a");
  });
  it("olağan dışı geçişler öğrenmeye alınmaz", () => {
    expect(travelPlausible(180, 1000)).toBe(true);
    expect(travelPlausible(10, 1000)).toBe(false);
    expect(travelPlausible(8000, 1000)).toBe(false);
    expect(travelPlausible(20, 1000)).toBe(false); // 180 km/s
    expect(travelPlausible(180, 20)).toBe(false);
    expect(travelAvgKmh(180, 1000)).toBe(20);
  });
});

describe("öğrenilmiş süreyle varış tahmini", () => {
  const points = [
    {},
    { id: "s1", kind: "stop" },
    { id: "w", kind: "waypoint" },
    { id: "s2", kind: "stop" },
    { id: "s3", kind: "stop" },
  ];
  const legs = [100, 60, 40, 200];
  it("kayıt yoksa OSRM süresi + her ara durak için bekleme kalır", () => {
    expect(combineLegSeconds(points, legs, {}, 45)).toEqual({
      durationS: 400 + 2 * 45,
      dwellS: 90,
      learnedLegs: 0,
    });
  });
  it("öğrenilmiş durak arası OSRM süresinin yerine geçer ve bekleme mükerrer sayılmaz", () => {
    const stats = { [pairKey("s1", "s2")]: { seconds: 300, distanceM: 900, days: 5 } };
    // araç→s1: 100 (OSRM) · s1→s2: 300 (öğrenilmiş, bekleme içinde) · s2→s3: 200 + 45
    expect(combineLegSeconds(points, legs, stats, 45)).toEqual({
      durationS: 100 + 300 + 245,
      dwellS: 45,
      learnedLegs: 1,
    });
  });
  it("araçtan ilk durağa kadar olan parça her zaman OSRM süresidir", () => {
    const stats = { [pairKey("s0", "s1")]: { seconds: 999, distanceM: 900, days: 5 } };
    expect(combineLegSeconds(points.slice(0, 2), [100], stats, 45).durationS).toBe(100);
  });
});
