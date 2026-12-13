import { describe, expect, it } from "vitest";
import { serviceProgress } from "@/lib/passenger-summary";

const stops = [
  { id: "a", name: "30 Ağustos" },
  { id: "b", name: "Pazar Sokak" },
  { id: "c", name: "414. Cadde" },
  { id: "d", name: "Elektroland" },
];

describe("yolcu kartı servis özeti", () => {
  it("yayın yokken şoförün yayında olmadığını söyler", () => {
    expect(serviceProgress(stops, new Set(), "c", false).text).toBe("Şoför yayında değil");
  });

  it("geçilen durakları saymadan durağa kalan durak sayısını verir", () => {
    const result = serviceProgress(stops, new Set(["a"]), "c", true);
    expect(result.stopsBefore).toBe(1);
    expect(result.text).toBe("Sıradaki durak: Pazar Sokak · durağınıza 1 durak var");
  });

  it("sıra yolcunun durağına gelince bunu söyler", () => {
    const result = serviceProgress(stops, new Set(["a", "b"]), "c", true);
    expect(result.stopsBefore).toBe(0);
    expect(result.text).toBe("Sıradaki durak sizin durağınız");
  });

  it("yolcunun durağı geçildiyse bunu bildirir", () => {
    const result = serviceProgress(stops, new Set(["a", "b", "c"]), "c", true);
    expect(result.passed).toBe(true);
    expect(result.text).toBe("Servis durağınızı geçti · sıradaki durak: Elektroland");
  });
});
