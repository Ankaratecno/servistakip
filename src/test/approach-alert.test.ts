import { describe, expect, it } from "vitest";
import { approachCue, ingestApproach, initialApproachState } from "@/lib/approach-alert";

describe("uygulama içi yaklaşma işareti", () => {
  it("5 dakika kala ekranda hiçbir şey yapmaz", () => {
    expect(approachCue("near")).toEqual({ pulse: false, chime: false, vibrateMs: null });
    expect(approachCue("far")).toEqual({ pulse: false, chime: false, vibrateMs: null });
  });

  it("2 dakika kala nabız, tek bip ve kısa titreşim verir", () => {
    const cue = approachCue("arriving");
    expect(cue.pulse).toBe(true);
    expect(cue.chime).toBe(true);
    expect(cue.vibrateMs).toBe(80);
  });

  it("kapıda yeniden bip çalmaz, nabız sürer", () => {
    expect(approachCue("door")).toEqual({ pulse: true, chime: false, vibrateMs: null });
  });

  it("süre 2 dakikaya inince aşama bir kez değişir", () => {
    const state = initialApproachState();
    expect(ingestApproach(state, { distanceM: 700, etaS: 121 }).stage).toBe("near");
    const first = ingestApproach(state, { distanceM: 600, etaS: 120 });
    expect(first).toEqual({ stage: "arriving", changed: true });
    expect(ingestApproach(state, { distanceM: 550, etaS: 110 }).changed).toBe(false);
  });
});
