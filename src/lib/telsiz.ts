/** Shared procedural Aselsan-style radio cues; no recorded files or remote audio dependency. */
export const ROGER_TONES = [1000, 1200, 1000] as const;
export const TELSIZ_MAX_MS = 30_000;
export const TELSIZ_CLOSE_MS = 420;
/** Konuşma bittikten sonra bu kadar sessizlik olursa mandal kendiliğinden kapanır. */
export const TELSIZ_SILENCE_MS = 4000;
const SPEECH_MIN_RMS = 0.02;

export interface SilenceState {
  spoke: boolean;
  quietSince: number | null;
  /** Ortam gürültüsü tabanı: motor/yol sesi konuşma sayılmasın. */
  floor: number;
}
export const initialSilenceState = (): SilenceState => ({
  spoke: false,
  quietSince: null,
  floor: 0.008,
});

/**
 * Mikrofon seviyesini (RMS) işler; konuşma yapıldıktan sonra TELSIZ_SILENCE_MS boyunca
 * sessizlik sürdüyse true döner (mandal kapatılmalı). Hiç konuşulmadıysa kapatmaz.
 */
export function ingestMicLevel(state: SilenceState, rms: number, now: number): boolean {
  if (!Number.isFinite(rms)) return false;
  state.floor = Math.min(rms, state.floor * 1.01);
  if (rms >= Math.max(SPEECH_MIN_RMS, state.floor * 2.5)) {
    state.spoke = true;
    state.quietSince = null;
    return false;
  }
  if (!state.spoke) return false;
  state.quietSince ??= now;
  return now - state.quietSince >= TELSIZ_SILENCE_MS;
}

export const ASELSAN_TONE_GAP = 0.08;
export const ASELSAN_SQUELCH_OPEN = 0.08;
export const ASELSAN_SQUELCH_TAIL = 0.18;

/** Short decaying noise impulse: the tok mechanical PTT click. */
function pttClick(ctx: AudioContext, output: AudioNode, t: number) {
  const length = Math.ceil(ctx.sampleRate * 0.012);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length / 5));
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const low = ctx.createBiquadFilter();
  low.type = "lowpass";
  low.frequency.value = 1400;
  const gain = ctx.createGain();
  gain.gain.value = 0.9;
  source.connect(low).connect(gain).connect(output);
  source.onended = () => {
    source.disconnect();
    low.disconnect();
    gain.disconnect();
  };
  source.start(t);
  source.stop(t + 0.012);
}

/** Hard-edged analog squelch burst, cut sharply like a police handheld. */
function squelch(ctx: AudioContext, output: AudioNode, t: number, duration: number, level: number) {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration), ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    const crackle = Math.random() < 0.006 ? (Math.random() * 2 - 1) * 2.5 : 0;
    samples[i] = Math.max(-1, Math.min(1, (Math.random() * 2 - 1) * 0.85 + crackle));
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = 2000;
  band.Q.value = 0.6;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(level, t + 0.004);
  gain.gain.setValueAtTime(level, t + duration - 0.006);
  gain.gain.linearRampToValueAtTime(0.0001, t + duration);
  source.connect(band).connect(gain).connect(output);
  source.onended = () => {
    source.disconnect();
    band.disconnect();
    gain.disconnect();
  };
  source.start(t);
  source.stop(t + duration);
}

/**
 * Aselsan / police style cues.
 * Open: tok PTT click + 80 ms hard squelch burst.
 * Close: crisp three-tone "dı-lı-lı" roger, short squelch tail cut hard, release click.
 */
export function telsizCue(ctx: AudioContext, output: AudioNode, closing = false) {
  const start = ctx.currentTime;
  if (!closing) {
    pttClick(ctx, output, start);
    squelch(ctx, output, start + 0.01, ASELSAN_SQUELCH_OPEN, 0.26);
    return;
  }
  ROGER_TONES.forEach((frequency, i) => {
    const oscillator = ctx.createOscillator();
    const tone = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    const t = start + i * ASELSAN_TONE_GAP;
    oscillator.type = "square";
    oscillator.frequency.value = frequency;
    tone.type = "lowpass";
    tone.frequency.value = 2600;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.09, t + 0.004);
    gain.gain.setValueAtTime(0.09, t + 0.066);
    gain.gain.linearRampToValueAtTime(0.0001, t + 0.072);
    oscillator.connect(tone).connect(gain).connect(output);
    oscillator.onended = () => {
      oscillator.disconnect();
      tone.disconnect();
      gain.disconnect();
    };
    oscillator.start(t);
    oscillator.stop(t + 0.075);
  });
  const tail = start + ROGER_TONES.length * ASELSAN_TONE_GAP + 0.02;
  squelch(ctx, output, tail, ASELSAN_SQUELCH_TAIL, 0.3);
  pttClick(ctx, output, tail + ASELSAN_SQUELCH_TAIL);
}

/** Release while the permission prompt is open must never leave a live microphone. */
export async function openTelsizMicrophone(
  ctx: AudioContext,
  output: AudioNode,
  signal: AbortSignal,
  /** Verilirse konuşma bandındaki mikrofon seviyesi (RMS) saniyede 10 kez bildirilir. */
  onLevel?: (rms: number) => void,
): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  if (signal.aborted) {
    stream.getTracks().forEach((track) => track.stop());
    throw new DOMException("Konuşma iptal edildi", "AbortError");
  }
  const nodes: AudioNode[] = [];
  let levelTimer: ReturnType<typeof setInterval> | null = null;
  const stop = () => {
    if (levelTimer) clearInterval(levelTimer);
    levelTimer = null;
    stream.getTracks().forEach((track) => track.stop());
    nodes.forEach((node) => node.disconnect());
    signal.removeEventListener("abort", stop);
  };
  try {
    const source = ctx.createMediaStreamSource(stream);
    nodes.push(source);
    const low = ctx.createBiquadFilter();
    nodes.push(low);
    low.type = "highpass";
    low.frequency.value = 450;
    const high = ctx.createBiquadFilter();
    nodes.push(high);
    high.type = "lowpass";
    high.frequency.value = 2700;
    // Overdriven narrow-band voice like a handheld speaker.
    const drive = ctx.createWaveShaper();
    nodes.push(drive);
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * 3.5);
    }
    drive.curve = curve;
    const comp = ctx.createDynamicsCompressor();
    nodes.push(comp);
    comp.threshold.value = -28;
    comp.ratio.value = 8;
    const gain = ctx.createGain();
    nodes.push(gain);
    gain.gain.value = 1.4;
    source.connect(low).connect(high).connect(drive).connect(comp).connect(gain).connect(output);
    if (onLevel) {
      const meter = ctx.createAnalyser();
      nodes.push(meter);
      meter.fftSize = 1024;
      high.connect(meter);
      const samples = new Float32Array(meter.fftSize);
      levelTimer = setInterval(() => {
        meter.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const v of samples) sum += v * v;
        onLevel(Math.sqrt(sum / samples.length));
      }, 100);
    }
    // Constant low carrier hiss under the voice while the channel is open.
    const bed = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = bed.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const hiss = ctx.createBufferSource();
    hiss.buffer = bed;
    hiss.loop = true;
    const hissBand = ctx.createBiquadFilter();
    hissBand.type = "bandpass";
    hissBand.frequency.value = 2200;
    hissBand.Q.value = 0.7;
    const hissGain = ctx.createGain();
    hissGain.gain.value = 0.03;
    hiss.connect(hissBand).connect(hissGain).connect(output);
    hiss.start();
    nodes.push(hissBand, hissGain);
    const stopHiss = () => {
      try {
        hiss.stop();
      } catch {
        /* already stopped */
      }
      hiss.disconnect();
    };
    signal.addEventListener("abort", stopHiss, { once: true });
    signal.addEventListener("abort", stop, { once: true });
    return stop;
  } catch (error) {
    stop();
    throw error;
  }
}

export function canReceiveTelsiz(connected: boolean, transmitting: boolean, receiving: boolean) {
  return connected && !transmitting && !receiving;
}

/** Şoförün herkese duyurduğu "şu an telsizde kim konuşuyor" bilgisi; who null ise hat boş. */
export interface TelsizSpeakerPayload {
  type: "telsiz-speaker";
  who: "driver" | "rider" | null;
  name?: string;
  stop?: string;
  ts: number;
}

/** Haritadaki plaka rozetinin konuşma sırasında göstereceği iki satır. */
export function speakerBadge(
  speaker: Pick<TelsizSpeakerPayload, "who" | "name" | "stop"> | null,
): { title: string; detail: string | null } | null {
  if (!speaker?.who) return null;
  if (speaker.who === "driver") return { title: "Şoför konuşuyor", detail: null };
  const name = speaker.name?.trim() || "Yolcu";
  const stop = speaker.stop?.trim();
  return { title: `${name} konuşuyor`, detail: stop ? `${stop} durağı` : null };
}
