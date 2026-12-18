import { describe, expect, it } from "vitest";
import { PUSH_OPEN_FRESH_MS, pushOpenFresh } from "@/lib/push-open";

describe("bildirimle açılış işareti", () => {
  it("yalnızca az önceki bildirim tıklaması sesi açar", () => {
    const now = 1_000_000;
    expect(pushOpenFresh(now - 2000, now)).toBe(true);
    expect(pushOpenFresh(now - PUSH_OPEN_FRESH_MS - 1, now)).toBe(false);
    expect(pushOpenFresh(now + 5000, now)).toBe(false);
    expect(pushOpenFresh(undefined, now)).toBe(false);
    expect(pushOpenFresh("1000", now)).toBe(false);
  });
});
