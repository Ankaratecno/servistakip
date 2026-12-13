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
    const report = () => onPeekHeight(node.offsetHeight + 16);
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
    <section
      aria-label="Durağınız ve servis durumu"
      className={`map-sheet absolute inset-x-2 bottom-2 z-[510] mx-auto max-w-xl overflow-hidden rounded-3xl border bg-card/85 backdrop-blur-md ${
        urgent ? "sheet-urgent" : "border-border shadow-[0_8px_30px_oklch(0_0_0/0.45)]"
      }`}
    >
      <div ref={peekRef}>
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
          className="flex w-full touch-none items-center justify-center gap-1.5 pb-1 pt-1.5 text-muted-foreground"
        >
          <span className="h-1 w-9 rounded-full bg-muted-foreground/50" />
          <ChevronUp
            className={`h-3.5 w-3.5 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
        </button>

        <div className="px-3.5 pb-3">
          <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2.5">
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Durağınız
              </div>
              <div className={`truncate font-bold leading-tight ${big ? "text-2xl" : "text-base"}`}>
                {selected?.name ?? "Durak seçilmedi"}
              </div>
            </div>
            <div className="shrink-0 text-right" aria-live="polite">
              {etaLine ? (
                <div className={`font-bold text-muted-foreground ${big ? "text-lg" : "text-xs"}`}>
                  {etaLine}
                </div>
              ) : (
                <div className="flex items-baseline justify-end gap-1 text-primary">
                  <span className={`font-black leading-none ${big ? "text-5xl" : "text-3xl"}`}>
                    {eta?.minutes}
                  </span>
                  <span className={`font-bold ${big ? "text-lg" : "text-sm"}`}>dk</span>
                  <span className={`font-bold leading-none ${big ? "text-2xl" : "text-lg"}`}>
                    {eta?.secs}
                  </span>
                  <span className={`font-bold ${big ? "text-base" : "text-xs"}`}>sn</span>
                </div>
              )}
            </div>
            <button
              type="button"
              disabled={push.busy || !push.hasStop}
              onClick={() => void push.run(push.enabled ? "disable" : "enable")}
              aria-label={push.enabled ? "Bildirimleri kapat" : "Durağım için bildirimleri aç"}
              aria-pressed={push.enabled}
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition disabled:opacity-50 ${
                push.enabled
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-secondary/70 text-foreground hover:bg-secondary"
              }`}
            >
              {push.enabled ? (
                <BellRing className="h-[18px] w-[18px]" aria-hidden="true" />
              ) : (
                <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
              )}
            </button>
          </div>

          {live && (
            <p className={`mt-1 truncate text-muted-foreground ${big ? "text-base" : "text-xs"}`}>
              <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-live align-middle" />
              {progress.text}
            </p>
          )}

          <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2">
            <span className="text-[11px] leading-tight text-muted-foreground">
              Serviste
              <br />
              misiniz?
            </span>
            <button
              type="button"
              disabled={push.busy}
              onClick={() => void push.run("coming")}
              aria-pressed={push.attendance === "coming"}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-full border text-[13px] font-bold transition disabled:opacity-50 ${
                push.attendance === "coming"
                  ? "border-live bg-live text-live-foreground"
                  : "border-live/50 bg-live/10 text-live hover:bg-live/20"
              }`}
            >
              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
              Servisteyim
            </button>
            <button
              type="button"
              disabled={push.busy}
              onClick={() => void push.run("skip")}
              aria-pressed={push.attendance === "skip"}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-full border text-[13px] font-bold transition disabled:opacity-50 ${
                push.attendance === "skip"
                  ? "border-destructive bg-destructive text-destructive-foreground"
                  : "border-destructive/50 bg-destructive/10 text-destructive hover:bg-destructive/20"
              }`}
            >
              <X className="h-4 w-4 shrink-0" aria-hidden="true" />
              Gelmeyeceğim
            </button>
          </div>
          {(push.busy || push.notice) && (
            <p
              role="status"
              className={`mt-1.5 text-xs ${push.notice?.error && !push.busy ? "text-destructive" : "text-muted-foreground"}`}
            >
              {push.busy ? "Kaydediliyor…" : push.notice?.text}
            </p>
          )}
        </div>
      </div>

      {open && (
        <div className="max-h-[min(42dvh,calc(100cqh_-_12rem))] overflow-y-auto overscroll-contain border-t border-border px-4 py-3">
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
  );
}
