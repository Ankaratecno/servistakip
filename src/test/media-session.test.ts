import { afterEach, describe, expect, it, vi } from "vitest";
import {
  holdPositionAtStart,
  IDLE_SCREEN,
  setNowPlaying,
  setPlaybackState,
  setTelsizDisplay,
  startSilentCarrier,
} from "@/lib/media-session";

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
  it("sessiz taşıyıcı kilit ekranı kartını sabit tutar, bırakınca durur", async () => {
    class Meta {
      constructor(public init: Record<string, unknown>) {}
    }
    vi.stubGlobal("MediaMetadata", Meta);
    const session = { metadata: null as Meta | null, playbackState: "none" };
    vi.stubGlobal("navigator", { mediaSession: session });
    const players: FakeAudio[] = [];
    class FakeAudio extends EventTarget {
      loop = false;
      paused = true;
      plays = 0;
      constructor(public src: string) {
        super();
        players.push(this);
      }
      setAttribute() {}
      play() {
        this.plays += 1;
        this.paused = false;
        return Promise.resolve();
      }
      pause() {
        this.paused = true;
      }
    }
    vi.stubGlobal("Audio", FakeAudio);
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:sessiz");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const release = startSilentCarrier();
    const second = startSilentCarrier();
    await Promise.resolve();
    expect(players).toHaveLength(1);
    const el = players[0]!;
    expect(el.loop).toBe(true);
    expect(el.plays).toBe(1);
    expect(session.metadata?.init).toEqual(IDLE_SCREEN);
    // Şarkı dursa da kart "çalıyor" kalır ki kaydırılıp silinemesin.
    setPlaybackState(false);
    expect(session.playbackState).toBe("playing");
    // Sistem sesi duraklatırsa taşıyıcı yeniden başlar.
    el.paused = true;
    el.dispatchEvent(new Event("pause"));
    expect(el.plays).toBe(2);
    // Çalan şarkı varken kartta şarkı adı görünür.
    setNowPlaying("Şarkı 1");
    expect(session.metadata?.init).toEqual({ title: "Şarkı 1" });
    setNowPlaying(null);
    second();
    expect(el.paused).toBe(false);
    release();
    expect(el.paused).toBe(true);
    expect(session.metadata).toBeNull();
    setPlaybackState(false);
    expect(session.playbackState).toBe("paused");
    create.mockRestore();
    revoke.mockRestore();
  });
});
