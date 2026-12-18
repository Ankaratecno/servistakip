import { describe, expect, it } from "vitest";
import {
  absenceText,
  absentFromList,
  absentFromRiders,
  expectedRiders,
  mergeAbsent,
  nextAbsence,
  skipAdvice,
} from "@/lib/stop-riders";

// 2026-12-14 pazartesi … 2026-12-18 cuma (Türkiye saatiyle sabah 07:00)
const day = (date: string) => new Date(`${date}T04:00:00Z`);
const monday = day("2026-12-14");
const tuesday = day("2026-12-15");

describe("durak yolcu sayıları", () => {
  it("Selçuklular ve Dumlupınar-1 iki, diğer duraklar tek yolculudur", () => {
    expect(expectedRiders("selcuklular", monday)).toBe(2);
    expect(expectedRiders("dumlupinar-1", monday)).toBe(2);
    expect(expectedRiders("dumlupinar-2", monday)).toBe(1);
    expect(expectedRiders("pazar-sokak", monday)).toBe(1);
  });
  it("Tulumtaş pazartesi ve çarşamba tek, salı perşembe cuma iki yolculudur", () => {
    const counts = ["14", "15", "16", "17", "18"].map((d) =>
      expectedRiders("tulumtas", day(`2026-12-${d}`)),
    );
    expect(counts).toEqual([1, 2, 1, 2, 2]);
  });
  it("gece yarısından sonra Türkiye gününe göre sayar", () => {
    // 2026-12-14 21:30 UTC = salı 00:30 Türkiye
    expect(expectedRiders("tulumtas", new Date("2026-12-14T21:30:00Z"))).toBe(2);
  });
});

describe("durağı atlama önerisi", () => {
  it("tek yolculu durakta yolcu gelmeyince atlama önerir", () => {
    expect(skipAdvice("pazar-sokak", 1, monday)).toMatchObject({ canSkip: true, waiting: 0 });
  });
  it("iki yolculu durakta biri gelmeyince atlama önermez, bekleyeni söyler", () => {
    const advice = skipAdvice("selcuklular", 1, monday);
    expect(advice).toMatchObject({ canSkip: false, waiting: 1 });
    expect(absenceText(advice)).toBe("1 yolcu gelmiyor · 1 kişi daha bekliyor");
  });
  it("iki yolculu durakta ikisi de gelmeyince atlama önerir", () => {
    expect(skipAdvice("dumlupinar-1", 2, monday).canSkip).toBe(true);
  });
  it("Tulumtaş'ta tek cevap pazartesi yeter, salı yetmez", () => {
    expect(skipAdvice("tulumtas", 1, monday).canSkip).toBe(true);
    expect(skipAdvice("tulumtas", 1, tuesday).canSkip).toBe(false);
  });
});

describe("gelmeyen yolcu sayımı", () => {
  it("yalnızca bugünün sabah servisine verilen 'gelmeyeceğim' cevaplarını sayar", () => {
    const rows = [
      { status: "skip", stop_id: "selcuklular", ride_date: "2026-12-14", period: "morning" },
      { status: "skip", stop_id: "selcuklular", ride_date: "2026-12-14", period: "morning" },
      { status: "coming", stop_id: "lozan", ride_date: "2026-12-14", period: "morning" },
      { status: "skip", stop_id: "tbmm", ride_date: "2026-12-14", period: "evening" },
      { status: "skip", stop_id: "tbmm", ride_date: "2026-12-15", period: "morning" },
      { status: "skip", ride_date: "2026-12-14", period: "morning" },
    ];
    expect(absentFromList(rows, monday)).toEqual({ selcuklular: 2 });
  });
  it("canlı hattaki cevapla listedeki cevabı iki kez saymaz", () => {
    const live = absentFromRiders([
      { stopId: "selcuklular", attendance: "skip" },
      { stopId: "lozan", attendance: "coming" },
      { stopId: null, attendance: "skip" },
    ]);
    expect(live).toEqual({ selcuklular: 1 });
    expect(mergeAbsent(live, { selcuklular: 1, tbmm: 1 })).toEqual({ selcuklular: 1, tbmm: 1 });
  });
  it("yoksayılan uyarı aynı sayıyla tekrar çıkmaz, yeni cevap gelince çıkar", () => {
    const route = ["pazar-sokak", "selcuklular"];
    expect(nextAbsence(route, { selcuklular: 1 }, {}, monday)?.stopId).toBe("selcuklular");
    expect(nextAbsence(route, { selcuklular: 1 }, { selcuklular: 1 }, monday)).toBeNull();
    expect(nextAbsence(route, { selcuklular: 2 }, { selcuklular: 1 }, monday)).toMatchObject({
      stopId: "selcuklular",
      canSkip: true,
    });
  });
});
