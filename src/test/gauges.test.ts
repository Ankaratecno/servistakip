import { describe, expect, it } from "vitest";
import { gearFor, rpmFor, isReversing, IDLE_RPM } from "@/lib/gauges";

describe("gauges", () => {
  it("durunca boşta", () => {
    expect(gearFor(0)).toBe("N");
    expect(rpmFor(0)).toBe(IDLE_RPM);
  });
  it("hıza göre 6 ileri vites", () => {
    expect(gearFor(15)).toBe("1");
    expect(gearFor(30)).toBe("2");
    expect(gearFor(50)).toBe("3");
    expect(gearFor(80)).toBe("4");
    expect(gearFor(100)).toBe("5");
    expect(gearFor(110)).toBe("6");
  });
  it("vites içinde devir yükselir", () => {
    expect(rpmFor(35)).toBeGreaterThan(rpmFor(20));
  });
  it("vites atarken devir 2000–2500 arası", () => {
    expect(rpmFor(17)).toBeGreaterThanOrEqual(2000);
    expect(rpmFor(17)).toBeLessThanOrEqual(2500);
    expect(rpmFor(57)).toBeGreaterThanOrEqual(2000);
    expect(rpmFor(57)).toBeLessThanOrEqual(2500);
  });
  it("geri giderken R", () => {
    expect(isReversing(90, 270, 5)).toBe(true);
    expect(gearFor(5, true)).toBe("R");
    expect(isReversing(90, 95, 5)).toBe(false);
    expect(isReversing(90, 270, 40)).toBe(false);
    expect(gearFor(0, true)).toBe("N");
  });
});
