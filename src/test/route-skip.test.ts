import { describe, expect, it } from "vitest";
import { deleteStop, getStops, resolveRoute, updateStop } from "@/lib/stops";

const all = getStops();
const ids = (skip: string[]) =>
  resolveRoute(
    all,
    "baslangic",
    new Set([...all.filter((s) => !s.active).map((s) => s.id), ...skip]),
  ).map((s) => s.id);

describe("otomatik rota atlama", () => {
  it("Eski kayıt yeni koordinatlara bir kez taşınır, sonraki düzenlemeler korunur", () => {
    localStorage.removeItem("acrob-stops-v22");
    localStorage.setItem(
      "acrob-stops-v21",
      JSON.stringify(
        all
          .filter((s) => s.id !== "r-pazar-exit")
          .map((s) =>
            s.id === "r8"
              ? { ...s, lat: 39.9651, lng: 32.5972 }
              : s.id === "lozan"
                ? { ...s, name: "Özel Lozan" }
                : s,
          ),
      ),
    );
    try {
      const migrated = getStops();
      expect(migrated.find((s) => s.id === "r8")).toMatchObject({ lat: 39.9729, lng: 32.5968 });
      expect(migrated.find((s) => s.id === "r-pazar-exit")).toMatchObject({
        lat: 39.9733,
        lng: 32.5936,
      });
      expect(migrated.find((s) => s.id === "lozan")?.name).toBe("Özel Lozan");
      updateStop("r8", { lat: 39.9728 });
      deleteStop("r-pazar-exit");
      expect(getStops().find((s) => s.id === "r8")?.lat).toBe(39.9728);
      expect(getStops().some((s) => s.id === "r-pazar-exit")).toBe(false);
    } finally {
      localStorage.removeItem("acrob-stops-v21");
      localStorage.removeItem("acrob-stops-v22");
    }
  });
  it("Pazar sonrasında fotoğraftaki iki koordinat sırasıyla bulunur", () => {
    const pazar = all.findIndex((s) => s.id === "pazar-sokak");
    expect(all.slice(pazar + 1, pazar + 3).map((s) => [s.lat, s.lng])).toEqual([
      [39.9729, 32.5968],
      [39.9733, 32.5936],
    ]);
  });
  it("Pazar varken 8, 9, 11, 12 kalır ve pasif 5, 6, 7 kullanılmaz", () => {
    const r = ids([]);
    for (const id of ["r5", "r6", "r8", "r-pazar-exit"]) expect(r).toContain(id);
    for (const id of ["r2", "r3", "r4"]) expect(r).not.toContain(id);
  });
  it("Pazar yoksa dört detur noktası düşer, 414 için 5, 6, 7 eklenir", () => {
    const r = ids(["pazar-sokak"]);
    for (const id of ["pazar-sokak", "r5", "r6", "r8", "r-pazar-exit"]) expect(r).not.toContain(id);
    expect(r.slice(r.indexOf("r1") + 1, r.indexOf("414-cadde"))).toEqual(["r2", "r3", "r4"]);
  });
  it("Pazar ve 414 birlikte yoksa alternatif ve 414 deturu kullanılmaz", () => {
    const r = ids(["pazar-sokak", "414-cadde"]);
    for (const id of [
      "r2",
      "r3",
      "r4",
      "r5",
      "r6",
      "r8",
      "r-pazar-exit",
      "r10",
      "r11",
      "r12",
      "r13",
    ])
      expect(r).not.toContain(id);
    expect(r).toContain("lozan");
  });
  it("Başlangıç 414 ise geride kalan alternatif noktalar eklenmez", () => {
    expect(resolveRoute(all, "414-cadde", new Set(["pazar-sokak"])).map((s) => s.id)).not.toContain(
      "r2",
    );
  });
  it("414. Cadde yoksa 10-13. rotalar düşer", () => {
    const r = ids(["414-cadde"]);
    for (const id of ["r10", "r11", "r12", "r13"]) expect(r).not.toContain(id);
    expect(r).toContain("r16");
  });
  it("Lozan Barışı yoksa hiçbir rota düşmez", () => {
    expect(ids(["lozan"]).filter((i) => i.startsWith("r"))).toEqual(
      ids([]).filter((i) => i.startsWith("r")),
    );
  });
  it("Bozhöyük yoksa 39.9929 rotası düşer", () => {
    expect(ids(["bozhoyuk"])).not.toContain("r16");
  });
  it("18. rota yalnızca TBMM ve Selçuklular birlikte yoksa düşer", () => {
    expect(ids(["tbmm"])).toContain("r18");
    expect(ids(["selcuklular"])).toContain("r18");
    expect(ids(["tbmm", "selcuklular"])).not.toContain("r18");
  });
});
