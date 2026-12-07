import { describe, expect, it, vi, afterEach } from "vitest";
import { canReceiveTelsiz, openTelsizMicrophone, telsizCue } from "@/lib/telsiz";

afterEach(() => vi.unstubAllGlobals());

function audioGraph() {
  const oscillators: Array<{ frequency: { value: number }; start: ReturnType<typeof vi.fn> }> = [];
  const filters: Array<{ type: string; frequency: { value: number } }> = [];
  const node = () => {
    const n = {
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      frequency: { value: 0 },
      Q: { value: 0 },
      type: "",
      onended: null,
      gain: { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
    };
    n.connect.mockImplementation((other: unknown) => other);
    return n;
  };
  const source = node();
  const noise = node();
  const ctx = {
    currentTime: 10,
    sampleRate: 48000,
    createMediaStreamSource: vi.fn(() => source),
    createOscillator: vi.fn(() => {
      const n = node();
      oscillators.push(n);
      return n;
    }),
    createBiquadFilter: vi.fn(() => {
      const n = node();
      filters.push(n);
      return n;
    }),
    createGain: vi.fn(node),
    createBuffer: vi.fn((_channels: number, frames: number) => ({
      getChannelData: () => new Float32Array(frames),
    })),
    createBufferSource: vi.fn(() => noise),
  };
  return { ctx: ctx as unknown as AudioContext, source, noise, oscillators, filters };
}

describe("çift taraflı telsiz", () => {
  it("kapanışta dı-lı-lı üç tonu ve ardından hışırtıyı çalar", () => {
    const { ctx, oscillators, noise } = audioGraph();
    telsizCue(ctx, {} as AudioNode, true);
    expect(oscillators.map((o) => o.frequency.value)).toEqual([1000, 1200, 1000]);
    expect(oscillators.map((o) => o.start.mock.calls[0]?.[0])).toEqual([10, 10.085, 10.17]);
    expect(noise.start).toHaveBeenCalledWith(10.27);
  });

  it("açılışta hışırtı çalar, kapanış bipini çalmaz", () => {
    const { ctx, oscillators, noise } = audioGraph();
    telsizCue(ctx, {} as AudioNode);
    expect(oscillators).toHaveLength(0);
    expect(noise.start).toHaveBeenCalledWith(10);
    expect(noise.stop).toHaveBeenCalledWith(10.17);
  });

  it("mikrofon izni beklerken bırakılırsa geç gelen mikrofonu kapatır", async () => {
    const stop = vi.fn();
    let grant!: (stream: MediaStream) => void;
    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: () =>
          new Promise<MediaStream>((resolve) => {
            grant = resolve;
          }),
      },
    });
    const { ctx, source } = audioGraph();
    const controller = new AbortController();
    const result = openTelsizMicrophone(ctx, {} as AudioNode, controller.signal);
    controller.abort();
    grant({ getTracks: () => [{ stop }] } as unknown as MediaStream);
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(source.connect).not.toHaveBeenCalled();
  });

  it("bas-konuş bırakılınca mikrofon kapanır ve telsiz filtresi ayrılır", async () => {
    const stop = vi.fn();
    vi.stubGlobal("navigator", {
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] }) },
    });
    const { ctx, source, filters } = audioGraph();
    const controller = new AbortController();
    await openTelsizMicrophone(ctx, {} as AudioNode, controller.signal);
    expect(filters.map((f) => [f.type, f.frequency.value])).toEqual([
      ["highpass", 300],
      ["lowpass", 3400],
    ]);
    controller.abort();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(source.disconnect).toHaveBeenCalledTimes(1);
  });

  it("bağlı yolcu boş hatta konuşur; bağlantısız ve meşgul çağrılar alınmaz", () => {
    expect(canReceiveTelsiz(true, false, false)).toBe(true);
    expect(canReceiveTelsiz(false, false, false)).toBe(false);
    expect(canReceiveTelsiz(true, true, false)).toBe(false);
    expect(canReceiveTelsiz(true, false, true)).toBe(false);
  });
});
