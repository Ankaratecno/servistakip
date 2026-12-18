import { RefreshCw } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { useWeatherNow } from "@/components/WeatherCard";
import type { LiveStatus } from "@/lib/peer-config";
import { APP_BUILD } from "@/lib/app-version";
import { SERVICE_INFO } from "@/lib/service-config";
import { describeCode, driveHint } from "@/lib/weather";

interface PassengerInfoProps {
  status: LiveStatus;
  onRetry: () => void;
  weatherPosition: { lat: number; lng: number } | null;
  stops: { id: string; name: string }[];
  selectedStopId: string | null;
  onSelectStop: (id: string) => void;
  riderName: string;
  onRiderName: (name: string) => void;
  big: boolean;
  onBig: (value: boolean) => void;
  alertOn: boolean;
  onAlertOn: (value: boolean) => void;
}

const STATUS_TEXT: Record<LiveStatus, string> = {
  idle: "Bekleniyor",
  connecting: "Bağlanıyor…",
  connected: "Servis canlı yayında",
  waiting: "Şoför yayında değil",
  offline: "Bağlantı koptu",
};

/** Tek ekranlık bilgi: bağlantı, hava, araç ve yolcunun kendi ayarları. */
export default function PassengerInfo({
  status,
  onRetry,
  weatherPosition,
  stops,
  selectedStopId,
  onSelectStop,
  riderName,
  onRiderName,
  big,
  onBig,
  alertOn,
  onAlertOn,
}: PassengerInfoProps) {
  const { weather, loading } = useWeatherNow(weatherPosition);
  const sky = weather ? describeCode(weather.code, weather.isDay) : null;
  const hint = weather ? driveHint(weather) : null;
  const connected = status === "connected";

  return (
    <div className="info-screen flex h-full min-h-0 flex-col overflow-y-auto overscroll-contain bg-background px-5 pb-4 pt-[max(1.25rem,env(safe-area-inset-top))]">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div
          role="status"
          className="flex min-w-0 items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground"
        >
          {connected ? (
            <span className="live-dot shrink-0" />
          ) : (
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${status === "offline" ? "bg-destructive" : "bg-muted-foreground/50"}`}
            />
          )}
          <span className={`truncate ${connected ? "text-live" : ""}`}>{STATUS_TEXT[status]}</span>
        </div>
        {!connected && (
          <button
            type="button"
            onClick={onRetry}
            className="flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-border bg-secondary/70 px-3 text-xs font-semibold hover:bg-secondary"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Tekrar dene
          </button>
        )}
      </div>

      <section aria-label="Hava durumu" className="mt-5">
        {weather ? (
          <>
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4">
              <div className="text-7xl leading-none" aria-hidden="true">
                {sky?.icon}
              </div>
              <div className="min-w-0">
                <div className="text-6xl font-black leading-none tracking-tight text-primary">
                  {Math.round(weather.tempC)}°
                </div>
                <div className="mt-1 truncate text-lg font-bold">{sky?.label}</div>
              </div>
            </div>
            <dl className="mt-4 grid grid-cols-4 gap-2 text-center">
              {[
                ["Hissedilen", `${Math.round(weather.feelsC)}°`],
                ["Rüzgâr", `${Math.round(weather.windKmh)} km/s`],
                ["Nem", `%${Math.round(weather.humidity)}`],
                ["Yağış", `${weather.precipMm.toFixed(1)} mm`],
              ].map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="truncate text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {label}
                  </dt>
                  <dd className="mt-0.5 truncate text-sm font-bold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            {hint && <p className="mt-3 text-sm font-semibold text-primary">{hint}</p>}
          </>
        ) : (
          <p className="py-6 text-sm text-muted-foreground">
            {loading || !weatherPosition ? "Hava durumu alınıyor…" : "Hava durumu alınamadı."}
          </p>
        )}
      </section>

      <section
        aria-label="Servis aracı"
        className="mt-5 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4 border-y border-border py-4"
      >
        <div className="flex overflow-hidden rounded-md border-2 border-foreground bg-foreground text-background shadow-lg">
          <span className="flex w-4 items-end justify-center bg-primary pb-0.5 text-[8px] font-black text-primary-foreground">
            TR
          </span>
          <span className="whitespace-nowrap px-2 py-1 text-lg font-black tracking-wide">
            {SERVICE_INFO.plate}
          </span>
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-bold">
            {SERVICE_INFO.vehicle} · {SERVICE_INFO.year}
          </div>
          <div className="truncate text-xs text-muted-foreground">
            Şoför: {SERVICE_INFO.driverName}
          </div>
        </div>
      </section>

      <div className="divide-y divide-border">
        <label className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 py-3">
          <span className="text-sm font-semibold">Durağınız</span>
          <select
            value={selectedStopId ?? ""}
            onChange={(event) => onSelectStop(event.target.value)}
            className="h-9 w-full min-w-0 rounded-full border border-border bg-input px-3 text-right text-sm font-semibold focus:outline-hidden focus:ring-2 focus:ring-primary"
          >
            {stops.map((stop, index) => (
              <option key={stop.id} value={stop.id}>
                {index + 1}. {stop.name}
              </option>
            ))}
          </select>
        </label>
        <label className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 py-3">
          <span className="text-sm font-semibold">Adınız</span>
          <input
            type="text"
            value={riderName}
            maxLength={24}
            onChange={(event) => onRiderName(event.target.value)}
            placeholder="İsteğe bağlı"
            className="h-9 w-full min-w-0 rounded-full border border-border bg-input px-3 text-right text-sm font-semibold placeholder:font-normal placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-primary"
          />
        </label>
        <label className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
          <span className="min-w-0">
            <span className="block text-sm font-semibold">Yaklaşınca sesli haber ver</span>
            <span className="block truncate text-xs text-muted-foreground">
              Son 2 dakikada kısa bip ve durak anonsu
            </span>
          </span>
          <Switch checked={alertOn} onCheckedChange={onAlertOn} />
        </label>
        <label className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
          <span className="min-w-0">
            <span className="block text-sm font-semibold">Büyük yazı</span>
            <span className="block truncate text-xs text-muted-foreground">
              Güneş altında süreyi kolay okuyun
            </span>
          </span>
          <Switch checked={big} onCheckedChange={onBig} />
        </label>
      </div>
      {APP_BUILD && (
        <p className="mt-auto pt-2 text-center font-mono text-[10px] text-muted-foreground">
          Sürüm {APP_BUILD}
        </p>
      )}
    </div>
  );
}
