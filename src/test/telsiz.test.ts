import { describe, expect, it, vi, afterEach } from "vitest";
import {
  canReceiveTelsiz,
  ingestMicLevel,
  initialSilenceState,
  openTelsizMicrophone,
  telsizCue,
} from "@/lib/telsiz";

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
      gain: {
        value: 0,
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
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
    createWaveShaper: vi.fn(node),
    createDynamicsCompressor: vi.fn(() => ({
      ...node(),
      threshold: { value: 0 },
      ratio: { value: 0 },
    })),
  };
  return { ctx: ctx as unknown as AudioContext, source, noise, oscillators, filters };
}

describe("çift taraflı telsiz", () => {
  it("kapanışta dı-lı-lı üç tonu, ardından hışırtı ve bırakma çıtlaması çalar", () => {
    const { ctx, oscillators, noise } = audioGraph();
    telsizCue(ctx, {} as AudioNode, true);
    expect(oscillators.map((o) => o.frequency.value)).toEqual([1000, 1200, 1000]);
    const starts = oscillators.map((o) => o.start.mock.calls[0]?.[0] as number);
    expect(starts.map((x) => +x.toFixed(3))).toEqual([10, 10.08, 10.16]);
    const noiseStarts = noise.start.mock.calls.map((c) => +(c[0] as number).toFixed(3));
    expect(noiseStarts).toEqual([10.26, 10.44]);
  });

  it("açılışta mandal çıtlaması ve 80 ms hışırtı çalar, kapanış bipini çalmaz", () => {
    const { ctx, oscillators, noise } = audioGraph();
    telsizCue(ctx, {} as AudioNode);
    expect(oscillators).toHaveLength(0);
    const noiseStarts = noise.start.mock.calls.map((c) => +(c[0] as number).toFixed(3));
    expect(noiseStarts).toEqual([10, 10.01]);
    expect(+(noise.stop.mock.calls[1]?.[0] as number).toFixed(3)).toBe(10.09);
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
    const { ctx, source, filters, noise } = audioGraph();
    const controller = new AbortController();
    await openTelsizMicrophone(ctx, {} as AudioNode, controller.signal);
    expect(filters.map((f) => [f.type, f.frequency.value])).toEqual([
      ["highpass", 450],
      ["lowpass", 2700],
      ["bandpass", 2200],
    ]);
    controller.abort();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(source.disconnect).toHaveBeenCalledTimes(1);
    expect(noise.stop).toHaveBeenCalled();
  });

  it("bağlı yolcu boş hatta konuşur; bağlantısız ve meşgul çağrılar alınmaz", () => {
    expect(canReceiveTelsiz(true, false, false)).toBe(true);
    expect(canReceiveTelsiz(false, false, false)).toBe(false);
    expect(canReceiveTelsiz(true, true, false)).toBe(false);
    expect(canReceiveTelsiz(true, false, true)).toBe(false);
  });
});

describe("telsizde konuşan rozeti", () => {
  it("hat boşken rozet plakada kalır", async () => {
    const { speakerBadge } = await import("@/lib/telsiz");
    expect(speakerBadge(null)).toBeNull();
    expect(speakerBadge({ who: null })).toBeNull();
  });

  it("şoför konuşurken şoförü yazar", async () => {
    const { speakerBadge } = await import("@/lib/telsiz");
    expect(speakerBadge({ who: "driver" })).toEqual({ title: "Şoför konuşuyor", detail: null });
  });

  it("yolcu konuşurken adını ve durağını yazar", async () => {
    const { speakerBadge } = await import("@/lib/telsiz");
    expect(speakerBadge({ who: "rider", name: "Ali", stop: "30 Ağustos" })).toEqual({
      title: "Ali konuşuyor",
      detail: "30 Ağustos durağı",
    });
  });

  it("adı yoksa yolcu der, durağı yine yazar", async () => {
    const { speakerBadge } = await import("@/lib/telsiz");
    expect(speakerBadge({ who: "rider", name: " ", stop: "Kızılay" })).toEqual({
      title: "Yolcu konuşuyor",
      detail: "Kızılay durağı",
    });
  });
});

describe("sessizlikte kendiliğinden kapanma", () => {
  it("konuşmadan sonra 4 saniye sessizlik olunca mandalı kapatır", () => {
    const state = initialSilenceState();
    expect(ingestMicLevel(state, 0.2, 0)).toBe(false);
    expect(ingestMicLevel(state, 0.003, 1000)).toBe(false);
    expect(ingestMicLevel(state, 0.003, 4900)).toBe(false);
    expect(ingestMicLevel(state, 0.003, 5000)).toBe(true);
  });
  it("hiç konuşulmadıysa sessizlik mandalı kapatmaz (30 sn sigortası kalır)", () => {
    const state = initialSilenceState();
    for (let t = 0; t <= 20000; t += 100) expect(ingestMicLevel(state, 0.003, t)).toBe(false);
  });
  it("sessizlik dolmadan yeniden konuşulursa süre baştan başlar", () => {
    const state = initialSilenceState();
    ingestMicLevel(state, 0.2, 0);
    ingestMicLevel(state, 0.003, 500);
    expect(ingestMicLevel(state, 0.2, 3500)).toBe(false);
    expect(ingestMicLevel(state, 0.003, 4000)).toBe(false);
    expect(ingestMicLevel(state, 0.003, 7900)).toBe(false);
    expect(ingestMicLevel(state, 0.003, 8000)).toBe(true);
  });
});
