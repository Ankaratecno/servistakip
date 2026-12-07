/** Shared procedural radio cues; no recorded files or remote audio dependency. */
export const ROGER_TONES = [1000, 1200, 1000] as const;
export const TELSIZ_MAX_MS = 30_000;
export const TELSIZ_CLOSE_MS = 420;

export function telsizCue(ctx: AudioContext, output: AudioNode, closing = false) {
  const start = ctx.currentTime;
  if (closing) {
    ROGER_TONES.forEach((frequency, i) => {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = start + i * 0.085;
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.13, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
      oscillator.connect(gain).connect(output);
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
      };
      oscillator.start(t);
      oscillator.stop(t + 0.08);
    });
  }
  const duration = closing ? 0.12 : 0.17;
  const t = start + (closing ? 0.27 : 0);
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration), ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = 1800;
  band.Q.value = 0.9;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.16, t + 0.025);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  source.connect(band).connect(gain).connect(output);
  source.onended = () => {
    source.disconnect();
    band.disconnect();
    gain.disconnect();
  };
  source.start(t);
  source.stop(t + duration);
}

/** Release while the permission prompt is open must never leave a live microphone. */
export async function openTelsizMicrophone(
  ctx: AudioContext,
  output: AudioNode,
  signal: AbortSignal,
): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  if (signal.aborted) {
    stream.getTracks().forEach((track) => track.stop());
    throw new DOMException("Konuşma iptal edildi", "AbortError");
  }
  const nodes: AudioNode[] = [];
  const stop = () => {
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
    low.frequency.value = 300;
    const high = ctx.createBiquadFilter();
    nodes.push(high);
    high.type = "lowpass";
    high.frequency.value = 3400;
    const gain = ctx.createGain();
    nodes.push(gain);
    gain.gain.value = 1.2;
    source.connect(low).connect(high).connect(gain).connect(output);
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
