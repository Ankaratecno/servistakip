import { useEffect, useRef, useState } from "react";
import { Bell, BellRing, Check, ChevronUp, X } from "lucide-react";
import type { PassengerPushState } from "@/components/PassengerPush";
import { serviceProgress } from "@/lib/passenger-summary";

interface SheetStop {
  id: string;
  name: string;
}

interface PassengerSheetProps {
  /** Güzergâhtaki tüm duraklar, sırasıyla. */
  stops: SheetStop[];
  passedIds: ReadonlySet<string>;
  selectedStopId: string | null;
  onSelectStop: (id: string) => void;
  /** Seçili durağa kalan süre; hesaplanamadıysa null. */
  eta: { minutes: number | string; secs: number | string } | null;
  /** Seçili durağa tahmini varış saati ("07:08"); süre yoksa null. */
  arrival: string | null;
  /** Durak kimliğine göre kısa süre yazısı. */
  stopEtaText: Record<string, string>;
  /** Şoför yayında ve konumu geliyor mu? */
  live: boolean;
  /** Bağlantı kurulmaya çalışılıyor mu? */
  connecting: boolean;
  big: boolean;
  push: PassengerPushState;
  /** Servis 2 dakika içinde: kart kenarı nabız atar. */
  urgent: boolean;
  /** Kapalı kartın yüksekliği: harita düğmeleri bunun üstünde durur. */
  onPeekHeight: (px: number) => void;
}

/** Haritanın üstünde süzülen alt kart: yolcunun durağı, kalan süre, yoklama ve açılınca tüm duraklar. */
export default function PassengerSheet({
  stops,
  passedIds,
  selectedStopId,
  onSelectStop,
  eta,
  arrival,
  stopEtaText,
  live,
  connecting,
  big,
  push,
  urgent,
  onPeekHeight,
}: PassengerSheetProps) {
  const [open, setOpen] = useState(false);
  const peekRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<number | null>(null);
  const selected = stops.find((stop) => stop.id === selectedStopId) ?? null;
  const progress = serviceProgress(stops, passedIds, selectedStopId, live);

  useEffect(() => {
    const node = peekRef.current;
    if (!node) return;
    const report = () => onPeekHeight(node.offsetHeight + 16 + 22);
    report();
    const observer = new ResizeObserver(report);
    observer.observe(node);
    return () => observer.disconnect();
  }, [onPeekHeight]);

  const etaLine = !live
    ? connecting
      ? "Bağlanıyor…"
      : "Şoför yayında değil"
    : progress.passed
      ? "Durağınız geçildi"
      : !eta
        ? "Hesaplanıyor…"
        : null;

  return (
    <div className="absolute inset-x-2 bottom-2 z-[510] mx-auto flex max-w-xl flex-col items-center">
      {/* Çekmece kulpu: kartın dışında, üst kenarına yapışık sekme. */}
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        onTouchStart={(event) => {
          dragRef.current = event.touches[0]?.clientY ?? null;
        }}
        onTouchEnd={(event) => {
          const start = dragRef.current;
          dragRef.current = null;
          const end = event.changedTouches[0]?.clientY;
          if (start === null || end === undefined) return;
          if (start - end > 30) setOpen(true);
          else if (end - start > 30) setOpen(false);
        }}
        aria-expanded={open}
        aria-label={open ? "Durak listesini kapat" : "Tüm durakları göster"}
        className="-mb-px flex h-[22px] touch-none items-center justify-center gap-1.5 rounded-t-xl border border-b-0 border-border bg-card/85 px-4 text-muted-foreground backdrop-blur-md"
      >
        <span className="h-1 w-8 rounded-full bg-muted-foreground/60" />
        <ChevronUp
          className={`h-3.5 w-3.5 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>
      <section
        aria-label="Durağınız ve servis durumu"
        className={`map-sheet relative w-full overflow-hidden rounded-3xl border bg-card/85 backdrop-blur-md ${
          urgent ? "sheet-urgent" : "border-border shadow-[0_8px_30px_oklch(0_0_0/0.45)]"
        }`}
      >
        <div ref={peekRef} className="pt-2">
          {/* flex, grid değil: styles.css içindeki dar ekran `.map-sheet … .grid` kuralları şoför kartı içindir. */}
          <div className="flex items-center gap-2 px-3 pb-2">
            <div className="min-w-0 flex-1">
              {push.busy || push.notice ? (
                <div
                  role="status"
                  className={`truncate text-[10px] font-semibold leading-3 ${
                    push.notice?.error && !push.busy ? "text-destructive" : "text-muted-foreground"
                  }`}
                >
                  {push.busy ? "Kaydediliyor…" : push.notice?.text}
                </div>
              ) : (
                <div className="truncate text-[10px] font-semibold uppercase leading-3 tracking-wider text-muted-foreground">
                  Durağınız
                </div>
              )}
              <div
                className={`truncate font-bold leading-tight ${big ? "text-lg" : "text-[15px]"}`}
              >
                {selected?.name ?? "Durak seçilmedi"}
              </div>
              <div
                className="mt-0.5 flex min-w-0 items-center gap-1.5 whitespace-nowrap leading-5"
                aria-live="polite"
              >
                {etaLine ? (
                  <span
                    className={`min-w-0 truncate font-bold text-muted-foreground ${big ? "text-sm" : "text-xs"}`}
                  >
                    {etaLine}
                  </span>
                ) : (
                  <span className="shrink-0 font-bold text-primary">
                    <span className={`font-black ${big ? "text-xl" : "text-base"}`}>
                      {eta?.minutes}
                    </span>
                    <span className="text-[10px]"> dk </span>
                    <span className={`font-black ${big ? "text-xl" : "text-base"}`}>
                      {eta?.secs}
                    </span>
                    <span className="text-[10px]"> sn</span>
                  </span>
                )}
                {live && !etaLine && arrival ? (
                  <span
                    className="flex min-w-0 items-center gap-1 text-[11px] font-bold text-foreground"
                    aria-label={`Tahmini varış ${arrival}`}
                  >
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-live" />
                    <span className="truncate">Varış {arrival}</span>
                  </span>
                ) : live ? (
                  <span className="flex min-w-0 items-center gap-1 text-[10px] font-semibold text-live">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-live" />
                    <span className="truncate">Canlı yayın</span>
                  </span>
                ) : null}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <div className="grid gap-1">
                <button
                  type="button"
                  disabled={push.busy}
                  onClick={() => void push.run("coming")}
                  aria-pressed={push.attendance === "coming"}
                  className={`flex h-[30px] items-center gap-1 rounded-full border px-2.5 text-[11px] font-bold transition disabled:opacity-50 ${
                    push.attendance === "coming"
                      ? "border-live bg-live text-live-foreground"
                      : "border-live/50 bg-live/10 text-live hover:bg-live/20"
                  }`}
                >
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Servisteyim
                </button>
                <button
                  type="button"
                  disabled={push.busy}
                  onClick={() => void push.run("skip")}
                  aria-pressed={push.attendance === "skip"}
                  className={`flex h-[30px] items-center gap-1 rounded-full border px-2.5 text-[11px] font-bold transition disabled:opacity-50 ${
                    push.attendance === "skip"
                      ? "border-destructive bg-destructive text-destructive-foreground"
                      : "border-destructive/50 bg-destructive/10 text-destructive hover:bg-destructive/20"
                  }`}
                >
                  <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Gelmeyeceğim
                </button>
              </div>
              <button
                type="button"
                disabled={push.busy || !push.hasStop}
                onClick={() => void push.run(push.enabled ? "disable" : "enable")}
                aria-label={push.enabled ? "Bildirimleri kapat" : "Durağım için bildirimleri aç"}
                aria-pressed={push.enabled}
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition disabled:opacity-50 ${
                  push.enabled
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-secondary/70 text-foreground hover:bg-secondary"
                }`}
              >
                {push.enabled ? (
                  <BellRing className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Bell className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
        </div>

        {open && (
          <div className="max-h-[min(42dvh,calc(100cqh_-_12rem))] overflow-y-auto overscroll-contain border-t border-border px-4 py-3">
            {live && (
              <p className={`mb-2 truncate text-muted-foreground ${big ? "text-base" : "text-xs"}`}>
                <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-live align-middle" />
                {!etaLine && eta && arrival
                  ? `${Number(eta.minutes) > 0 ? `${eta.minutes} dk` : `${eta.secs} sn`} kaldı · Tahmini varış: ${arrival} · `
                  : ""}
                {progress.text}
              </p>
            )}
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Güzergâh · durağınızı değiştirmek için dokunun
            </div>
            <ol>
              {stops.map((stop, index) => {
                const passed = passedIds.has(stop.id);
                const mine = stop.id === selectedStopId;
                const last = index === stops.length - 1;
                return (
                  <li key={stop.id} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-3">
                    <div className="flex flex-col items-center">
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                          passed
                            ? "border-live bg-live text-live-foreground"
                            : mine
                              ? "border-primary bg-primary"
                              : "border-muted-foreground/60 bg-transparent"
                        }`}
                      >
                        {passed ? <Check className="h-3 w-3" aria-hidden="true" /> : null}
                      </span>
                      {!last && (
                        <span
                          className={`w-0.5 flex-1 ${passed ? "bg-live/60" : "bg-muted-foreground/30"}`}
                        />
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectStop(stop.id)}
                      aria-current={mine ? "true" : undefined}
                      className={`mb-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl px-3 py-2 text-left transition ${
                        mine ? "bg-primary/15 ring-1 ring-primary/50" : "hover:bg-secondary/60"
                      }`}
                    >
                      <span className="min-w-0">
                        <span
                          className={`block truncate text-sm font-semibold ${
                            passed ? "text-muted-foreground line-through" : ""
                          }`}
                        >
                          {stop.name}
                        </span>
                        <span className="block text-[11px] text-muted-foreground">
                          {passed ? "Geçildi" : mine ? "Sizin durağınız" : "Sırada"}
                        </span>
                      </span>
                      {!passed && stopEtaText[stop.id] ? (
                        <span
                          className={`shrink-0 text-sm font-bold ${mine ? "text-primary" : "text-foreground/80"}`}
                        >
                          {stopEtaText[stop.id]}
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        )}
      </section>
    </div>
  );
}
