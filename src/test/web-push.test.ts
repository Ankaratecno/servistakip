import { describe, expect, it } from "vitest";
import {
  approachEligible,
  departureBody,
  nightlyAllowed,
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
