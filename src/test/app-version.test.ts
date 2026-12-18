import { describe, expect, it } from "vitest";
import { parseRemoteBuild, updateDecision } from "@/lib/app-version";

const base = { current: "2026.12.18-0250", tried: null, held: false };

describe("sürüm güncellemesi", () => {
  it("sitedeki sürüm farklıysa sayfa yenilenir, aynıysa yenilenmez", () => {
    expect(updateDecision({ ...base, remote: "2026.12.19-0900" })).toBe("reload");
    expect(updateDecision({ ...base, remote: "2026.12.18-0250" })).toBe("none");
  });

  it("mandal açıkken ya da sefer sürerken yenileme bekletilir", () => {
    expect(updateDecision({ ...base, remote: "2026.12.19-0900", held: true })).toBe("wait");
  });

  it("aynı sürüm için ikinci kez yenilenmez", () => {
    expect(
      updateDecision({ ...base, remote: "2026.12.19-0900", tried: "2026.12.19-0900" }),
    ).toBe("none");
  });

  it("sürümü bilinmeyen sayfa ya da okunamayan cevap yenileme yapmaz", () => {
    expect(updateDecision({ ...base, current: "", remote: "2026.12.19-0900" })).toBe("none");
    expect(updateDecision({ ...base, remote: null })).toBe("none");
    expect(parseRemoteBuild({ build: "2026.12.19-0900" })).toBe("2026.12.19-0900");
    expect(parseRemoteBuild("<html>")).toBeNull();
    expect(parseRemoteBuild({ build: 5 })).toBeNull();
  });
});
