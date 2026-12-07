import { describe, expect, it } from "vitest";
import { MAX_WHEEL_DEG, wheelAngleFromYaw, yawRate } from "@/lib/steering-gyro";

describe("jiroskop direksiyon", () => {
  it("düz yolda direksiyon düz", () => expect(wheelAngleFromYaw(0, 10)).toBe(0));
  it("sağa dönüşte sağa, sola dönüşte sola döner", () => {
    expect(wheelAngleFromYaw(-20, 5)!).toBeGreaterThan(0);
    expect(wheelAngleFromYaw(20, 5)!).toBeLessThan(0);
  });
  it("yavaş kavşak dönüşünde yarım turdan fazla döner", () => {
    // 15 km/s'te 90° dönüş ~4 sn: 22.5 deg/s
    expect(Math.abs(wheelAngleFromYaw(-22.5, 15 / 3.6)!)).toBeGreaterThan(180);
  });
  it("şerit değişiminde hafif döner", () => {
    const a = Math.abs(wheelAngleFromYaw(3, 60 / 3.6)!);
    expect(a).toBeGreaterThan(5);
    expect(a).toBeLessThan(40);
  });
  it("tam kilitte 1,5 turla sınırlı", () => expect(wheelAngleFromYaw(-200, 2)).toBe(MAX_WHEEL_DEG));
  it("dururken hesaplamaz", () => expect(wheelAngleFromYaw(-20, 0)).toBeNull());
  it("telefon yatık dursa da dikey dönüşü bulur", () => {
    expect(yawRate({ alpha: 0, beta: 0, gamma: 10 }, { x: 0, y: 9.8, z: 0 })).toBeCloseTo(10);
    expect(yawRate({ alpha: 10, beta: 0, gamma: 0 }, { x: 0, y: 0, z: 9.8 })).toBeCloseTo(10);
  });
});
