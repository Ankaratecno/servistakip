import PassengerPush from "@/components/PassengerPush";
import { DEFAULT_VEHICLE, isVehicleId } from "@/lib/vehicles";
import { usePassedStops, useTrimmedRoutePath } from "@/lib/passed-stops";
import { readLastKnown, saveLastKnown, type LastKnownState } from "@/lib/pwa";

import { createFileRoute, Link } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Bell, BusFront, Info, Map, Radio } from "lucide-react";
import { Button } from "@/components/ui/button";
import Peer, { type DataConnection } from "peerjs";
import {
  PEER_OPTIONS,
  passengerRetryDelay,
  PASSENGER_WATCHDOG_MS,
  PRESENCE_TIMEOUT_MS,
  CONN_OPEN_TIMEOUT_MS,
  watchIceState,
  tryIceRestart,
  readConnectionQuality,
  type ConnectionQuality,
  type LiveStatus,
  type PingPayload,
  type PongPayload,
} from "@/lib/peer-config";
import { ClientOnly } from "@/components/ClientOnly";
import { DRIVER_PEER_ID, SERVICE_INFO } from "@/lib/service-config";
import { stationBadge } from "@/lib/stations";
import { getActiveStops, type Stop } from "@/lib/stops";
import { getRoute, getRouteEta, formatEta, type RouteEtaResult } from "@/lib/routing";
import {
  blobToBase64,
  onSpeaking,
  pickRecorderMime,
  speak,
  type VoiceAlertPayload,
} from "@/lib/voice-alert";
import { resumeSharedAudio } from "@/lib/audio-context";
import { type StopAnnouncePayload } from "@/lib/announce";
import {
  playPassengerStopAnnouncement,
  preloadPassengerStopAnnouncements,
} from "@/lib/passenger-stop-audio";
import type { GuessBoardPayload, GuessBoardRow } from "@/lib/guess-game";
import {
  ensureNotificationPermission,
  ingestApproach,
  initialApproachState,
  isApproachAlertOn,
  loadAlertHistory,
  pushAlertHistory,
  clearAlertHistory,
  stageLabel,
  notify,
  setApproachAlertOn,
  vibrate,
  type AlertHistoryItem,
  type ApproachStage,
} from "@/lib/approach-alert";
import {
  effectiveDistanceM,
  etaSeconds,
  headingAgrees,
  ingestTrend,
  initialTrendState,
} from "@/lib/route-progress";

import type { RadioAckPayload, RadioRequestPayload, RadioStatePayload } from "@/lib/radio";
import type { PresencePayload } from "@/lib/riders";
import { setNowPlaying, setPlaybackState } from "@/lib/media-session";
import type { MediaConnection } from "peerjs";
import DataSheet from "@/components/DataSheet";
import DriverInfoBadge from "@/components/DriverInfoBadge";
import { MAX_SONG_BYTES, sendSong, type SongAckPayload } from "@/lib/song-request";
import WeatherCard from "@/components/WeatherCard";
import { RequestDisplay } from "@/components/DriverRadio";
import PassengerTelsiz from "@/components/PassengerTelsiz";
import { applyDelta } from "@/lib/journey-log";
import type { DayLog, JourneyDeltaPayload, JourneyPayload } from "@/lib/journey-log";

const MapView = lazy(() => import("@/components/MapView"));
import { useFog } from "@/hooks/use-fog";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Servis Takip – Acrob Elektroland" },
      {
        name: "description",
        content:
          "Servisin durağınıza kaç dakika sonra geleceğini canlı görün. Ankara güzergâhı, gerçek zamanlı konum ve hız takibi.",
      },
      { property: "og:title", content: "Servis Takip – Acrob Elektroland" },
      {
        property: "og:description",
        content:
          "06 FNJ 165 Volkswagen Crafter servisinin canlı konumunu ve durağınıza kalan süreyi görün.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PassengerPage,
});

interface DriverPayload {
  type: "position";
  lat: number;
  lng: number;
  speedKmh: number;
  avgSpeedKmh?: number;
  totalKm?: number;
  maxSpeedKmh?: number;
  heading: number | null;
  plate: string;
  /** Şoförün garajda seçtiği araç */
  vehicle?: string;
  /** Şoför sürücü gözünde mi */
  cockpit?: boolean;
  /** YAPILACAKLAR3 #1/#2: fix zamanı, paket yaşı ve kalibrasyon durumu */
  fixTs?: number;
  ageMs?: number;
  calibrating?: boolean;
  accuracyM?: number;
  ts: number;
}

/** #2: bu yaştan sonra veri "bayat" sayılır, hız gösterilmez. */
const STALE_MS = 10000;

interface DriverRoutePayload {
  type: "route";
  stops: Stop[];
  ts: number;
}

function PassengerPage() {
  // Harita kodu giriş ekranındayken arka planda indirilir; harita açılınca beklenmez.
  useEffect(() => {
    void import("@/components/MapView");
  }, []);
  return (
    <ClientOnly fallback={<LoadingShell />}>
      <PassengerGate />
    </ClientOnly>
  );
}

function LoadingShell() {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="hud-label">Yükleniyor...</div>
    </div>
  );
}

function PassengerGate() {
  const [plate, setPlate] = useState<string>(SERVICE_INFO.plate);
  const [entered, setEntered] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const norm = (s: string) => s.replace(/\s+/g, "").toUpperCase();
    if (norm(plate) !== norm(SERVICE_INFO.plate)) {
      setError(`Bu plaka sisteme kayıtlı değil. Beklenen: ${SERVICE_INFO.plate}`);
      return;
    }
    setError(null);
    setEntered(true);
  };

  if (entered) return <PassengerApp onBack={() => setEntered(false)} />;

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main className="flex-1 flex items-center justify-center p-4">
        <form onSubmit={submit} className="panel p-8 w-full max-w-md">
          <div className="hud-label mb-2">Servis Aracı</div>
          <div className="text-lg font-bold">
            {SERVICE_INFO.vehicle} · {SERVICE_INFO.year}
          </div>
          <div className="text-xs text-muted-foreground mb-6">{SERVICE_INFO.operator}</div>

          <label className="hud-label block mb-2">Plaka</label>
          <input
            type="text"
            value={plate}
            onChange={(e) => setPlate(e.target.value)}
            className="w-full bg-input border border-border rounded-md px-4 py-4 text-2xl font-mono font-bold uppercase text-center tracking-wider focus:outline-none focus:ring-2 focus:ring-primary"
          />
          {error && (
            <div className="mt-3 text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-md p-3">
              {error}
            </div>
          )}
          <button
            type="submit"
            className="mt-6 w-full bg-primary text-primary-foreground font-bold py-4 rounded-md hover:bg-primary/90 transition glow-primary text-lg tracking-wide"
          >
            SERVİSİ TAKİP ET
          </button>
          <div className="mt-6 pt-4 border-t border-border flex justify-between text-xs">
            <Link to="/driver" className="text-muted-foreground hover:text-primary">
              → Şoför Girişi
            </Link>
            <Link to="/admin" className="text-muted-foreground hover:text-primary">
              → Durak Yönetimi
            </Link>
          </div>
        </form>
      </main>
    </div>
  );
}

function PassengerApp({ onBack }: { onBack: () => void }) {
  const [baseStops, setBaseStops] = useState<Stop[]>([]);
  // Şoförün o sabah yayınladığı aktif güzergâh (atlanan duraklar çıkarılmış)
  const [driverStops, setDriverStops] = useState<Stop[] | null>(null);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  // YAPILACAKLAR3 #50: tek dokunuşla ilk kurulum (ses + bildirim + durak)
  const [onboarded, setOnboarded] = useState(true);
  // YAPILACAKLAR3 #51: sürüş modu — güneş altında okunabilir dev tipografi
  const [driveMode, setDriveMode] = useState(false);
  // Harita sekmesindeki hız rozeti: üstüne basınca geçici olarak büyür
  const [speedBig, setSpeedBig] = useState(false);
  // YAPILACAKLAR3 #48: son bilinen konum (çevrimdışı / yenileme sonrası)
  const [lastKnown, setLastKnown] = useState<LastKnownState | null>(null);

  const [status, setStatus] = useState<LiveStatus>("idle");
  const [retryCount, setRetryCount] = useState(0);
  const [driver, setDriver] = useState<DriverPayload | null>(null);
  // #2: verinin kaç saniyedir güncellenmediğini göstermek için
  const [driverRecvAt, setDriverRecvAt] = useState<number>(0);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  // #2: verinin yaşı = şoförün fix yaşı + bize ulaştıktan sonra geçen süre
  const dataAgeMs = driver
    ? (driver.ageMs ?? 0) + Math.max(0, nowTick - (driverRecvAt || nowTick))
    : 0;
  const dataAgeSec = Math.round(dataAgeMs / 1000);
  const dataStale = dataAgeMs > STALE_MS;

  // #2: saniyede bir tazelik sayacı
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // YAPILACAKLAR3 #65: bağlantı kalitesi rozeti (gecikme + doğrudan/röle)
  const [quality, setQuality] = useState<ConnectionQuality>({ rttMs: null, transport: "unknown" });

  const [eta, setEta] = useState<RouteEtaResult | null>(null);
  const [allStopEtas, setAllStopEtas] = useState<Record<string, RouteEtaResult>>({});
  const [routePath, setRoutePath] = useState<[number, number][] | null>(null);
  const [radio, setRadio] = useState<RadioStatePayload | null>(null);
  const [day, setDay] = useState<DayLog | null>(null);
  const [radioOn, setRadioOn] = useState(false);
  const [radioVolume, setRadioVolume] = useState(0.9);
  const radioAudioRef = useRef<HTMLAudioElement | null>(null);
  // YAPILACAKLAR3 #22/#24/#25: tek aktif çağrı, akış takibi ve tekrar isteme
  const radioCallRef = useRef<MediaConnection | null>(null);
  // Gelen ses akışı: <audio> henüz DOM'da olmasa bile saklanır, mount olunca bağlanır.
  const radioStreamRef = useRef<MediaStream | null>(null);
  const [radioStreamOk, setRadioStreamOk] = useState(false);
  const radioStreamOkRef = useRef(false);
  radioStreamOkRef.current = radioStreamOk;
  const radioOnRef = useRef(false);
  radioOnRef.current = radioOn;
  // Yolcu bir kez sesi açmayı seçtiyse artık aç/kapat düğmesi gösterilir.
  const [radioTouched, setRadioTouched] = useState(false);
  const radioLiveRef = useRef(false);
  const duckRef = useRef(false);
  // Yolcu müzik isteği (P2P ile şoföre gönderilir)
  const [riderName, setRiderName] = useState("");
  const [songPct, setSongPct] = useState<number | null>(null);
  const [songMsg, setSongMsg] = useState<string | null>(null);
  // Durak anonsu şoförden canlı gelir.
  const [announce, setAnnounce] = useState<StopAnnouncePayload | null>(null);
  // Durak tahmini oyunu: şoförün derlediği ortak sıralama
  const [guessBoard, setGuessBoard] = useState<GuessBoardRow[]>([]);
  const peerRef = useRef<Peer | null>(null);
  const connRef = useRef<DataConnection | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attemptRef = useRef(0);
  // YAPILACAKLAR3 #19: sekme gizliyken bekleyen deneme + görünür olunca anında bağlanma
  const connectRef = useRef<(() => void) | null>(null);
  const scheduleRef = useRef<(() => void) | null>(null);
  const pendingRetryRef = useRef(false);
  // #52/#54: son deneme zamanı ve "şoför yayında değil" ayrımı
  const [lastAttemptAt, setLastAttemptAt] = useState(0);
  const waitingRef = useRef(false);
  // #55: presence zaman aşımı için son paket zamanı
  const lastPacketRef = useRef(0);

  // #65: bağlı olduğumuz sürece 5 saniyede bir WebRTC istatistiklerini oku
  useEffect(() => {
    if (status !== "connected") {
      setQuality({ rttMs: null, transport: "unknown" });
      return;
    }
    let alive = true;
    const read = async () => {
      const q = await readConnectionQuality(connRef.current);
      if (alive) setQuality(q);
    };
    read();
    const id = window.setInterval(read, 5000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [status]);

  const stops = driverStops ?? baseStops;

  // 14. madde: tam varış + uzaklaşma sonrası geçilen durak/rota temizliği
  const busPos = driver ? { lat: driver.lat, lng: driver.lng } : null;
  const passedIds = usePassedStops(stops, busPos, null);
  const activeStops = useMemo(() => stops.filter((s) => !passedIds.has(s.id)), [stops, passedIds]);
  const activeRoutePath = useTrimmedRoutePath(routePath, busPos);
  const rawVehicle = driver?.vehicle;
  const driverVehicle = isVehicleId(rawVehicle) ? rawVehicle : DEFAULT_VEHICLE;
  // Şoför sürücü gözüne geçince yolcu da geçer; yolcu "Haritaya dön" ile çıkabilir.
  const driverCockpit = driver?.cockpit === true;
  const [cockpitOn, setCockpitOn] = useState(false);
  useEffect(() => {
    setCockpitOn(driverCockpit);
  }, [driverCockpit]);
  const stopStripRef = useRef<HTMLDivElement>(null);
  const activeStopKey = activeStops.map((s) => s.id).join(",");
  useEffect(() => {
    stopStripRef.current?.scrollTo({ left: 0, behavior: "smooth" });
  }, [activeStopKey]);

  useEffect(() => {
    setBaseStops(getActiveStops());
    // #50/#51/#48: yolcu tercihleri ve son bilinen konum
    try {
      setOnboarded(localStorage.getItem("acrob-onboarded") === "1");
      setDriveMode(localStorage.getItem("acrob-drive-mode") === "1");
      const saved = localStorage.getItem("acrob-stop");
      if (saved) setSelectedStopId(saved);
    } catch {
      setOnboarded(true);
    }
    setLastKnown(readLastKnown());
  }, []);

  // #48: canlı konum geldikçe son bilinen durumu yerelde sakla
  useEffect(() => {
    if (!driver) return;
    const snap = {
      lat: driver.lat,
      lng: driver.lng,
      speedKmh: driver.speedKmh ?? 0,
      ts: Date.now(),
    };
    setLastKnown(snap);
    saveLastKnown(snap);
  }, [driver?.lat, driver?.lng]);

  // #59 hazırlığı / #50: seçilen durak hatırlanır
  useEffect(() => {
    if (!selectedStopId) return;
    try {
      localStorage.setItem("acrob-stop", selectedStopId);
    } catch {
      /* ignore */
    }
  }, [selectedStopId]);

  // Şoför "Serviste" listesi: hangi duraktan takip ettiğimizi bildir
  const presenceRef = useRef<PresencePayload | null>(null);
  useEffect(() => {
    const st = stops.find((s) => s.id === selectedStopId);
    presenceRef.current = {
      type: "presence",
      stopId: st?.id ?? null,
      stopName: st?.name ?? null,
      ts: Date.now(),
    };
    const conn = connRef.current;
    if (conn?.open) {
      try {
        conn.send(presenceRef.current);
      } catch {
        /* ignore */
      }
    }
  }, [selectedStopId, stops]);

  // Seçili durak aktif güzergâhta yoksa ilk gerçek durağa geç
  useEffect(() => {
    const realStops = stops.filter((s) => s.kind === "stop");
    if (realStops.length === 0) return;
    if (!selectedStopId || !realStops.some((s) => s.id === selectedStopId)) {
      setSelectedStopId(realStops[0]!.id);
    }
  }, [stops, selectedStopId]);

  // Güzergâh çizgisini çek (şoför güzergâhı değişince yeniden çizilir)
  useEffect(() => {
    setRoutePath(null);
    if (stops.length < 2) return;
    let cancelled = false;
    getRoute(stops).then((r) => {
      if (!cancelled) setRoutePath(r?.path ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [stops]);

  // PeerJS ile şoföre bağlan
  useEffect(() => {
    const peer = new Peer({ ...PEER_OPTIONS });
    peerRef.current = peer;
    let openTimer: ReturnType<typeof setTimeout> | null = null;
    let stopIce: (() => void) | null = null;

    const cleanupConn = () => {
      if (openTimer) clearTimeout(openTimer);
      openTimer = null;
      stopIce?.();
      stopIce = null;
    };

    const connect = () => {
      cleanupConn();
      setLastAttemptAt(Date.now());
      setStatus((s: LiveStatus) => (s === "waiting" ? "waiting" : "connecting"));
      const conn = peer.connect(DRIVER_PEER_ID, { reliable: true });
      connRef.current = conn;
      // #15: 10 sn içinde "open" gelmezse bağlantı ölü sayılır, yeniden denenir
      openTimer = setTimeout(() => {
        if (!conn.open) {
          try {
            conn.close();
          } catch {
            /* ignore */
          }
          setStatus("offline");
          scheduleReconnect();
        }
      }, CONN_OPEN_TIMEOUT_MS);
      conn.on("open", () => {
        if (openTimer) clearTimeout(openTimer);
        openTimer = null;
        attemptRef.current = 0;
        waitingRef.current = false;
        lastPacketRef.current = Date.now();
        setRetryCount(0);
        setStatus("connected");
        // Şoföre hangi duraktan takip ettiğimizi bildir
        if (presenceRef.current) {
          try {
            conn.send({ ...presenceRef.current, ts: Date.now() });
          } catch {
            /* ignore */
          }
        }
        // #16: zombie bağlantı (açık ama veri akmıyor) tespiti
        stopIce?.();
        stopIce = watchIceState(conn, () => {
          if (!tryIceRestart(conn)) {
            try {
              conn.close();
            } catch {
              /* ignore */
            }
            setStatus("offline");
            scheduleReconnect();
          }
        });
      });
      conn.on("data", (data) => {
        const p = data as
          | DriverPayload
          | DriverRoutePayload
          | RadioStatePayload
          | JourneyPayload
          | JourneyDeltaPayload
          | StopAnnouncePayload
          | PingPayload
          | SongAckPayload
          | GuessBoardPayload;
        // #55: her paket presence kanıtıdır
        lastPacketRef.current = Date.now();
        // #17: şoförün kalp atışına pong ile cevap ver
        if (p?.type === "ping") {
          try {
            conn.send({ type: "pong", ts: Date.now() } as PongPayload);
          } catch {
            /* ignore */
          }
          return;
        }
        if (p?.type === "song-ack") {
          const ack = p as SongAckPayload;
          setSongPct(null);
          setSongMsg(
            ack.ok
              ? `Müziğin şoföre ulaştı — sırada ${ack.queue}. Sıra gelince anonsla çalacak.`
              : "Müzik gönderilemedi, tekrar dene.",
          );
          return;
        }
        if (p?.type === "position") {
          setDriver(p as DriverPayload);
          setDriverRecvAt(Date.now());
        } else if (p?.type === "radio") setRadio(p as RadioStatePayload);
        else if (p?.type === "journey") setDay((p as JourneyPayload).day);
        // #41: yalnızca değişen alanlar geldi → mevcut günün üzerine uygula
        else if (p?.type === "journey-delta")
          setDay((prev) => applyDelta(prev, p as JourneyDeltaPayload));
        else if (p?.type === "announce") {
          const a = p as StopAnnouncePayload;
          setAnnounce(a);
        } else if (p?.type === "guess-board") {
          const rows = (p as GuessBoardPayload).rows;
          if (Array.isArray(rows)) setGuessBoard(rows);
        } else if (p?.type === "route") {
          const incoming = (p as DriverRoutePayload).stops;
          if (Array.isArray(incoming) && incoming.length >= 2) setDriverStops(incoming);
        }
      });
      conn.on("close", () => {
        cleanupConn();
        setStatus("offline");
        scheduleReconnect();
      });
      conn.on("error", () => {
        cleanupConn();
        setStatus("offline");
        scheduleReconnect();
      });
    };

    connectRef.current = connect;

    const scheduleReconnect = () => {
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (connRef.current?.open) return;
      const attempt = attemptRef.current++;
      setRetryCount(attempt + 1);
      // #19: sekme gizliyken yeniden deneme duraklatılır (batarya);
      // görünür olunca anında tek deneme yapılır.
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        pendingRetryRef.current = true;
        return;
      }
      // #52: bağlantı hangi sebeple koparsa kopsun milisaniye aralıklı,
      // "Tekrar dene" düğmesiyle birebir aynı deneme (en fazla 800 ms).
      const delay = passengerRetryDelay(attempt);
      reconnectTimerRef.current = setTimeout(() => {
        const p = peerRef.current;
        if (!p || p.destroyed) return;
        if (connRef.current?.open) return;
        // Düğmeyle birebir aynı: sinyal hattı düşmüşse önce hattı tazele;
        // "open" olayı bağlanmayı tetikler. Hat açıksa doğrudan bağlan.
        if (p.disconnected) {
          try {
            p.reconnect();
          } catch {
            /* ignore */
          }
          // Hat tazelenmezse sessizce beklemeyelim: kısa süre sonra yeniden dene.
          scheduleReconnect();
          return;
        }
        connect();
      }, delay);
    };
    scheduleRef.current = scheduleReconnect;

    // #14: signaling sunucusu düşerse peer.connect() sessizce başarısız olur
    peer.on("disconnected", () => {
      setStatus((s) => (s === "connected" ? "offline" : s));
      try {
        if (!peer.destroyed) peer.reconnect();
      } catch {
        /* ignore */
      }
    });

    peer.on("open", connect);

    // Şoförün radyo yayını (WebRTC media call)
    peer.on("call", (call) => {
      // #22: yeni çağrı gelince eskisini kapat (çift ses / eko biter)
      const prev = radioCallRef.current;
      if (prev && prev !== call) {
        try {
          prev.close();
        } catch {
          /* ignore */
        }
      }
      radioCallRef.current = call;
      try {
        call.answer();
      } catch {
        /* ignore */
      }
      call.on("stream", (stream) => {
        radioStreamRef.current = stream;
        setRadioStreamOk(true);
        const el = radioAudioRef.current;
        if (!el) return;
        el.srcObject = stream;
        void el.play().catch(() => {
          /* kullanıcı "Sesi Aç"a basınca çalacak */
        });
      });
      const lost = () => {
        if (radioCallRef.current === call) {
          radioCallRef.current = null;
          radioStreamRef.current = null;
          setRadioStreamOk(false);
        }
      };
      call.on("close", lost);
      call.on("error", lost);
    });

    peer.on("error", (err) => {
      // #54: şoför hiç yayında değilse "peer-unavailable" → "yayında değil";
      // diğer hatalar gerçek bağlantı sorunudur → "çevrimdışı".
      if (String(err?.type) === "peer-unavailable") {
        waitingRef.current = true;
        setStatus("waiting");
      } else {
        waitingRef.current = false;
        setStatus("offline");
      }
      scheduleReconnect();
    });

    return () => {
      attemptRef.current = 0;
      cleanupConn();
      connectRef.current = null;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      connRef.current?.close();
      peer.destroy();
    };
  }, []);

  // YAPILACAKLAR3 #19/#57: sekme geri gelince / ağ dönünce anında tek deneme
  const retryNow = useMemo(() => {
    return () => {
      const conn = connRef.current;
      if (conn?.open) return;
      pendingRetryRef.current = false;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      const peer = peerRef.current;
      if (!peer || peer.destroyed) return;
      setLastAttemptAt(Date.now());
      if (peer.disconnected) {
        try {
          peer.reconnect();
        } catch {
          /* ignore */
        }
        return;
      }
      connectRef.current?.();
    };
  }, []);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible") retryNow();
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", retryNow);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", retryNow);
    };
  }, [retryNow]);

  // Nöbetçi: bağlantı yokken saniyeden kısa aralıklarla "Tekrar dene"yi kendisi
  // tetikler; şoför yayına döner dönmez yolcu anında yakalar (radyo gecikmesiz).
  useEffect(() => {
    const id = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (connRef.current?.open) return;
      if (Date.now() - lastAttemptAt < PASSENGER_WATCHDOG_MS) return;
      retryNow();
    }, 500);
    return () => window.clearInterval(id);
  }, [retryNow, lastAttemptAt]);

  // YAPILACAKLAR3 #55: "açık ama sessiz" (zombie) şoför kimliği tespiti.
  // 15 sn'dir hiç paket yoksa bağlantı kapatılıp yeniden kurulur.
  useEffect(() => {
    const id = window.setInterval(() => {
      const conn = connRef.current;
      if (!conn?.open) return;
      const last = lastPacketRef.current;
      if (!last || Date.now() - last < PRESENCE_TIMEOUT_MS) return;
      lastPacketRef.current = 0;
      try {
        conn.close();
      } catch {
        /* ignore */
      }
      setStatus("offline");
      scheduleRef.current?.();
    }, 3000);
    return () => window.clearInterval(id);
  }, []);

  const volumeRef = useRef(radioVolume);
  volumeRef.current = radioVolume;

  // #29: anons/TTS konuşurken radyo kısılır (üst üste binme biter)
  const applyRadioVolume = () => {
    const el = radioAudioRef.current;
    if (!el) return;
    // Sekme değişimlerinde akış kopmasın: akış varsa her zaman yeniden bağla.
    const stream = radioStreamRef.current;
    if (stream && el.srcObject !== stream) el.srcObject = stream;
    el.volume = volumeRef.current * (duckRef.current ? 0.12 : 1);
    el.muted = !radioOnRef.current;
    if (radioOnRef.current) void el.play().catch(() => undefined);
  };

  useEffect(() => {
    applyRadioVolume();
  }, [radioOn, radioVolume, radioStreamOk]);

  // Araç teybi / Bluetooth ekranı: istek yayınındayken 4 sn'de bir
  // müzik adı ↔ "· İSİM İSTEĞİ" dönüşümü yapılır, normalde sadece parça adı.
  useEffect(() => {
    const live = Boolean(radio?.playing) && radioOn;
    const title = radio?.title ?? null;
    const rider = radio?.rider ?? null;
    setPlaybackState(live);
    if (!live || !title) {
      setNowPlaying(live ? title : null);
      return;
    }
    if (!rider) {
      setNowPlaying(title);
      return;
    }
    let showRider = false;
    setNowPlaying(title);
    const id = window.setInterval(() => {
      showRider = !showRider;
      setNowPlaying(showRider ? `· ${rider}` : title);
    }, 4000);
    return () => window.clearInterval(id);
  }, [radio?.playing, radio?.title, radio?.rider, radioOn]);

  useEffect(
    () =>
      onSpeaking((speaking) => {
        duckRef.current = speaking;
        applyRadioVolume();
      }),

    [],
  );

  // #24/#27: ses akışı doğrulaması + gelmiyorsa şoförden yeniden çağrı isteği
  useEffect(() => {
    const id = window.setInterval(() => {
      const conn = connRef.current;
      if (!conn?.open) return;
      try {
        if (radioStreamOkRef.current) {
          conn.send({
            type: "audio-ok",
            stream: true,
            listening: radioOnRef.current,
            ts: Date.now(),
          } as RadioAckPayload);
        } else if (radioLiveRef.current) {
          conn.send({ type: "radio-req", ts: Date.now() } as RadioRequestPayload);
        }
      } catch {
        /* ignore */
      }
    }, 4000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(
    () => () => {
      try {
        radioCallRef.current?.close();
      } catch {
        /* ignore */
      }
    },
    [],
  );

  const enableRadio = () => {
    resumeSharedAudio();
    setRadioOn(true);
    radioOnRef.current = true;
    setRadioTouched(true);
    applyRadioVolume();
    // Ses akışı henüz yoksa şoförden hemen çağrı iste (#24)
    const conn = connRef.current;
    if (conn?.open && !radioStreamOkRef.current) {
      try {
        conn.send({ type: "radio-req", ts: Date.now() } as RadioRequestPayload);
      } catch {
        /* ignore */
      }
    }
  };

  // ETA hesabı - konum ve durak değişince
  const selectedStop = useMemo(
    () => stops.find((s) => s.id === selectedStopId) ?? null,
    [stops, selectedStopId],
  );

  // Yolcu adı hatırlansın (isteğe bağlı)
  useEffect(() => {
    try {
      setRiderName(localStorage.getItem("acrob-rider-name") ?? "");
    } catch {
      /* ignore */
    }
  }, []);

  /** Seçilen MP3'ü şoföre gönderir; şoför tüm yolculara yayınlar. */
  const sendSongFile = async (file: File | null) => {
    if (!file) return;
    const conn = connRef.current;
    if (!conn?.open) {
      setSongMsg("Şoföre bağlı değilsin; bağlantı kurulunca tekrar dene.");
      return;
    }
    if (file.size > MAX_SONG_BYTES) {
      setSongMsg("Dosya çok büyük (en fazla 12 MB).");
      return;
    }
    const name = riderName.trim();
    try {
      localStorage.setItem("acrob-rider-name", name);
    } catch {
      /* ignore */
    }
    setSongMsg(null);
    setSongPct(0);
    try {
      await sendSong(conn, file, name || null, selectedStop?.name ?? null, (pct) =>
        setSongPct(pct),
      );
      setSongMsg("Gönderildi, şoförün onayı bekleniyor…");
    } catch (e) {
      setSongPct(null);
      setSongMsg(e instanceof Error ? e.message : "Müzik gönderilemedi.");
    }
  };

  useEffect(() => {
    if (!driver || !selectedStop) {
      setEta(null);
      return;
    }
    let cancelled = false;
    // Güzergâha sadık: aradaki tüm duraklardan geçerek + bekleme süreleriyle
    const from = { lat: driver.lat, lng: driver.lng };
    getRouteEta(from, stops, selectedStop.id).then((r) => {
      if (cancelled) return;
      if (r) {
        setEtaLocal(false);
        setEta(r);
        return;
      }
      // #39: OSRM yoksa yerel yedek — güzergâh çizgisi mesafesi × son hız
      const distanceM = effectiveDistanceM(routePath, from, {
        lat: selectedStop.lat,
        lng: selectedStop.lng,
      });
      setEtaLocal(true);
      setEta({
        distanceM,
        durationS: etaSeconds(distanceM, driver.speedKmh ?? 0, driver.avgSpeedKmh),
        viaStops: 0,
        dwellS: 0,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [driver?.lat, driver?.lng, selectedStop?.id, stops]);

  // Harita altındaki durak akışı için tüm durakların kalan sürelerini canlı hesapla.
  useEffect(() => {
    if (!driver || stops.length === 0) {
      setAllStopEtas({});
      return;
    }
    let cancelled = false;
    const from = { lat: driver.lat, lng: driver.lng };
    const realStops = stops.filter((stop) => stop.kind === "stop");
    void Promise.all(
      realStops.map(async (stop) => [stop.id, await getRouteEta(from, stops, stop.id)] as const),
    ).then((results) => {
      if (cancelled) return;
      const next: Record<string, RouteEtaResult> = {};
      results.forEach(([id, result]) => {
        if (result) next[id] = result;
      });
      setAllStopEtas(next);
    });
    return () => {
      cancelled = true;
    };
  }, [driver?.lat, driver?.lng, stops]);

  const etaText = eta ? formatEta(eta.durationS) : null;

  // #58: harita pinlerinde gösterilecek kalan süre balonları (seçili durak)
  const mapStopEta = useMemo(
    () => (selectedStopId && etaText ? { [selectedStopId]: etaText.text } : {}),
    [selectedStopId, etaText],
  );

  // --- 9. madde + D bölümü: ETA tabanlı "Servis Geliyor" uyarısı (5 dk / 2 dk / kapıda) ---
  const [alertOn, setAlertOn] = useState(true);
  const [notifyReady, setNotifyReady] = useState(false);
  const [approachStage, setApproachStage] = useState<ApproachStage>("far");
  const approachRef = useRef(initialApproachState());
  const [etaLocal, setEtaLocal] = useState(false);
  const alertTrendRef = useRef(initialTrendState());
  const [alertHistory, setAlertHistory] = useState<AlertHistoryItem[]>([]);

  useEffect(() => {
    setAlertOn(isApproachAlertOn());
    setAlertHistory(loadAlertHistory());
    if (typeof Notification !== "undefined") setNotifyReady(Notification.permission === "granted");
  }, []);

  // Durak değişince eşikler sıfırlanır
  useEffect(() => {
    approachRef.current = initialApproachState();
    alertTrendRef.current = initialTrendState();
    setApproachStage("far");
    if (selectedStop) preloadPassengerStopAnnouncements(selectedStop.name);
  }, [selectedStopId]);

  useEffect(() => {
    const d = eta?.distanceM;
    if (d == null || !selectedStop) return;
    // #34: servis uzaklaşıyorsa ya da ters yöne gidiyorsa uyarı çıkmaz
    const approaching =
      ingestTrend(alertTrendRef.current, selectedStop.id, d) &&
      (!driver ||
        headingAgrees(
          driver.heading,
          { lat: driver.lat, lng: driver.lng },
          { lat: selectedStop.lat, lng: selectedStop.lng },
          driver.speedKmh ?? 0,
        ));
    const ev = ingestApproach(approachRef.current, {
      distanceM: d,
      etaS: eta?.durationS ?? null,
      approaching,
    });
    setApproachStage(ev.stage);
    if (!ev.changed || !alertOn) return;

    const title =
      ev.stage === "door"
        ? "Servis durağa ulaştı!"
        : ev.stage === "arriving"
          ? "Servis geliyor!"
          : "Servis yaklaşıyor";
    const body =
      ev.stage === "door"
        ? `Servis ${selectedStop.name} durağına ulaştı.`
        : ev.stage === "arriving"
          ? `Servis ${selectedStop.name} durağına yaklaşık 2 dakika sonra ulaşacak.`
          : `Servis ${selectedStop.name} durağına yaklaşık 5 dakika sonra ulaşacak.`;

    if (ev.stage === "near") vibrate([300, 150, 300]);
    else vibrate([600, 200, 600, 200, 600]);
    void playPassengerStopAnnouncement(selectedStop.name, ev.stage, (playing) => {
      duckRef.current = playing;
      applyRadioVolume();
    });
    notify(title, body);
    // #40: uyarı geçmişi
    setAlertHistory((prev) =>
      pushAlertHistory(prev, {
        stage: ev.stage,
        stopName: selectedStop.name,
        text: body,
        ts: Date.now(),
      }),
    );
  }, [eta?.distanceM, eta?.durationS, selectedStop?.id, alertOn]);

  // --- Sekmeli yolcu paneli (kaydırmalı) ---
  const TABS = [
    { id: "harita", label: "Harita", icon: Map },
    { id: "takip", label: "Takip", icon: BusFront },
    { id: "radyo", label: "Radyo", icon: Radio },
    { id: "uyari", label: "Uyarı", icon: Bell },
    { id: "bilgi", label: "Bilgi", icon: Info },
  ] as const;
  const [tab, setTab] = useState(0);
  const touchRef = useRef<{ x: number; y: number } | null>(null);

  const onTouchStart = (e: React.TouchEvent) => {
    // Harita sekmesinde kaydırma ile sekme değiştirme kapalı
    if (tab === 0) {
      touchRef.current = null;
      return;
    }
    const t = e.touches[0]!;
    touchRef.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touchRef.current;
    touchRef.current = null;
    if (!start || tab === 0) return;
    const t = e.changedTouches[0]!;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    setTab((v) => Math.min(TABS.length - 1, Math.max(0, v + (dx < 0 ? 1 : -1))));
  };

  const radioLive = Boolean(radio?.playing);
  radioLiveRef.current = radioLive;

  const takipTab = (
    <div className="flex flex-col gap-4">
      <StatusBadge
        status={status}
        retry={retryCount}
        lastAttemptAt={lastAttemptAt}
        nowTick={nowTick}
        onRetry={retryNow}
      />

      <div className="panel p-5">
        <div className="flex items-center justify-between mb-3 gap-2">
          <div className="hud-label">Durağınız</div>
          {/* YAPILACAKLAR3 #51: sürüş/güneş modu — dev tipografi */}
          <button
            onClick={() => {
              const next = !driveMode;
              setDriveMode(next);
              try {
                localStorage.setItem("acrob-drive-mode", next ? "1" : "0");
              } catch {
                /* ignore */
              }
            }}
            aria-pressed={driveMode}
            className={`text-[11px] font-bold uppercase tracking-wider px-3 py-1.5 rounded-md border transition ${
              driveMode
                ? "bg-primary text-primary-foreground border-primary"
                : "border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            {driveMode ? "🔆 Büyük Yazı Açık" : "🔆 Büyük Yazı"}
          </button>
        </div>
        <select
          value={selectedStopId ?? ""}
          onChange={(e) => setSelectedStopId(e.target.value)}
          className={`w-full bg-input border border-border rounded-md px-3 font-semibold focus:outline-none focus:ring-2 focus:ring-primary ${
            driveMode ? "py-4 text-2xl" : "py-3 text-lg"
          }`}
        >
          {stops
            .filter((s) => s.kind === "stop")
            .map((s, i) => (
              <option key={s.id} value={s.id}>
                {i + 1}. {s.name}
              </option>
            ))}
        </select>
      </div>

      <PassengerPush stop={selectedStop} riderName={riderName} />

      <div className="panel p-6 relative overflow-hidden">
        <div className="hud-label mb-2">Tahmini Varış</div>
        {status !== "connected" ? (
          <div>
            <div
              className={`font-bold text-muted-foreground ${driveMode ? "text-4xl" : "text-3xl"}`}
            >
              {status === "waiting" || status === "idle"
                ? "Şoför Yayında Değil"
                : status === "offline"
                  ? "Bağlantı Koptu"
                  : "Bağlanıyor..."}
            </div>
            <p className="text-sm text-muted-foreground mt-2">
              Şoför sistemi başlattığında otomatik bağlanılacak.
            </p>
            {/* #48: çevrimdışı / yayın yokken en azından son bilinen durum */}
            {lastKnown && (
              <p className="text-xs font-mono text-muted-foreground mt-3">
                SON BİLİNEN KONUM: {lastKnown.lat.toFixed(5)}, {lastKnown.lng.toFixed(5)} ·{" "}
                {Math.round(lastKnown.speedKmh)} KM/S ·{" "}
                {new Date(lastKnown.ts).toLocaleTimeString("tr-TR")}
              </p>
            )}
          </div>
        ) : !etaText ? (
          <div className="text-2xl text-muted-foreground">Hesaplanıyor...</div>
        ) : (
          <>
            <div className="flex items-baseline gap-2 flex-wrap">
              <span
                className={`font-bold text-primary font-mono ${driveMode ? "text-8xl" : "text-5xl"}`}
              >
                {etaText.minutes}
              </span>
              <span className={driveMode ? "text-2xl" : "text-lg text-muted-foreground"}>
                dakika
              </span>
              <span
                className={`font-bold text-primary font-mono ml-2 ${driveMode ? "text-5xl" : "text-3xl"}`}
              >
                {etaText.secs}
              </span>
              <span className={driveMode ? "text-xl" : "text-lg text-muted-foreground"}>
                saniye
              </span>
            </div>
            <p className={`text-muted-foreground mt-3 ${driveMode ? "text-lg" : "text-sm"}`}>
              sonra <span className="text-foreground font-semibold">{selectedStop?.name}</span>{" "}
              durağınızda.
            </p>
            {eta && (
              <p className="text-xs text-muted-foreground mt-2 font-mono">
                MESAFE: {(eta.distanceM / 1000).toFixed(2)} KM
              </p>
            )}
            {eta && eta.viaStops > 0 && (
              <p className="text-xs text-muted-foreground mt-1 font-mono">
                ÖNCE {eta.viaStops} DURAĞA UĞRAYACAK (+{Math.round(eta.dwellS / 60)} DK BEKLEME)
              </p>
            )}
          </>
        )}
      </div>

      {driver && status === "connected" && (
        <div className="panel p-5">
          <div className="hud-label mb-3 flex items-center justify-between gap-2">
            <span>Canlı Telemetri</span>
            <span className={dataStale ? "text-amber-400" : "text-muted-foreground"}>
              {dataAgeSec <= 1 ? "şimdi güncellendi" : `${dataAgeSec} sn önce güncellendi`}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="hud-label mb-1">Hız</div>
              <div
                className={`text-3xl font-mono font-bold text-primary ${dataStale ? "opacity-40" : ""}`}
              >
                {dataStale ? "—" : Math.round(driver.speedKmh)}
                <span className="text-xs text-muted-foreground ml-1">km/s</span>
              </div>
            </div>
            <div>
              <div className="hud-label mb-1">Durum</div>
              <div
                className={`text-lg font-semibold text-foreground ${dataStale ? "opacity-60" : ""}`}
              >
                {dataStale
                  ? "Veri bekleniyor"
                  : driver.calibrating
                    ? "Kalibre ediliyor…"
                    : driver.speedKmh > 3
                      ? "Hareket Halinde"
                      : "Duruyor"}
              </div>
            </div>
          </div>
          {(driver.avgSpeedKmh !== undefined ||
            driver.totalKm !== undefined ||
            driver.maxSpeedKmh !== undefined) && (
            <div className="grid grid-cols-3 gap-4 mt-4">
              <div>
                <div className="hud-label mb-1">Ortalama Hız</div>
                <div className="text-xl font-mono font-bold">
                  {Math.round(driver.avgSpeedKmh ?? 0)}
                  <span className="text-xs text-muted-foreground ml-1">km/s</span>
                </div>
              </div>
              <div>
                <div className="hud-label mb-1">Zirve Hız</div>
                <div className="text-xl font-mono font-bold">
                  {Math.round(driver.maxSpeedKmh ?? 0)}
                  <span className="text-xs text-muted-foreground ml-1">km/s</span>
                </div>
              </div>
              <div>
                <div className="hud-label mb-1">Toplam KM</div>
                <div className="text-xl font-mono font-bold">
                  {(driver.totalKm ?? 0).toFixed(1)}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );

  const radyoTab = (
    <div className="flex flex-col gap-4">
      <div className="panel p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="hud-label">Servis Radyosu</div>
          {radioLive ? (
            <span className="flex items-center gap-2 text-[11px] font-mono font-bold text-live live-blink">
              <span className="live-dot" />
              CANLI
            </span>
          ) : (
            <span className="text-[11px] font-mono text-muted-foreground">YAYIN YOK</span>
          )}
        </div>
        <div className="rounded-md border border-border p-3">
          <div className="hud-label mb-1">{SERVICE_INFO.plate}'te Şu An Çalıyor</div>
          <div className="text-[11px] font-mono text-muted-foreground mb-1">
            {stationBadge(radio?.station)}
          </div>
          <RequestDisplay title={radio?.title ?? null} rider={radio?.rider ?? null} />
          {radioLive && (
            <div className="text-[11px] font-mono font-bold text-live live-blink mt-1">YAYINDA</div>
          )}
          <div className="text-[11px] font-mono text-muted-foreground mt-1">
            {radioStreamOk ? "SES AKIŞI BAĞLI" : radioLive ? "SES AKIŞI BEKLENİYOR…" : "—"}
          </div>
        </div>
        {/* #25: iOS/Safari otomatik oynatma engeli — kalıcı ve belirgin çağrı */}
        {radioLive && !radioTouched && (
          <button
            onClick={enableRadio}
            className="mt-3 w-full py-4 rounded-md bg-primary text-primary-foreground font-bold tracking-wide animate-pulse"
          >
            🔊 Yayın var — sesi açmak için dokun
          </button>
        )}
        {/* Sesi bir kez açtıktan sonra kontrol yolcuda: aç / kapat */}
        {(radioTouched || !radioLive) && (
          <button
            onClick={() => (radioOn ? setRadioOn(false) : enableRadio())}
            className={`mt-3 w-full py-3 rounded-md font-bold tracking-wide transition ${
              radioOn
                ? "bg-primary text-primary-foreground hover:bg-primary/90"
                : "border border-border hover:bg-muted/50"
            }`}
          >
            {radioOn ? "🔊 Sesi Kapat" : "🔈 Sesi Aç"}
          </button>
        )}
        <div className="flex items-center gap-3 mt-3">
          <span className="hud-label">Ses</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={radioVolume}
            onChange={(e) => setRadioVolume(Number(e.target.value))}
            className="flex-1 accent-primary"
            aria-label="Radyo ses seviyesi"
          />
          <span className="text-xs font-mono w-10 text-right">
            {Math.round(radioVolume * 100)}%
          </span>
        </div>
        <p className="text-xs text-muted-foreground mt-2">
          Şoför müzik yayınına başladığında ses otomatik gelir; tarayıcı izni için bir kez "Radyoyu
          Aç"a dokunman gerekebilir.
        </p>
      </div>

      <PassengerTelsiz
        peerRef={peerRef}
        connRef={connRef}
        connected={status === "connected"}
        label={riderName.trim() || (selectedStop ? `${selectedStop.name} yolcusu` : "Yolcu")}
      />

      <div className="panel p-5">
        <div className="hud-label mb-3">Müzik İsteği Gönder</div>
        <label className="block text-xs text-muted-foreground">
          Adın (isteğe bağlı)
          <input
            type="text"
            value={riderName}
            maxLength={24}
            onChange={(e) => setRiderName(e.target.value)}
            placeholder={
              selectedStop ? `Boş bırakırsan: ${selectedStop.name} yolcusu` : "Örn. Azra"
            }
            className="mt-1 w-full px-3 py-2 rounded-md bg-transparent border border-border text-foreground"
          />
        </label>
        <label className="block mt-3">
          <span className="sr-only">Göndermek istediğin müzik</span>
          <input
            type="file"
            accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.flac,.opus"
            onChange={(e) => {
              void sendSongFile(e.target.files?.[0] ?? null);
              e.target.value = "";
            }}
            className="w-full text-sm file:mr-3 file:px-4 file:py-2 file:rounded-md file:border-0 file:bg-primary file:text-primary-foreground file:font-semibold text-muted-foreground"
          />
        </label>
        {songPct !== null && (
          <div className="mt-3">
            <div className="h-2 rounded bg-muted overflow-hidden">
              <div className="h-full bg-primary transition-all" style={{ width: `${songPct}%` }} />
            </div>
            <div className="text-[11px] font-mono text-muted-foreground mt-1">
              GÖNDERİLİYOR · %{songPct}
            </div>
          </div>
        )}
        {songMsg && <div className="mt-3 text-xs text-primary">{songMsg}</div>}
        <p className="text-xs text-muted-foreground mt-2">
          Telefonundaki şarkıyı seç; şoföre gidip sırası gelince anonsla tüm servise çalar. En fazla
          12 MB.
        </p>
      </div>
    </div>
  );

  const uyariTab = (
    <div className="flex flex-col gap-4">
      <DriverAlertPanel
        connected={status === "connected"}
        stop={selectedStop}
        send={(p) => {
          const c = connRef.current;
          if (!c || !c.open) return false;
          try {
            c.send(p);
            return true;
          } catch {
            return false;
          }
        }}
      />

      <div className="panel p-5">
        <div className="flex items-center justify-between mb-2">
          <div className="hud-label">Servis Geliyor Uyarısı</div>
          <button
            onClick={() => {
              const next = !alertOn;
              setAlertOn(next);
              setApproachAlertOn(next);
            }}
            className={`text-xs font-bold px-3 py-1.5 rounded-md border transition ${
              alertOn
                ? "bg-primary text-primary-foreground border-transparent"
                : "border-border text-muted-foreground hover:bg-muted/50"
            }`}
            aria-pressed={alertOn}
          >
            {alertOn ? "AÇIK" : "KAPALI"}
          </button>
        </div>
        <div className="text-sm">
          {approachStage === "door" ? (
            <span className="text-primary font-bold">🚨 Servis kapıda — hemen çık!</span>
          ) : approachStage === "arriving" ? (
            <span className="text-primary font-bold">🚨 Servis geliyor — 2 dakika içinde!</span>
          ) : approachStage === "near" ? (
            <span className="font-semibold">📳 Servis yaklaşıyor — yaklaşık 5 dakika</span>
          ) : (
            <span className="text-muted-foreground">
              5 dakika kala titreşim, 2 dakika kala alarm + bildirim, kapıda son uyarı.
            </span>
          )}
        </div>
        {eta && (
          <div className="text-[11px] font-mono text-muted-foreground mt-1">
            DURAĞA KALAN: {Math.round(eta.distanceM)} M · {formatEta(eta.durationS).text}
            {etaLocal ? " (YEREL TAHMİN)" : ""}
          </div>
        )}
        {!notifyReady && (
          <button
            onClick={() => void ensureNotificationPermission().then(setNotifyReady)}
            className="mt-3 w-full py-2.5 rounded-md border border-border text-sm font-semibold hover:bg-muted/50 transition"
          >
            🔔 Bildirim İznini Ver
          </button>
        )}
        <div className="mt-4">
          <div className="flex items-center justify-between mb-2">
            <div className="hud-label">Son Uyarılar</div>
            {alertHistory.length > 0 && (
              <button
                onClick={() => setAlertHistory(clearAlertHistory())}
                className="text-[11px] text-muted-foreground hover:text-primary"
              >
                temizle
              </button>
            )}
          </div>
          {alertHistory.length === 0 ? (
            <div className="text-xs text-muted-foreground">
              Henüz uyarı yok. Uyarılar burada saatiyle listelenir.
            </div>
          ) : (
            <div className="flex flex-col gap-2 max-h-40 overflow-y-auto pr-1">
              {alertHistory.map((h) => (
                <div
                  key={h.ts}
                  className="flex items-center gap-2 px-3 py-2 rounded-md border border-border text-xs"
                >
                  <span className="font-bold">{stageLabel(h.stage)}</span>
                  <span className="flex-1 truncate text-muted-foreground">{h.text}</span>
                  <span className="font-mono text-[10px]">
                    {new Date(h.ts).toLocaleTimeString("tr-TR")}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="panel p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="hud-label">Yaklaşan Durak Anonsu</div>
          <span className="text-[11px] font-mono text-muted-foreground">BİLGİ</span>
        </div>
        <div className="rounded-md border border-border p-3">
          <div className="hud-label mb-1">Yaklaşan Durak</div>
          <div className="font-bold truncate">{announce ? announce.stopName : "—"}</div>
          {announce && (
            <div className="text-[11px] font-mono text-muted-foreground mt-1">
              {new Date(announce.ts).toLocaleTimeString("tr-TR")} · {announce.distanceM} M
            </div>
          )}
        </div>
      </div>
    </div>
  );

  // Hava durumu konumu: canlı yayın → son bilinen konum → güzergâhın ilk durağı.
  // Böylece şoför yayında olmasa da yolcu panelinde hava durumu görünür.
  const weatherPos = driver
    ? { lat: driver.lat, lng: driver.lng }
    : lastKnown
      ? { lat: lastKnown.lat, lng: lastKnown.lng }
      : baseStops[0]
        ? { lat: baseStops[0].lat, lng: baseStops[0].lng }
        : null;
  const weatherSubtitle = driver
    ? "Servisin bulunduğu noktanın anlık havası · Open-Meteo (ücretsiz)"
    : lastKnown
      ? "Şoför yayında değil · son bilinen servis konumuna göre · Open-Meteo"
      : "Şoför yayında değil · güzergâhın başlangıç noktasına göre · Open-Meteo";

  const foggy = useFog(weatherPos);

  const bilgiTab = (
    <div>
      <WeatherCard position={weatherPos} subtitle={weatherSubtitle} />
    </div>
  );

  const haritaTab = (
    <div className="relative h-[calc(100dvh-4rem-env(safe-area-inset-bottom))] min-h-[32rem] overflow-hidden bg-background">
      <div
        className={`absolute inset-x-0 top-0 overflow-hidden ${cockpitOn ? "bottom-0" : "bottom-[9.5rem]"}`}
      >
        <ClientOnly fallback={null}>
          <Suspense fallback={null}>
            <MapView
              stops={activeStops}
              selectedStopId={selectedStopId}
              busPosition={busPos}
              routePath={activeRoutePath}
              vehicle={driverVehicle}
              cockpitOn={cockpitOn}
              onCockpitChange={setCockpitOn}
              busHeading={driver?.heading ?? null}
              busSpeedKmh={driver?.speedKmh ?? null}
              foggy={foggy}
              stopEta={mapStopEta}
              active={tab === 0}
              className="h-full"
            />
          </Suspense>
        </ClientOnly>
      </div>
      <div
        onClick={() => setSpeedBig((v) => !v)}
        className={`absolute left-3 top-5 z-[500] flex flex-col items-center justify-center rounded-full border border-primary/50 bg-card/95 text-primary shadow-lg backdrop-blur cursor-pointer transition-all duration-200 ${speedBig ? "h-16 w-16" : "h-12 w-12"}`}
      >
        <span
          className={`font-black leading-none transition-all duration-200 ${speedBig ? "text-2xl" : "text-[20px]"}`}
        >
          {dataStale ? "—" : Math.round(driver?.speedKmh ?? 0)}
        </span>
        <span
          className={`font-bold uppercase leading-none transition-all duration-200 ${speedBig ? "text-xs" : "text-[8px]"}`}
        >
          km/s
        </span>
      </div>
      {!cockpitOn && <DriverInfoBadge />}
      <div
        className={`absolute inset-x-0 bottom-0 z-[510] h-[9.5rem] bg-card/98 ${cockpitOn ? "hidden" : ""} pt-3 shadow-[0_-12px_30px_oklch(0_0_0/0.25)]`}
      >
        <div className="mb-2 flex items-center justify-between px-4 text-[10px] font-mono text-muted-foreground">
          <span>
            {stops
              .filter((stop) => stop.kind === "stop")
              .findIndex((stop) => stop.id === selectedStopId) + 1 || 1}{" "}
            / {stops.filter((stop) => stop.kind === "stop").length}
          </span>
          <span className={status === "connected" && busPos ? "text-live" : ""}>
            {status === "connected" && busPos ? "CANLI" : "KONUM BEKLENİYOR"}
          </span>
        </div>
        <div
          ref={stopStripRef}
          className="flex touch-pan-x snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain px-4 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          onTouchStart={(event) => event.stopPropagation()}
          onTouchEnd={(event) => event.stopPropagation()}
        >
          {activeStops
            .filter((stop) => stop.kind === "stop")
            .map((stop) => {
              const index = stops
                .filter((item) => item.kind === "stop")
                .findIndex((item) => item.id === stop.id);
              const stopEtaResult = allStopEtas[stop.id];
              const stopEtaText = stopEtaResult ? formatEta(stopEtaResult.durationS) : null;
              const selected = stop.id === selectedStopId;
              return (
                <Button
                  key={stop.id}
                  type="button"
                  variant="ghost"
                  onClick={() => setSelectedStopId(stop.id)}
                  className={`h-[5.5rem] w-[78vw] max-w-[19rem] shrink-0 snap-center items-stretch justify-start rounded-lg px-4 py-3 text-left shadow-sm transition ${
                    selected
                      ? "border border-primary bg-card/90 ring-1 ring-primary/40 hover:bg-card/90 hover:text-foreground active:bg-card/90"
                      : "border border-border bg-secondary/70 hover:bg-card/60 hover:text-foreground active:bg-card/70"
                  }`}
                >
                  <span
                    className={`mt-1 h-12 w-1 shrink-0 rounded-full ${selected ? "bg-primary" : "bg-muted"}`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold">
                      {index + 1}. {stop.name}
                    </span>
                    <span className="mt-1 block text-lg font-black text-primary">
                      {stopEtaText ? `${stopEtaText.minutes} dk ${stopEtaText.secs} sn` : "—"}
                    </span>
                    <span className="block text-[10px] text-muted-foreground">
                      Tahmini varış süresi
                    </span>
                  </span>
                </Button>
              );
            })}
        </div>
      </div>
    </div>
  );

  const panes = [haritaTab, takipTab, radyoTab, uyariTab, bilgiTab];

  return (
    <div className="min-h-screen flex flex-col">
      {/* Sekme değiştirince radyo susmasın: ses öğesi her zaman DOM'da kalır. */}
      <audio ref={radioAudioRef} autoPlay playsInline className="hidden" />

      {/* YAPILACAKLAR3 #50: tek dokunuşla ilk kurulum */}
      {!onboarded && (
        <div className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center bg-background/95 backdrop-blur px-4 py-6">
          <div className="panel w-full max-w-md p-6">
            <div className="hud-label">Hoş geldin</div>
            <h2 className="text-2xl font-black mt-1">Servisi takip etmeye başla</h2>
            <p className="text-sm text-muted-foreground mt-2">
              Tek dokunuşla durağını seç, sesli uyarıları ve bildirimleri aç. Sonradan istediğin
              zaman değiştirebilirsin.
            </p>
            <div className="mt-5">
              <div className="hud-label mb-2">Durağın</div>
              <select
                value={selectedStopId ?? ""}
                onChange={(e) => setSelectedStopId(e.target.value)}
                className="w-full bg-input border border-border rounded-md px-3 py-3 text-lg font-semibold focus:outline-none focus:ring-2 focus:ring-primary"
              >
                {stops
                  .filter((s) => s.kind === "stop")
                  .map((s, i) => (
                    <option key={s.id} value={s.id}>
                      {i + 1}. {s.name}
                    </option>
                  ))}
              </select>
            </div>
            <button
              onClick={() => {
                enableRadio();
                void ensureNotificationPermission().then(setNotifyReady);
                try {
                  localStorage.setItem("acrob-onboarded", "1");
                } catch {
                  /* ignore */
                }
                setOnboarded(true);
              }}
              className="mt-5 w-full py-4 rounded-md bg-primary text-primary-foreground font-black text-lg tracking-wide hover:bg-primary/90 transition"
            >
              🔊🔔 Sesi ve Bildirimi Aç · Başla
            </button>
            <button
              onClick={() => {
                try {
                  localStorage.setItem("acrob-onboarded", "1");
                } catch {
                  /* ignore */
                }
                setOnboarded(true);
              }}
              className="mt-2 w-full py-2.5 rounded-md text-sm text-muted-foreground hover:text-foreground"
            >
              Şimdilik geç
            </button>
          </div>
        </div>
      )}

      <main
        className={`flex-1 w-full max-w-3xl mx-auto ${tab === 0 ? "overflow-hidden p-0" : "p-4 pb-28"}`}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <div className={`items-center justify-between mb-3 ${tab === 0 ? "hidden" : "flex"}`}>
          <div className="hud-label">{TABS[tab]!.label}</div>
          <div className="flex items-center gap-1.5">
            {TABS.map((t, i) => (
              <span
                key={t.id}
                className={`h-1.5 rounded-full transition-all ${
                  i === tab ? "w-5 bg-primary" : "w-1.5 bg-border"
                }`}
              />
            ))}
          </div>
        </div>
        {/* Tüm sekmeler DOM'da kalır: sekme değişince harita ve radyo sıfırlanmaz. */}
        {panes.map((pane, i) => (
          <div
            key={TABS[i]!.id}
            className={
              i === tab ? "animate-in fade-in slide-in-from-right-4 duration-200" : "hidden"
            }
          >
            {pane}
          </div>
        ))}
      </main>

      <nav className="fixed bottom-0 inset-x-0 z-40 border-t border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
        <div className="max-w-3xl mx-auto grid grid-cols-5">
          {TABS.map((t, i) => {
            const active = i === tab;
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setTab(i)}
                aria-current={active ? "page" : undefined}
                className="relative flex flex-col items-center gap-1 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground transition hover:text-foreground"
              >
                <Icon className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
                <span className={`truncate ${active ? "text-primary" : "text-foreground/80"}`}>
                  {t.label}
                </span>
                {t.id === "radyo" && radioLive && (
                  <span className="absolute top-1.5 right-1/2 translate-x-4 live-dot" />
                )}
              </button>
            );
          })}
        </div>
        <div className="h-[env(safe-area-inset-bottom)]" />
      </nav>
    </div>
  );
}

function DriverAlertPanel({
  connected,
  stop,
  send,
}: {
  connected: boolean;
  stop: Stop | null;
  send: (p: VoiceAlertPayload) => boolean;
}) {
  const [recording, setRecording] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const sendAbsent = () => {
    const ok = send({
      type: "alert",
      kind: "absent",
      text: `${stop?.name ?? "Durak"} durağındaki yolcu bugün gelmiyor.`,
      stopId: stop?.id ?? null,
      stopName: stop?.name ?? null,
      ts: Date.now(),
    });
    setErr(ok ? null : "Şoföre ulaşılamadı, servis çevrimdışı.");
    setInfo(ok ? "Şoföre 'ben yokum' uyarısı gönderildi." : null);
  };

  const startRec = async () => {
    setErr(null);
    setInfo(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = pickRecorderMime();
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mime || "audio/webm" });
        const audio = await blobToBase64(blob);
        const ok = send({
          type: "alert",
          kind: "voice",
          audio,
          mime: mime || "audio/webm",
          text: `${stop?.name ?? "Durak"} durağından sesli mesaj`,
          stopId: stop?.id ?? null,
          stopName: stop?.name ?? null,
          ts: Date.now(),
        });
        setErr(ok ? null : "Şoföre ulaşılamadı, servis çevrimdışı.");
        setInfo(ok ? "Sesli uyarı şoföre gönderildi." : null);
      };
      rec.start();
      recRef.current = rec;
      setRecording(true);
    } catch {
      setErr("Mikrofon izni verilmedi.");
    }
  };

  const stopRec = () => {
    recRef.current?.stop();
    recRef.current = null;
    setRecording(false);
  };

  return (
    <div className="panel p-5">
      <div className="hud-label mb-2">Şoföre Uyarı</div>
      <p className="text-xs text-muted-foreground mb-3">
        Mikrofona konuşarak şoföre erken uyarı gönder. Örn: "Ben bugün yokum, durağa uğrama."
      </p>
      <button
        onClick={recording ? stopRec : startRec}
        disabled={!connected}
        className={`w-full py-3 rounded-md font-bold tracking-wide transition disabled:opacity-40 disabled:cursor-not-allowed ${
          recording
            ? "bg-destructive text-destructive-foreground animate-pulse"
            : "bg-primary text-primary-foreground hover:bg-primary/90"
        }`}
      >
        {recording ? "⏹ KAYDI BİTİR VE GÖNDER" : "🎙 SESLİ UYARI GÖNDER"}
      </button>
      <button
        onClick={sendAbsent}
        disabled={!connected}
        className="mt-2 w-full py-2.5 rounded-md border border-border text-sm font-semibold hover:bg-muted/50 disabled:opacity-40 disabled:cursor-not-allowed"
      >
        🙅 Bugün Yokum (hızlı uyarı)
      </button>
      {!connected && (
        <div className="mt-3 text-xs text-muted-foreground">
          Servis çevrimdışı; şoför yayına başlayınca gönderebilirsiniz.
        </div>
      )}
      {info && <div className="mt-3 text-xs text-primary">{info}</div>}
      {err && <div className="mt-3 text-xs text-red-400">{err}</div>}
    </div>
  );
}

function Header({ right }: { right?: React.ReactNode }) {
  return (
    <header className="border-b border-border bg-card/50 backdrop-blur">
      <div className="max-w-7xl mx-auto px-4 py-4 flex items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-primary flex items-center justify-center text-lg glow-primary">
          🚐
        </div>
        <div className="flex-1">
          <h1 className="text-lg font-bold leading-tight">ACROB ELEKTROLAND</h1>
          <p className="text-xs text-muted-foreground font-mono tracking-wider">
            İNSAFSIZ KARA ARACI · SERVİS TAKİP
          </p>
        </div>
        {right}
      </div>
    </header>
  );
}

function StatusBadge({
  status,
  retry = 0,
  lastAttemptAt = 0,
  nowTick = 0,
  onRetry,
}: {
  status: LiveStatus;
  retry?: number;
  lastAttemptAt?: number;
  nowTick?: number;
  onRetry?: () => void;
}) {
  const map: Record<LiveStatus, { text: string; color: string; dot: string }> = {
    idle: { text: "Bekliyor", color: "bg-muted", dot: "bg-muted-foreground" },
    connecting: { text: "Bağlanıyor", color: "bg-secondary", dot: "bg-yellow-500 animate-pulse" },
    connected: { text: "Canlı", color: "bg-primary/20", dot: "bg-primary animate-pulse" },
    waiting: { text: "Şoför Yayında Değil", color: "bg-muted", dot: "bg-muted-foreground" },
    offline: { text: "Bağlantı Koptu", color: "bg-muted", dot: "bg-red-500" },
  };
  const s = map[status];
  // #54: "yayında değil" ile "bağlanılıyor" ayrımı + son deneme bilgisi
  const agoSec =
    lastAttemptAt && nowTick ? Math.max(0, Math.round((nowTick - lastAttemptAt) / 1000)) : null;
  const showRetry = Boolean(onRetry) && status !== "connected";
  return (
    <div className={`panel px-4 py-3 flex items-center gap-3 ${s.color}`}>
      <div className={`w-2.5 h-2.5 rounded-full ${s.dot}`} />
      <div className="flex flex-col leading-tight flex-1 min-w-0">
        <span className="text-sm font-semibold uppercase tracking-wider">
          {s.text}
          {status !== "connected" && retry > 0 ? ` · ${retry}. deneme` : ""}
        </span>
        <span className="text-[11px] font-mono text-muted-foreground truncate">
          {status !== "connected" && agoSec !== null ? `son deneme: ${agoSec} sn önce · ` : ""}
          {SERVICE_INFO.plate} · {SERVICE_INFO.driverName}
        </span>
      </div>
      {showRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="shrink-0 text-xs font-semibold uppercase tracking-wider px-3 py-2 rounded-md bg-secondary hover:bg-secondary/80 border border-border"
        >
          Tekrar dene
        </button>
      ) : null}
    </div>
  );
}
