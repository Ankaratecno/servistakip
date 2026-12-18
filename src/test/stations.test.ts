import { describe, expect, it } from "vitest";
import { MUSIC_STATIONS, OPENING_STATION, STATIONS, stationBadge, stationOf } from "@/lib/stations";

describe("radyo istasyonları", () => {
  it("iki müzik istasyonu vardır: Elektro Radyo ve Enterasan Radyo", () => {
    expect(MUSIC_STATIONS.map((s) => s.id)).toEqual(["elektro", "enterasan"]);
    expect(MUSIC_STATIONS.map((s) => s.name)).toEqual(["Elektro Radyo", "Enterasan Radyo"]);
  });

  it("telsiz müzik çalmaz, yalnızca anons hattıdır", () => {
    const telsiz = STATIONS.find((s) => s.id === "telsiz");
    expect(telsiz?.talkOnly).toBe(true);
    expect(telsiz?.name).toBe("Telsiz");
  });

  it("tanınmayan yayını Elektro Radyo'ya düşürür", () => {
    expect(stationOf(undefined).id).toBe("elektro");
    expect(stationOf("yok-boyle-bir-sey").id).toBe("elektro");
    expect(stationOf("enterasan").name).toBe("Enterasan Radyo");
  });

  it("yayın etiketi istasyon adını ve frekansını taşır", () => {
    expect(stationBadge("elektro")).toBe("ELEKTRO RADYO · 101.6");
    expect(stationBadge("enterasan")).toBe("ENTERASAN RADYO · 94.2");
    expect(stationBadge(null)).toBe("ELEKTRO RADYO · 101.6");
  });
});

describe("açılış istasyonu", () => {
  it("uygulama Telsiz kanalında açılır", () => {
    expect(OPENING_STATION).toBe("telsiz");
    expect(stationOf(OPENING_STATION).talkOnly).toBe(true);
  });
});
