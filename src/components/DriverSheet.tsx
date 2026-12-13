import { useEffect, useRef, useState } from "react";
import { ChevronUp } from "lucide-react";
import type { RouteEtaResult } from "@/lib/routing";
import { formatEta } from "@/lib/routing";
import type { Stop } from "@/lib/stops";

/** Driver variant of the floating stop card; no passenger attendance buttons. */
export default function DriverSheet({
  stops,
  selectedId,
  etas,
  onSelect,
  live,
  riders,
  onPeekHeight,
}: {
  stops: Stop[];
  selectedId: string | null;
  etas: Record<string, RouteEtaResult>;
  onSelect: (id: string) => void;
  live: boolean;
  riders: number;
  onPeekHeight: (px: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const peek = useRef<HTMLDivElement>(null);
  const realStops = stops.filter((stop) => stop.kind === "stop");
  const selected = realStops.find((stop) => stop.id === selectedId) ?? realStops[0];
  const eta = selected ? etas[selected.id] : null;
  const duration = eta ? formatEta(eta.durationS) : null;
  useEffect(() => {
    const node = peek.current;
    if (!node) return;
    const report = () => onPeekHeight(node.offsetHeight + 16);
    const observer = new ResizeObserver(report);
    observer.observe(node);
    report();
    return () => observer.disconnect();
  }, [onPeekHeight]);
  return (
    <section
      aria-label="Sıradaki durak ve servis durumu"
      className="map-sheet absolute inset-x-2 bottom-2 z-[510] mx-auto max-w-xl overflow-hidden rounded-3xl border border-border bg-card/85 shadow-lg backdrop-blur-md"
    >
      <div ref={peek}>
        <button
          type="button"
          aria-label={open ? "Durak listesini kapat" : "Tüm durakları göster"}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="flex min-h-6 w-full items-center justify-center gap-2 text-muted-foreground"
        >
          <span className="h-1 w-9 rounded-full bg-muted-foreground/50" />
          <ChevronUp className={`h-3.5 w-3.5 ${open ? "rotate-180" : ""}`} />
        </button>
        <div className="px-3.5 pb-3">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Sıradaki durak
              </div>
              <div className="truncate text-base font-bold">
                {selected?.name ?? "Güzergâh tamamlandı"}
              </div>
            </div>
            <div className="shrink-0 text-right text-primary">
              {duration ? (
                <>
                  <span className="text-3xl font-black">{duration.minutes}</span>
                  <span className="text-xs"> dk </span>
                  <span className="text-lg font-bold">{duration.secs}</span>
                  <span className="text-xs"> sn</span>
                </>
              ) : (
                <span className="text-xs text-muted-foreground">
                  {live ? "Hesaplanıyor…" : "Konum bekleniyor"}
                </span>
              )}
            </div>
          </div>
          <div className="mt-2 flex justify-between text-[11px] text-muted-foreground">
            <span className={live ? "text-live" : ""}>
              {live ? "● Canlı yayın" : "Yayın kapalı"}
            </span>
            <span>{riders} yolcu takip ediyor</span>
          </div>
        </div>
      </div>
      {open && (
        <div className="driver-sheet-list border-t border-border px-3 py-2">
          {realStops.map((stop) => (
            <button
              type="button"
              key={stop.id}
              onClick={() => {
                onSelect(stop.id);
                setOpen(false);
              }}
              aria-pressed={stop.id === selected?.id}
              className={`flex min-h-11 w-full items-center justify-between gap-2 border-b border-border text-left text-sm ${stop.id === selected?.id ? "text-primary" : "text-foreground"}`}
            >
              <span className="min-w-0 truncate">{stop.name}</span>
              <span className="shrink-0 text-xs">
                {etas[stop.id] ? formatEta(etas[stop.id]!.durationS).text : "—"}
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
