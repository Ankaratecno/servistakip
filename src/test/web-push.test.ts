import { describe, expect, it } from "vitest";
import {
  approachEligible,
  attendanceTarget,
  departureBody,
  nightlyAllowed,
  reminderAllowed,
  safePushUrl,
  tomorrowTurkey,
  turkeyDate,
} from "../../deployment/servistakip-push/rules";
describe("Web Push iş kuralları", () => {
  it("ilk hareket bildiriminde yolcunun kendi durağı ve kalan süre bulunur", () => {
    expect(departureBody("414. Cadde", 1200)).toBe(
      "Servis hareket etti. 414. Cadde durağınıza yaklaşık 20 dakika kaldı.",
    );
    expect(departureBody("Pazar Sokak", 420)).toBe(
      "Servis hareket etti. Pazar Sokak durağınıza yaklaşık 7 dakika kaldı.",
    );
  });
  it.each(["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"])(
    "izin verilen gecede Türkiye 22:00: %s",
    (date) => {
      expect(nightlyAllowed(new Date(`${date}T19:00:00Z`))).toBe(true);
    },
  );
  it.each(["2026-12-11", "2026-12-12"])("cuma/cumartesi gecesi göndermez: %s", (date) => {
    expect(nightlyAllowed(new Date(`${date}T19:00:00Z`))).toBe(false);
  });
  it("Türkiye saati 22:00 dışında gece yoklaması göndermez", () => {
    expect(nightlyAllowed(new Date("2026-12-07T18:00:00Z"))).toBe(false);
  });
  it("yoklamayı bir sonraki Türkiye takvim gününe kaydeder", () => {
    expect(tomorrowTurkey(new Date("2026-12-10T19:00:00Z"))).toBe("2026-12-11");
    expect(turkeyDate(new Date("2026-12-10T22:30:00Z"))).toBe("2026-12-11");
  });
  it.each(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"])(
    "akşam servisi sorusu hafta içi Türkiye 17:00'de gider: %s",
    (date) => {
      expect(reminderAllowed(new Date(`${date}T14:00:00Z`), "evening")).toBe(true);
    },
  );
  it.each(["2026-12-12", "2026-12-13"])("akşam sorusu cumartesi ve pazar gitmez: %s", (date) => {
    expect(reminderAllowed(new Date(`${date}T14:00:00Z`), "evening")).toBe(false);
  });
  it("akşam sorusu 17:00 dışında gitmez", () => {
    expect(reminderAllowed(new Date("2026-12-07T15:00:00Z"), "evening")).toBe(false);
    expect(reminderAllowed(new Date("2026-12-07T19:00:00Z"), "evening")).toBe(false);
  });
  it("sabah basılan yoklama aynı günün sabah servisine sayılır", () => {
    // Pazartesi 07:30 TR
    expect(attendanceTarget(new Date("2026-12-07T04:30:00Z"))).toEqual({
      rideDate: "2026-12-07",
      period: "morning",
    });
  });
  it("öğleden sonra basılan yoklama aynı günün akşam servisine sayılır", () => {
    // Pazartesi 17:05 TR
    expect(attendanceTarget(new Date("2026-12-07T14:05:00Z"))).toEqual({
      rideDate: "2026-12-07",
      period: "evening",
    });
  });
  it("gece basılan yoklama ertesi sabaha sayılır", () => {
    // Pazartesi 22:10 TR
    expect(attendanceTarget(new Date("2026-12-07T19:10:00Z"))).toEqual({
      rideDate: "2026-12-08",
      period: "morning",
    });
  });
  it("cuma gecesi ve hafta sonu basılan yoklama pazartesi sabahına sayılır", () => {
    const monday = { rideDate: "2026-12-14", period: "morning" };
    expect(attendanceTarget(new Date("2026-12-11T19:10:00Z"))).toEqual(monday);
    expect(attendanceTarget(new Date("2026-12-12T08:00:00Z"))).toEqual(monday);
    expect(attendanceTarget(new Date("2026-12-13T19:10:00Z"))).toEqual(monday);
  });
  it("yaklaşma eşiği 5 dakika, geçmiş veya geçersiz süre göndermez", () => {
    expect(approachEligible(300)).toBe(true);
    expect(approachEligible(120)).toBe(true);
    expect(approachEligible(301)).toBe(false);
    expect(approachEligible(0)).toBe(false);
    expect(approachEligible(-1)).toBe(false);
    expect(approachEligible(Infinity)).toBe(false);
  });
  it("bildirim tıklaması başka siteye ya da GitHub’daki başka projeye gitmez", () => {
    const scope = "https://ankaratecno.github.io/servistakip/";
    expect(safePushUrl("https://example.com", scope)).toBe(scope);
    expect(safePushUrl("/baska-proje/", scope)).toBe(scope);
    expect(safePushUrl("driver", scope)).toBe(`${scope}driver`);
  });
});
