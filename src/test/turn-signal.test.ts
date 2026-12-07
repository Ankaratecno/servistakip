import { describe, expect, it } from "vitest";
import { pickSignal, upcomingTurn } from "@/lib/turn-signal";

// 0.0001 derece enlem ≈ 11 m; Ankara enleminde 0.0001 derece boylam ≈ 8.5 m.
const pos = { lat: 39.95, lng: 32.6 };
const north: [number, number][] = [
  [39.95, 32.6],
  [39.9503, 32.6],
  [39.9506, 32.6],
];

describe("sinyal lambası kuralı", () => {
  it("durağa gelince dörtlüler yanar, araç dursa da", () => {
    expect(pickSignal({ nearStop: true, moving: false, routeTurn: null, headingDelta: null })).toBe(
      "hazard",
    );
    expect(pickSignal({ nearStop: true, moving: true, routeTurn: "left", headingDelta: 40 })).toBe(
      "hazard",
    );
  });

  it("yolda güzergâh sağa dönüyorsa sağ, sola dönüyorsa sol sinyal yanar", () => {
    const right: [number, number][] = [...north, [39.9506, 32.601]];
    const left: [number, number][] = [...north, [39.9506, 32.599]];
    expect(upcomingTurn(right, pos)).toBe("right");
    expect(upcomingTurn(left, pos)).toBe("left");
  });

  it("düz yolda ve araç güzergâhtan uzaktayken sinyal yanmaz", () => {
    const straight: [number, number][] = [...north, [39.951, 32.6]];
    expect(upcomingTurn(straight, pos)).toBeNull();
    const right: [number, number][] = [...north, [39.9506, 32.601]];
    expect(upcomingTurn(right, { lat: 39.96, lng: 32.6 })).toBeNull();
    expect(
      pickSignal({ nearStop: false, moving: true, routeTurn: null, headingDelta: 4 }),
    ).toBeNull();
  });

  it("dururken dönüş sinyali yanmaz; güzergâh yoksa direksiyon yönü kullanılır", () => {
    expect(
      pickSignal({ nearStop: false, moving: false, routeTurn: "right", headingDelta: 30 }),
    ).toBeNull();
    expect(pickSignal({ nearStop: false, moving: true, routeTurn: null, headingDelta: -25 })).toBe(
      "left",
    );
  });
});

import { steerAngle as steer } from "@/lib/turn-signal";
describe("steerAngle", () => {
  it("turns right on a right bend, left on a left bend", () => {
    expect(steer(10, null, true)).toBe(15);
    expect(steer(-10, null, true)).toBe(-15);
  });
  it("is capped", () => expect(steer(90, null, true)).toBe(20));
  it("leans toward an upcoming turn when driving straight", () => {
    expect(steer(0, "right", true)).toBe(6);
    expect(steer(null, "left", true)).toBe(-6);
  });
  it("is straight when stopped", () => expect(steer(20, "right", false)).toBe(0));
});
