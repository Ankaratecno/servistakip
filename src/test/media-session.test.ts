import { afterEach, describe, expect, it, vi } from "vitest";
import { holdPositionAtStart, setNowPlaying, setTelsizDisplay } from "@/lib/media-session";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("araç teybi ekranı", () => {
  it("mandal açıkken şarkı adı yerine telsiz yazar, kapanınca çalan şarkıya döner", () => {
    class Meta {
      constructor(public init: Record<string, unknown>) {}
    }
    vi.stubGlobal("MediaMetadata", Meta);
    const session = { metadata: null as Meta | null };
    vi.stubGlobal("navigator", { mediaSession: session });
    setNowPlaying("Şarkı 1");
    expect(session.metadata?.init).toEqual({ title: "Şarkı 1" });
    setTelsizDisplay({ title: "MANDAL AÇIK · Kaptan", artist: "CH 0600 · Genel Servis" });
    expect(session.metadata?.init["title"]).toBe("MANDAL AÇIK · Kaptan");
    // Konuşma sürerken parça değişse de ekranda telsiz kalır.
    setNowPlaying("Şarkı 2");
    expect(session.metadata?.init["title"]).toBe("MANDAL AÇIK · Kaptan");
    setTelsizDisplay(null);
    expect(session.metadata?.init).toEqual({ title: "Şarkı 2" });
    setNowPlaying(null);
  });
  it("konumu sürekli 0. saniyede tutar, bırakınca gerçek konumu geri yazar", () => {
    vi.useFakeTimers();
    const setPositionState = vi.fn();
    vi.stubGlobal("navigator", { mediaSession: { metadata: null, setPositionState } });
    const release = holdPositionAtStart(() => ({ duration: 200, position: 42 }));
    vi.advanceTimersByTime(3000);
    expect(setPositionState).toHaveBeenCalledTimes(4);
    setPositionState.mock.calls.forEach(([state]) => expect(state.position).toBe(0));
    release();
    expect(setPositionState).toHaveBeenLastCalledWith({
      duration: 200,
      playbackRate: 1,
      position: 42,
    });
    vi.advanceTimersByTime(3000);
    expect(setPositionState).toHaveBeenCalledTimes(5);
  });
});
