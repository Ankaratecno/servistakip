import vanImage from "@/assets/servis-araci.webp";
import { usePassengerPush } from "@/components/PassengerPush";
import PassengerInfo from "@/components/PassengerInfo";
import PassengerRadio from "@/components/PassengerRadio";
import PassengerSheet from "@/components/PassengerSheet";
import { DEFAULT_VEHICLE, isVehicleId } from "@/lib/vehicles";
import { usePassedStops, useTrimmedRoutePath } from "@/lib/passed-stops";
import { readLastKnown, saveLastKnown, type LastKnownState } from "@/lib/pwa";
import { holdUpdate } from "@/lib/app-version";

import { createFileRoute, Link } from "@tanstack/react-router";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Info, Map, Radio } from "lucide-react";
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
import { getActiveStops, type Stop } from "@/lib/stops";
import { arrivalClock, getRoute, getRouteEta, formatEta, type RouteEtaResult } from "@/lib/routing";
import { loadTravelStats, type TravelStats } from "@/lib/travel-stats";
import { onSpeaking, speak } from "@/lib/voice-alert";
import { resumeSharedAudio, sharedAudioContext } from "@/lib/audio-context";
import { type StopAnnouncePayload } from "@/lib/announce";
import {
  playPassengerStopAnnouncement,
  preloadPassengerStopAnnouncements,
} from "@/lib/passenger-stop-audio";
import type { GuessBoardPayload, GuessBoardRow } from "@/lib/guess-game";
import {
  approachCue,
  ensureNotificationPermission,
  gentleChime,
  ingestApproach,
  initialApproachState,
  isApproachAlertOn,
  setApproachAlertOn,
  vibrate,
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
import { setNowPlaying, setPlaybackState, startSilentCarrier } from "@/lib/media-session";
import { onPushOpen } from "@/lib/push-open";
import type { MediaConnection } from "peerjs";
import DataSheet from "@/components/DataSheet";
import DriverInfoBadge from "@/components/DriverInfoBadge";
import { TELSIZ_MAX_MS, telsizCue, type TelsizSpeakerPayload } from "@/lib/telsiz";
import { MAX_SONG_BYTES, sendSong, type SongAckPayload } from "@/lib/song-request";
import PassengerTelsiz from "@/components/PassengerTelsiz";
import type { RosterPayload } from "@/lib/telsiz-codes";
import { applyDelta } from "@/lib/journey-log";
import type { DayLog, JourneyDeltaPayload, JourneyPayload } from "@/lib/journey-log";

const MapView = lazy(() => import("@/components/MapView"));
import { useFog } from "@/hooks/use-fog";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Servis Takip – Elektroland Defence" },
      {
        name: "description",
        content:
          "Servisin durağınıza kaç dakika sonra geleceğini canlı görün. Ankara güzergâhı, gerçek zamanlı konum ve hız takibi.",
      },
      { property: "og:title", content: "Servis Takip – Elektroland Defence" },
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

/** Şoförün geçtiği durak ve ROTA noktaları. */
interface DriverPassedPayload {
  type: "passed";
  ids: string[];
  ts: number;
}

/** Harita kodunun arka planda inmeye başlamasından önce giriş fotoğrafına tanınan süre. */
const MAP_PRELOAD_DELAY_MS = 1500;

function PassengerPage() {
  // Giriş ekranı ilk HTML'de gelir; servis fotoğrafı uygulama kodunu beklemez.
  // Harita kodu fotoğrafla yarışmasın diye biraz sonra arka planda indirilir.
  useEffect(() => {
    const id = window.setTimeout(() => {
      void import("@/components/MapView");
    }, MAP_PRELOAD_DELAY_MS);
    return () => window.clearTimeout(id);
  }, []);
  return <PassengerGate />;
}

function PassengerGate() {
  const [entered, setEntered] = useState(false);

  if (entered) return <PassengerApp onBack={() => setEntered(false)} />;

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main className="flex-1 flex flex-col items-center px-4 pt-12 pb-8">
        <div className="w-full max-w-sm text-center">
          <img
            src={vanImage}
            alt="Elektroland Defence servis aracı"
            width={720}
            height={308}
            fetchPriority="high"
            className="mx-auto h-auto w-full max-w-[340px]"
          />
          <h2 className="mt-[60px] text-base font-bold">{SERVICE_INFO.vehicle}</h2>
          <div className="mt-3 inline-block rounded-md border border-border bg-card px-4 py-1.5 font-mono text-sm font-bold tracking-wider text-muted-foreground">
            {SERVICE_INFO.plate}
          </div>
          <button
            type="button"
            onClick={() => setEntered(true)}
            className="mt-7 w-full rounded-xl bg-primary py-4 text-base font-bold tracking-wide text-primary-foreground transition hover:bg-primary/90 glow-primary"
          >
            SERVİSİ TAKİP ET
          </button>
          <div className="mt-7 flex justify-center gap-6 text-xs">
            <Link to="/driver" className="text-muted-foreground hover:text-primary">
              → Şoför Girişi
            </Link>
            <Link to="/admin" className="text-muted-foreground hover:text-primary">
              → Durak Yönetimi
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}

function PassengerApp({ onBack }: { onBack: () => void }) {
  const [baseStops, setBaseStops] = useState<Stop[]>([]);
  // Şoförün o sabah yayınladığı aktif güzergâh (atlanan duraklar çıkarılmış)
  const [driverStops, setDriverStops] = useState<Stop[] | null>(null);
  // Şoförün bildirdiği geçilen noktalar (sefere sonradan katılınca geriden başlanmaz)
  const [driverPassed, setDriverPassed] = useState<string[] | null>(null);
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
  // Şoförün gerçek seferlerinden öğrenilmiş durak arası süreler (son 5 günün ortalaması).
  const [travelStats, setTravelStats] = useState<TravelStats | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadTravelStats().then((stats) => {
      if (!cancelled) setTravelStats(stats);
    });
    return () => {
      cancelled = true;
    };
  }, []);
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
  const radioMeterRef = useRef<MediaStreamAudioSourceNode | null>(null);
  /** Çubukların ortak girişi: radyo yayını, şoförün özel sesi ve yolcunun kendi sesi. */
  const meterInRef = useRef<GainNode | null>(null);
  const [voiceBars, setVoiceBars] = useState(false);
  const getMeterInput = (): GainNode | null => {
    const ctx = sharedAudioContext();
    if (!ctx) return null;
    if (!meterInRef.current || meterInRef.current.context !== ctx) {
      const meter = ctx.createAnalyser();
      meter.fftSize = 128;
      meter.smoothingTimeConstant = 0.7;
      const input = ctx.createGain();
      input.connect(meter);
      meterInRef.current = input;
      setRadioAnalyser(meter);
    }
    return meterInRef.current;
  };
  const [radioAnalyser, setRadioAnalyser] = useState<AnalyserNode | null>(null);
  const [roster, setRoster] = useState<RosterPayload | null>(null);
  const [privateFrom, setPrivateFrom] = useState<string | null>(null);
  // Yolcu telsizde konuşurken kendi sesi yayından geri gelir; yankı olmasın diye radyosu susar.
  const selfTalkingRef = useRef(false);
  const [radioStreamOk, setRadioStreamOk] = useState(false);
  const radioStreamOkRef = useRef(false);
  radioStreamOkRef.current = radioStreamOk;
  const radioOnRef = useRef(false);
  radioOnRef.current = radioOn;
  // Yolcu bir kez sesi açmayı seçtiyse artık aç/kapat düğmesi gösterilir.
  const [radioTouched, setRadioTouched] = useState(false);
  const radioLiveRef = useRef(false);
  const duckRef = useRef(false);
  const applyRadioRef = useRef<() => void>(() => {});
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
  const passedIds = usePassedStops(stops, busPos, null, {
    speedKmh: driver?.speedKmh ?? null,
    external: driverPassed,
  });
  const activeStops = useMemo(() => stops.filter((s) => !passedIds.has(s.id)), [stops, passedIds]);
  const lastPassed = useMemo(() => {
    for (let i = stops.length - 1; i >= 0; i--) {
      const s = stops[i]!;
      if (passedIds.has(s.id)) return { lat: s.lat, lng: s.lng };
    }
    return null;
  }, [stops, passedIds]);
  const activeRoutePath = useTrimmedRoutePath(routePath, busPos, 1200, lastPassed);
  const rawVehicle = driver?.vehicle;
  const driverVehicle = isVehicleId(rawVehicle) ? rawVehicle : DEFAULT_VEHICLE;
  // Telsizde konuşan kişi: plaka rozeti konuşma boyunca adı ve durağı gösterir.
  const [speaker, setSpeaker] = useState<TelsizSpeakerPayload | null>(null);
  useEffect(() => {
    if (!speaker) return;
    // "Bitti" paketi kaybolursa rozet takılı kalmasın.
    const id = window.setTimeout(() => setSpeaker(null), TELSIZ_MAX_MS + 8000);
    return () => window.clearTimeout(id);
  }, [speaker]);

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
          | DriverPassedPayload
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
        if ((p as { type?: string })?.type === "roster") {
          setRoster(p as unknown as RosterPayload);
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
        } else if ((p as { type?: string })?.type === "telsiz-speaker") {
          const s = p as unknown as TelsizSpeakerPayload;
          setSpeaker(s.who ? s : null);
        } else if (p?.type === "route") {
          const incoming = (p as DriverRoutePayload).stops;
          if (Array.isArray(incoming) && incoming.length >= 2) setDriverStops(incoming);
        } else if (p?.type === "passed") {
          const ids = (p as DriverPassedPayload).ids;
          if (Array.isArray(ids)) setDriverPassed(ids.filter((id) => typeof id === "string"));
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
      // Şoförün özel konuşması: radyo yayınından ayrı gelir, radyo çağrısını kapatmaz.
      if ((call.metadata as { type?: string } | undefined)?.type === "telsiz-private") {
        try {
          call.answer();
        } catch {
          /* ignore */
        }
        // Tarayıcılar uzak sesi yalnız Web Audio'ya bağlanınca susturur; sessiz bir oynatıcı da tutulur.
        const fromLabel = (call.metadata as { from?: string } | undefined)?.from;
        setPrivateFrom(typeof fromLabel === "string" ? fromLabel.slice(0, 60) : "Kaptan (0600)");
        const holder = new Audio();
        holder.muted = true;
        holder.setAttribute("playsinline", "");
        let node: MediaStreamAudioSourceNode | null = null;
        call.on("stream", (stream) => {
          holder.srcObject = stream;
          const ctx = sharedAudioContext();
          try {
            if (!ctx) throw new Error("ses yok");
            node = ctx.createMediaStreamSource(stream);
            node.connect(ctx.destination);
            const meterIn = getMeterInput();
            if (meterIn) node.connect(meterIn);
            setVoiceBars(true);
          } catch {
            holder.muted = false;
          }
          void holder.play().catch(() => undefined);
          // Özel konuşma sürerken çalan radyo kısılır.
          duckRef.current = true;
          applyRadioRef.current();
        });
        let closed = false;
        const done = () => {
          if (closed) return;
          closed = true;
          duckRef.current = false;
          applyRadioRef.current();
          setVoiceBars(false);
          setPrivateFrom(null);
          // Özel konuşma bitince genel kanaldaki gibi "dı-lı-lı" kapanış sesi çalar.
          const cueCtx = sharedAudioContext();
          if (node && cueCtx) telsizCue(cueCtx, cueCtx.destination, true);
          node?.disconnect();
          node = null;
          holder.pause();
          holder.srcObject = null;
        };
        call.on("close", done);
        call.on("error", done);
        return;
      }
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
        // Ses çubukları için yayındaki gerçek ses ölçülür (hoparlöre bağlanmaz).
        try {
          const ctx = sharedAudioContext();
          if (ctx) {
            radioMeterRef.current?.disconnect();
            const source = ctx.createMediaStreamSource(stream);
            const meterIn = getMeterInput();
            if (meterIn) source.connect(meterIn);
            radioMeterRef.current = source;
          }
        } catch {
          /* ölçüm yoksa hazır animasyon oynar */
        }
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
    el.muted = !radioOnRef.current || selfTalkingRef.current;
    if (radioOnRef.current) void el.play().catch(() => undefined);
  };

  applyRadioRef.current = applyRadioVolume;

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
    // Yalnızca sıradaki noktalar verilir: süre geride kalan duraklara geri dönmez.
    getRouteEta(from, activeStops, selectedStop.id, travelStats).then((r) => {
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
  }, [driver?.lat, driver?.lng, selectedStop?.id, activeStops, travelStats]);

  // Harita altındaki durak akışı için tüm durakların kalan sürelerini canlı hesapla.
  useEffect(() => {
    if (!driver || activeStops.length === 0) {
      setAllStopEtas({});
      return;
    }
    let cancelled = false;
    const from = { lat: driver.lat, lng: driver.lng };
    const realStops = activeStops.filter((stop) => stop.kind === "stop");
    void Promise.all(
      realStops.map(
        async (stop) =>
          [stop.id, await getRouteEta(from, activeStops, stop.id, travelStats)] as const,
      ),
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
  }, [driver?.lat, driver?.lng, activeStops, travelStats]);

  const etaText = eta ? formatEta(eta.durationS) : null;
  // Tahmini varış saati: süre her güncellendiğinde yeniden hesaplanır.
  const arrivalText = useMemo(() => (eta ? arrivalClock(eta.durationS) : null), [eta]);

  // #58: harita pinlerinde gösterilecek kalan süre balonları (seçili durak)
  const mapStopEta = useMemo(
    () => (selectedStopId && etaText ? { [selectedStopId]: etaText.text } : {}),
    [selectedStopId, etaText],
  );

  // --- 9. madde + D bölümü: ETA tabanlı "Servis Geliyor" uyarısı (5 dk / 2 dk / kapıda) ---
  const [alertOn, setAlertOn] = useState(true);
  const [approachStage, setApproachStage] = useState<ApproachStage>("far");
  const approachRef = useRef(initialApproachState());
  const [etaLocal, setEtaLocal] = useState(false);
  const alertTrendRef = useRef(initialTrendState());

  useEffect(() => {
    setAlertOn(isApproachAlertOn());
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

    // Uygulama açıkken nazik işaret: 2 dakikada tek bip + kısa titreşim; kart nabzı ayrıca çizilir.
    const cue = approachCue(ev.stage);
    if (cue.vibrateMs !== null) vibrate(cue.vibrateMs);
    if (cue.chime) gentleChime();
    const stopName = selectedStop.name;
    const stage = ev.stage;
    window.setTimeout(
      () =>
        void playPassengerStopAnnouncement(stopName, stage, (playing) => {
          duckRef.current = playing;
          applyRadioVolume();
        }),
      cue.chime ? 700 : 0,
    );
  }, [eta?.distanceM, eta?.durationS, selectedStop?.id, alertOn]);

  // --- Sekmeli yolcu paneli (kaydırmalı) ---
  const TABS = [
    { id: "servis", label: "Servis", icon: Map },
    { id: "radyo", label: "Telsiz & Radyo", icon: Radio },
    { id: "bilgi", label: "Durak & Bilgi", icon: Info },
  ] as const;
  // Bildirim kaydı ve yoklama: alt kart ile Bilgi sekmesi aynı durumu kullanır.
  const push = usePassengerPush(selectedStop, riderName, status === "connected");
  // "Servisteyim / Gelmeyeceğim" cevabı canlı hattan şoföre de gider.
  const answer = push.attendance;
  useEffect(() => {
    if (!presenceRef.current) return;
    presenceRef.current = { ...presenceRef.current, attendance: answer, ts: Date.now() };
    const conn = connRef.current;
    if (!conn?.open) return;
    try {
      conn.send(presenceRef.current);
    } catch {
      /* ignore */
    }
  }, [answer, selectedStopId, stops]);
  const [sheetPeek, setSheetPeek] = useState(0);
  const onSheetPeek = useCallback((px: number) => setSheetPeek(px), []);
  const routeStops = useMemo(() => stops.filter((stop) => stop.kind === "stop"), [stops]);
  const sheetStopEta = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [id, result] of Object.entries(allStopEtas)) {
      const value = formatEta(result.durationS);
      const left = value.minutes > 0 ? `${value.minutes} dk` : `${value.secs} sn`;
      out[id] = `${left} · ${arrivalClock(result.durationS)}`;
    }
    return out;
  }, [allStopEtas]);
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

  // Tarayıcı dokunuş olmadan ses açtırmaz: yolcu ekrana ilk dokunduğunda radyo ve telsiz
  // sesi kendiliğinden açılır. Yolcu sesi kendi kapattıysa bir daha zorla açılmaz.
  const radioOffByUserRef = useRef(false);
  const enableRadioRef = useRef(enableRadio);
  enableRadioRef.current = enableRadio;
  useEffect(() => {
    if (radioOn) return;
    const unlock = () => {
      if (!radioOffByUserRef.current) enableRadioRef.current();
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, [radioOn]);

  // Kilit ekranı kartı ve arka plan sesi: sessiz taşıyıcı ekran kapalıyken de oturumu açık tutar.
  useEffect(() => startSilentCarrier(), []);

  // Bildirime dokunarak gelen yolcuda ses dokunuş beklemeden açılır; tarayıcı yine de
  // engellerse ilk dokunuşta açılır.
  useEffect(
    () =>
      onPushOpen(() => {
        if (radioOffByUserRef.current) return;
        enableRadioRef.current();
        window.addEventListener(
          "pointerdown",
          () => {
            if (!radioOffByUserRef.current) enableRadioRef.current();
          },
          { once: true },
        );
      }),
    [],
  );

  const radyoTab = (
    <PassengerRadio
      radio={radio}
      live={radioLive}
      on={radioOn}
      streamOk={radioStreamOk}
      touched={radioTouched}
      volume={radioVolume}
      onToggle={() => {
        if (radioOn) {
          radioOffByUserRef.current = true;
          setRadioOn(false);
        } else enableRadio();
      }}
      onVolume={setRadioVolume}
      onSong={(file) => void sendSongFile(file)}
      songPct={songPct}
      songMsg={songMsg}
      analyser={radioAnalyser}
      barsOn={(radioOn && radioStreamOk) || voiceBars}
    >
      <PassengerTelsiz
        onTalking={(on) => {
          holdUpdate("telsiz", on);
          selfTalkingRef.current = on;
          applyRadioVolume();
          setVoiceBars(on);
        }}
        meterInput={getMeterInput}
        peerRef={peerRef}
        connRef={connRef}
        connected={status === "connected"}
        label={riderName.trim() || (selectedStop ? `${selectedStop.name} yolcusu` : "Yolcu")}
        name={riderName.trim()}
        stopName={selectedStop?.name ?? ""}
        radioOn={radioOn}
        roster={roster}
        incomingFrom={privateFrom}
      />
    </PassengerRadio>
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
  const foggy = useFog(weatherPos);

  const bilgiTab = (
    <PassengerInfo
      status={status}
      onRetry={retryNow}
      weatherPosition={weatherPos}
      stops={routeStops}
      selectedStopId={selectedStopId}
      onSelectStop={setSelectedStopId}
      riderName={riderName}
      onRiderName={(name) => {
        setRiderName(name);
        try {
          localStorage.setItem("acrob-rider-name", name.trim());
        } catch {
          /* ignore */
        }
      }}
      big={driveMode}
      onBig={(next) => {
        setDriveMode(next);
        try {
          localStorage.setItem("acrob-drive-mode", next ? "1" : "0");
        } catch {
          /* ignore */
        }
      }}
      alertOn={alertOn}
      onAlertOn={(next) => {
        setAlertOn(next);
        setApproachAlertOn(next);
      }}
    />
  );

  const haritaTab = (
    <div className="relative h-full min-h-0 overflow-hidden bg-background">
      <div
        className="absolute inset-0 overflow-hidden"
        style={{ "--map-bottom-inset": `${sheetPeek}px` } as React.CSSProperties}
      >
        <ClientOnly fallback={null}>
          <Suspense fallback={null}>
            <MapView
              stops={activeStops}
              selectedStopId={selectedStopId}
              busPosition={busPos}
              routePath={activeRoutePath}
              vehicle={driverVehicle}
              cockpitButton={false}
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
      <DriverInfoBadge speaker={status === "connected" ? speaker : null} />
      <PassengerSheet
        stops={routeStops}
        passedIds={passedIds}
        selectedStopId={selectedStopId}
        onSelectStop={setSelectedStopId}
        eta={etaText}
        arrival={arrivalText}
        stopEtaText={sheetStopEta}
        live={status === "connected" && busPos !== null}
        connecting={status === "connecting"}
        big={driveMode}
        push={push}
        urgent={
          status === "connected" && busPos !== null && alertOn && approachCue(approachStage).pulse
        }
        onPeekHeight={onSheetPeek}
      />
    </div>
  );

  const panes = [haritaTab, radyoTab, bilgiTab];

  return (
    <div className="mobile-app-shell">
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
                // Bildirim kaydı da burada açılır: 22:00 / 17:00 yoklaması ve hareket
                // bildirimi için alt karttaki zile ayrıca basmak gerekmez.
                if (selectedStop) void push.run("enable");
                else void ensureNotificationPermission();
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
        className="mobile-app-main w-full max-w-3xl mx-auto"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        {/* Tüm sekmeler DOM'da kalır: sekme değişince harita ve radyo sıfırlanmaz. */}
        {panes.map((pane, i) => (
          <div
            key={TABS[i]!.id}
            className={
              i === tab
                ? i === 0
                  ? "h-full min-h-0 animate-in fade-in duration-200"
                  : "h-full min-h-0 overflow-hidden animate-in fade-in slide-in-from-right-4 duration-200"
                : "hidden"
            }
          >
            {pane}
          </div>
        ))}
      </main>

      <nav className="mobile-app-nav z-40 border-t border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
        <div className="max-w-3xl mx-auto grid grid-cols-3">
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

function Header({ right }: { right?: React.ReactNode }) {
  return (
    <header className="border-b border-border bg-card/50 backdrop-blur">
      <div className="max-w-7xl mx-auto px-4 py-4 flex items-center gap-3">
        <h1 className="flex-1 min-w-0 truncate text-base font-bold leading-tight">
          ELEKTROLAND DEFENCE{" "}
          <span className="text-xs font-normal tracking-wider text-muted-foreground">
            · SERVİS TAKİP
          </span>
        </h1>
        {right}
      </div>
    </header>
  );
}
