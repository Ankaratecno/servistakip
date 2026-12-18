import type { CSSProperties, ReactNode } from "react";
import { Music, Pause, Play, Volume2 } from "lucide-react";
import LiveBars from "@/components/LiveBars";
import { RequestDisplay } from "@/components/RequestDisplay";
import { MUSIC_STATIONS, OPENING_STATION, stationOf } from "@/lib/stations";
import type { RadioStatePayload } from "@/lib/radio";
import { DRIVER_CODE } from "@/lib/telsiz-codes";

interface PassengerRadioProps {
  radio: RadioStatePayload | null;
  /** Şoför şu an müzik yayınlıyor mu? */
  live: boolean;
  /** Yolcu sesi açtı mı? */
  on: boolean;
  /** Ses akışı yolcuya ulaştı mı? */
  streamOk: boolean;
  /** Yolcu sesi en az bir kez açtı mı? */
  touched: boolean;
  volume: number;
  onToggle: () => void;
  onVolume: (value: number) => void;
  onSong: (file: File | null) => void;
  songPct: number | null;
  songMsg: string | null;
  /** Alt bölüm: telsiz. */
  children: ReactNode;
  driver?: boolean;
  sideControl?: ReactNode;
  headerControls?: ReactNode;
  playbackControls?: ReactNode;
  /** Ses durumunun altında görünen kısa not (şoför ekranında dinleyen sayısı). */
  playNote?: ReactNode;
  /** Telsiz kanalındayken müzik düğmelerinin yerine gelen bölüm. */
  talkControls?: ReactNode;
  /** Telsiz kanalındayken görünen kanal satırı; verilmezse genel kanal yazar. */
  channelLabel?: string;
  /** Yayındaki sesi ölçen düğüm; varsa çubuklar gerçek sesi çizer. */
  analyser?: AnalyserNode | null;
  /** Çubuklar oynasın mı; verilmezse müzik çalarken oynar. */
  barsOn?: boolean;
}

const BAND_MIN = 88;
const BAND_MAX = 108;

function bandPosition(callSign: string): number {
  const frequency = Number.parseFloat(callSign);
  if (!Number.isFinite(frequency)) return 50;
  return ((frequency - BAND_MIN) / (BAND_MAX - BAND_MIN)) * 100;
}

/** Tek ekranlık radyo: frekans bandı, çalan parça, ses düğmesi; altında telsiz. */
export default function PassengerRadio({
  radio,
  live,
  on,
  streamOk,
  touched,
  volume,
  onToggle,
  onVolume,
  onSong,
  songPct,
  songMsg,
  children,
  driver = false,
  sideControl,
  headerControls,
  playbackControls,
  playNote,
  talkControls,
  channelLabel,
  analyser = null,
  barsOn,
}: PassengerRadioProps) {
  const station = stationOf(radio ? radio.station : OPENING_STATION);
  // Telsiz kanalı canlı konuşmadır: şarkı isteği, oynat/duraklat, ses ve parça düğmeleri yoktur.
  const talk = station.talkOnly;
  const playing = live && on;
  const invite = live && !touched;
  const statusText = !live
    ? "Yayın yok"
    : !on
      ? "Yayın var"
      : streamOk
        ? "Canlı yayın"
        : "Ses bağlanıyor…";

  return (
    <div
      className="radio-screen flex h-full min-h-0 flex-col overflow-hidden bg-background"
      style={{ "--station": station.accent } as CSSProperties}
    >
      <section
        aria-label="Servis radyosu"
        className="radio-main flex min-h-0 flex-1 flex-col justify-between gap-3 px-5 pb-4 pt-[max(1.25rem,env(safe-area-inset-top))]"
        style={{
          background:
            "radial-gradient(130% 75% at 50% 0%, color-mix(in oklab, var(--station) 26%, transparent), transparent 72%)",
        }}
      >
        <div>
          <div
            role="status"
            className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground"
          >
            {live ? (
              <span className="live-dot" />
            ) : (
              <span className="h-2 w-2 rounded-full bg-muted-foreground/50" />
            )}
            <span className={live ? "text-live" : ""}>{statusText}</span>
          </div>

          {headerControls}
          {/* Frekans bandı: iki istasyon, ibre yayındaki istasyonda durur. */}
          <div className="radio-band relative mt-4 h-16" aria-hidden="true">
            <div
              className="absolute inset-x-0 top-5 h-4 opacity-60"
              style={{
                background:
                  "repeating-linear-gradient(90deg, var(--muted-foreground) 0 1px, transparent 1px 9px)",
              }}
            />
            <div className="absolute inset-x-0 top-9 h-px bg-border" />
            {MUSIC_STATIONS.map((item) => {
              const active = live && item.id === station.id;
              return (
                <div
                  key={item.id}
                  className="absolute top-0 flex -translate-x-1/2 flex-col items-center"
                  style={{ left: `${bandPosition(item.callSign)}%` }}
                >
                  <span
                    className={`text-[11px] font-bold tabular-nums ${active ? "text-foreground" : "text-muted-foreground"}`}
                  >
                    {item.callSign}
                  </span>
                  <span
                    className="mt-1 h-5 w-0.5 rounded-full"
                    style={{ background: active ? item.accent : "var(--muted-foreground)" }}
                  />
                  <span
                    className={`mt-2.5 whitespace-nowrap text-[10px] font-semibold uppercase tracking-wider ${active ? "text-foreground" : "text-muted-foreground/70"}`}
                  >
                    {item.short}
                  </span>
                </div>
              );
            })}
            <div
              className={`absolute top-3 h-8 w-1 -translate-x-1/2 rounded-full transition-[left,opacity] duration-700 ease-out ${live ? "opacity-100" : "opacity-30"}`}
              style={{
                left: `${bandPosition(station.callSign)}%`,
                background: "var(--station)",
                boxShadow: live ? "0 0 14px var(--station)" : "none",
              }}
            />
          </div>
        </div>

        <div className="min-w-0 text-center">
          <div
            className="radio-title truncate text-4xl font-black leading-none tracking-tight"
            style={{ color: live ? "var(--station)" : "var(--muted-foreground)" }}
          >
            {station.name}
          </div>
          <div className="mt-1.5 text-sm font-semibold tabular-nums text-muted-foreground">
            {talk ? (channelLabel ?? `CH ${DRIVER_CODE} · GENEL SERVİS`) : `${station.callSign} FM`}
          </div>

          <LiveBars playing={barsOn ?? playing} analyser={analyser} />

          <div className="mt-3 min-w-0">
            {talk ? null : live ? (
              <>
                <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                  Şimdi çalıyor
                </div>
                <RequestDisplay title={radio?.title ?? null} rider={radio?.rider ?? null} />
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                {driver
                  ? "Müzik seçip yayını başlatın."
                  : "Şoför yayına başlayınca müzik burada çalar."}
              </p>
            )}
          </div>
        </div>

        <div>
          {talk ? (
            (talkControls ??
            (!on && (
              <button
                type="button"
                onClick={onToggle}
                className="mx-auto block min-h-10 rounded-full border border-border px-4 text-xs font-bold text-foreground"
              >
                Telsiz sesini aç
              </button>
            )))
          ) : (
            <>
              <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
                {sideControl ?? (
                  <label className="flex cursor-pointer flex-col items-center gap-1 justify-self-start text-[11px] font-semibold text-muted-foreground">
                    <span className="flex h-12 w-12 items-center justify-center rounded-full border border-border bg-secondary/70 text-foreground">
                      <Music className="h-5 w-5" aria-hidden="true" />
                    </span>
                    Şarkı iste
                    <input
                      type="file"
                      accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.flac,.opus"
                      className="sr-only"
                      onChange={(event) => {
                        onSong(event.target.files?.[0] ?? null);
                        event.target.value = "";
                      }}
                    />
                  </label>
                )}

                <button
                  type="button"
                  onClick={onToggle}
                  aria-pressed={on}
                  aria-label={on ? "Sesi kapat" : "Sesi aç"}
                  className={`radio-play flex h-[4.5rem] w-[4.5rem] items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[0_10px_30px_oklch(0_0_0/0.5)] transition active:scale-95 ${
                    invite ? "animate-pulse ring-4 ring-primary/40" : ""
                  }`}
                >
                  {on ? (
                    <Pause className="h-8 w-8" fill="currentColor" aria-hidden="true" />
                  ) : (
                    <Play className="ml-1 h-8 w-8" fill="currentColor" aria-hidden="true" />
                  )}
                </button>

                <span className="justify-self-end text-right text-[11px] font-semibold leading-tight text-muted-foreground">
                  {invite ? "Dokun, dinle" : on ? "Ses açık" : "Ses kapalı"}
                  {playNote ? <span className="block">{playNote}</span> : null}
                </span>
              </div>

              <div
                className="mt-3 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3"
                onTouchStart={(event) => event.stopPropagation()}
              >
                <Volume2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={volume}
                  onChange={(event) => onVolume(Number(event.target.value))}
                  className="h-6 w-full accent-primary"
                  aria-label="Radyo ses seviyesi"
                />
                <span className="w-9 text-right text-xs font-semibold tabular-nums text-muted-foreground">
                  %{Math.round(volume * 100)}
                </span>
              </div>

              {playbackControls}
            </>
          )}
          {songPct !== null ? (
            <div className="mt-2" role="status">
              <div className="h-1 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-primary transition-all"
                  style={{ width: `${songPct}%` }}
                />
              </div>
              <div className="mt-1 text-center text-[11px] text-muted-foreground">
                Şarkı gönderiliyor · %{songPct}
              </div>
            </div>
          ) : songMsg ? (
            <p role="status" className="mt-2 text-center text-xs text-primary">
              {songMsg}
            </p>
          ) : null}
        </div>
      </section>

      <section
        aria-label="Telsiz"
        className="radio-telsiz shrink-0 rounded-t-[2rem] border-t border-border bg-card"
        onTouchStart={(event) => event.stopPropagation()}
      >
        {children}
      </section>
    </div>
  );
}
