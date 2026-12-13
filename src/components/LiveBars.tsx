import { useEffect, useRef } from "react";

const BARS = [0.5, 0.9, 0.35, 0.75, 1, 0.45, 0.8, 0.3, 0.95, 0.6, 0.4, 0.85, 0.55, 1, 0.35, 0.7];

/**
 * Ses çubukları. `analyser` verilirse yayındaki gerçek sesi çizer (ses yoksa çubuklar yatar);
 * verilmezse eski hazır animasyon oynar.
 */
export default function LiveBars({
  playing,
  analyser = null,
}: {
  playing: boolean;
  analyser?: AnalyserNode | null;
}) {
  const bars = useRef<Array<HTMLSpanElement | null>>([]);
  const real = playing && analyser !== null;

  useEffect(() => {
    if (!real || !analyser) return;
    const data = new Uint8Array(analyser.frequencyBinCount);
    // Konuşma ve müziğin duyulan kısmı alt frekanslardadır; üst yarı çizilmez.
    const usable = Math.max(BARS.length, Math.floor(data.length * 0.6));
    const size = Math.max(1, Math.floor(usable / BARS.length));
    let frame = 0;
    const draw = () => {
      analyser.getByteFrequencyData(data);
      bars.current.forEach((bar, index) => {
        if (!bar) return;
        let sum = 0;
        for (let i = 0; i < size; i += 1) sum += data[index * size + i] ?? 0;
        const level = Math.min(1, sum / size / 200);
        bar.style.height = `${Math.max(8, level * 100)}%`;
      });
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [real, analyser]);

  return (
    <div
      className="radio-eq mx-auto mt-4 flex h-10 w-48 items-end justify-center gap-1"
      aria-hidden="true"
    >
      {BARS.map((height, index) => (
        <span
          key={index}
          ref={(node) => {
            bars.current[index] = node;
          }}
          className={`w-1.5 rounded-full ${playing && !real ? "eq-bar" : ""}`}
          style={{
            height: `${playing ? (real ? 8 : height * 100) : 12}%`,
            background: playing ? "var(--station)" : "var(--border)",
            transition: real ? "height 60ms linear" : undefined,
            animationDelay: `${(index % 5) * -0.17}s`,
            animationDuration: `${0.7 + (index % 4) * 0.12}s`,
          }}
        />
      ))}
    </div>
  );
}
