import DriverSheet from "@/components/DriverSheet";
import { startSilentCarrier } from "@/lib/media-session";
import DriverPush from "@/components/DriverPush";
import {
  flushTravelQueue,
  ingestTravelFix,
  initialTravelState,
  queuedTravelCount,
  sendTravelRecord,
  type QueueResult,
} from "@/lib/travel-learning";
import { beginTrip, endTrip, readTrip, saveTripPlan } from "@/lib/trip-session";
import DriverSessionAlert from "@/components/DriverSessionAlert";
import { loadResume, saveResume, clearResume, type ResumePoint } from "@/lib/resume";
import Garage from "@/components/Garage";
import { readVehicle, saveVehicle, type VehicleId } from "@/lib/vehicles";
import { clearStoredPassed, usePassedStops, useTrimmedRoutePath } from "@/lib/passed-stops";
import { createFileRoute, Link } from "@tanstack/react-router";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bell, BusFront, Gauge, Map as MapIcon, Radio, Route as RouteIcon } from "lucide-react";
import Peer, { type DataConnection } from "peerjs";
import {
  PEER_OPTIONS,
  reconnectDelay,
  PING_INTERVAL_MS,
  PONG_TIMEOUT_MS,
  watchIceState,
  tryIceRestart,
  checkTurnReachable,
  readConnectionQuality,
  type RelayStatus,
  type PingPayload,
  type PongPayload,
} from "@/lib/peer-config";
import { keepScreenAwake, releaseScreenAwake } from "@/lib/wake-lock";
import { ClientOnly } from "@/components/ClientOnly";
import { holdUpdate } from "@/lib/app-version";
import { Button } from "@/components/ui/button";
import { DRIVER_PEER_ID, SERVICE_INFO } from "@/lib/service-config";
import {
  driverAccessToken,
  driverSignIn,
  driverSignOut,
  hasDriverSession,
  onDriverSessionLost,
} from "@/lib/driver-auth";
import { getStops, resolveRoute, type Stop } from "@/lib/stops";
import {
  absenceText,
  absentFromList,
  absentFromRiders,
  mergeAbsent,
  nextAbsence,
} from "@/lib/stop-riders";
import { pushRequest } from "@/lib/web-push";
import { formatEta, getRoute, getRouteEta, type RouteEtaResult } from "@/lib/routing";
import {
  beep,
  playBase64Audio,
  squelchClose,
  squelchOpen,
  type VoiceAlertPayload,
} from "@/lib/voice-alert";

/** "Bugün yokum" uyarısı: ses üretmeden sadece kısa bip + kapanış cızırtısı. */
function playAbsentAlert() {
  beep();
  window.setTimeout(() => beep(), 320);
  window.setTimeout(() => squelchClose(), 700);
}
import type { RadioStatePayload } from "@/lib/radio";
import type { RadioAckPayload, RadioRequestPayload } from "@/lib/radio";
import { ingestSongPacket } from "@/lib/song-request";
import { groupRiders, toRoster, upsertRider, type PresencePayload, type Rider } from "@/lib/riders";
import type { RosterPayload } from "@/lib/telsiz-codes";
import {
  mergeBoard,
  type GuessBoardPayload,
  type GuessBoardRow,
  type GuessScorePayload,
} from "@/lib/guess-game";
import {
  audioStats,
  callPeer,
  clearCalls,
  forgetPeer,
  markAudioOk,
  reconcileCalls,
} from "@/lib/radio-calls";
import {
  ingestStopDistance,
  initialAnnounceState,
  resetAnnounce,
  type StopAnnouncePayload,
} from "@/lib/announce";
import {
  announceDistanceM,
  effectiveDistanceM,
  etaSeconds,
  headingAgrees,
  ingestTrend,
  initialTrendState,
  nextStop as pickNextStop,
} from "@/lib/route-progress";
import { ingestAutoAnnounce, initialAutoAnnounceState } from "@/lib/auto-stop-announce";
import { ingestDepartureGreeting, initialDepartureGreetingState } from "@/lib/departure-greeting";
import DataSheet from "@/components/DataSheet";
import DriverInfoBadge from "@/components/DriverInfoBadge";
import type { TelsizSpeakerPayload } from "@/lib/telsiz";
import WeatherCard from "@/components/WeatherCard";
import {
  ARRIVAL_RADIUS_M,
  addDriving,
  closeSession,
  clearDay,
  diffDay,
  distanceM,
  flushDay,
  loadDay,
  openSession,
  recordArrival,
  saveDayBatched,
  todayKey,
  type DayLog,
  type JourneyDeltaPayload,
  type JourneyPayload,
} from "@/lib/journey-log";

import {
  avgSpeedKmh,
  loadStats,
  resetStats,
  saveStats,
  EMPTY_STATS,
  ingestFix,
  initialFilterState,
  type FilterState,
  type TripStats,
} from "@/lib/trip-stats";

/** #69: "yayın açık kalsın" niyeti — sayfa yenilense bile otomatik geri döner. */
const LIVE_WANT_KEY = "acrob-live-want";

const DRIVER_TABS = [
  { id: "harita", label: "Servis", icon: MapIcon },
  { id: "radyo", label: "Telsiz & Radyo", icon: Radio },
  { id: "bilgi", label: "Durak & Bilgi", icon: RouteIcon },
] as const;

const MapView = lazy(() => import("@/components/MapView"));
const DriverRadio = lazy(() => import("@/components/DriverRadio"));
import { useFog } from "@/hooks/use-fog";

export const Route = createFileRoute("/driver")({
  head: () => ({
    meta: [
      { title: "Şoför Paneli – Elektroland Defence" },
      {
        name: "description",
        content: "Servis şoförü kontrol paneli. Plaka doğrulaması ile konum yayınını başlatın.",
      },
      { property: "og:title", content: "Şoför Paneli – Elektroland Defence" },
      {
        property: "og:description",
        content: "06 FNJ 165 servis aracı için konum yayını ve şoför kontrol paneli.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: () => (
    <ClientOnly
      fallback={
        <div className="min-h-screen flex items-center justify-center text-muted-foreground">
          Yükleniyor...
        </div>
      }
    >
      <DriverGate />
    </ClientOnly>
  ),
});

function DriverGate() {
  // Harita kodu giriş ekranındayken arka planda indirilir; harita açılınca beklenmez.
  useEffect(() => {
    void import("@/components/MapView");
  }, []);
  const [unlocked, setUnlocked] = useState(() => hasDriverSession());
  const [justUnlocked, setJustUnlocked] = useState(false);
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (unlocked)
    return (
      <DriverApp
        openGarageOnStart={justUnlocked}
        onSignOut={() => {
          driverSignOut();
          setUnlocked(false);
        }}
      />
    );

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await driverSignIn(email, pw);
            setPw("");
            setJustUnlocked(true);
            setUnlocked(true);
          } catch (error) {
            setErr(error instanceof Error ? error.message : "Giriş yapılamadı.");
          } finally {
            setBusy(false);
          }
        }}
        className="panel p-8 w-full max-w-sm"
      >
        <div className="hud-label mb-2">Şoför Girişi</div>
        <h1 className="text-lg font-bold mb-6">{SERVICE_INFO.driverName}</h1>
        <label className="hud-label block mb-2" htmlFor="driver-email">
          E-posta
        </label>
        <input
          id="driver-email"
          name="email"
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setErr(null);
          }}
          className="w-full bg-input border border-border rounded-md px-4 py-3 mb-4 focus:outline-none focus:ring-2 focus:ring-primary"
        />
        <label className="hud-label block mb-2" htmlFor="driver-pw">
          Şifre
        </label>
        <input
          id="driver-pw"
          name="password"
          type="password"
          required
          autoComplete="current-password"
          value={pw}
          onChange={(e) => {
            setPw(e.target.value);
            setErr(null);
          }}
          className="w-full bg-input border border-border rounded-md px-4 py-3 font-mono focus:outline-none focus:ring-2 focus:ring-primary"
        />
        {err && <div className="mt-3 text-sm text-red-400">{err}</div>}
        <button
          type="submit"
          disabled={busy}
          className="mt-6 w-full bg-primary text-primary-foreground font-bold py-3 rounded-md hover:bg-primary/90 transition disabled:opacity-60"
        >
          {busy ? "KONTROL EDİLİYOR…" : "GİRİŞ"}
        </button>
        <Link to="/" className="hud-label block mt-4 text-center hover:text-primary">
          ← Ana Sayfa
        </Link>
      </form>
    </div>
  );
}

/** Yolculara giden canlı konum paketi (YAPILACAKLAR3 #1/#2: fixTs + ageMs). */
interface PositionPayload {
  type: "position";
  lat: number;
  lng: number;
  speedKmh: number;
  avgSpeedKmh: number;
  totalKm: number;
  maxSpeedKmh: number;
  heading: number | null;
  plate: string;
  vehicle: VehicleId;
  accuracyM: number;
  calibrating: boolean;
  fixTs: number;
  ageMs: number;
  ts: number;
}

/**
 * Yolcu sayısı: bağlantı nesnesi değil, benzersiz yolcu kimliği sayılır.
 * Aynı yolcu kopup yeniden bağlandığında eski (kapanmış) bağlantılar sayıya
 * girmesin diye hem kapalı bağlantılar elenir hem de peer kimliği tekilleştirilir.
 */
function countLivePeers(conns: Iterable<{ peer: string; open?: boolean }>): number {
  const ids = new Set<string>();
  for (const c of conns) if (c.open !== false) ids.add(c.peer);
  return ids.size;
}

function DriverApp({
  openGarageOnStart,
  onSignOut,
}: {
  openGarageOnStart: boolean;
  onSignOut: () => void;
}) {
  const [vehicle, setVehicle] = useState<VehicleId>(() => readVehicle());
  const vehicleRef = useRef(vehicle);
  vehicleRef.current = vehicle;
  const [cockpitOn, setCockpitOn] = useState(false);
  const cockpitOnRef = useRef(false);
  cockpitOnRef.current = cockpitOn;
  const [garageOpen, setGarageOpen] = useState(openGarageOnStart);
  const stopStripRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState(2);
  const [sheetPeek, setSheetPeek] = useState(0);
  const onSheetPeek = useCallback((px: number) => setSheetPeek(px), []);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipeBlockedRef = useRef(false);
  const [plate] = useState(SERVICE_INFO.plate);
  const [running, setRunning] = useState(false);
  // Sefer sürerken yeni sürüm sayfayı yenilemez (yayın kesilmesin); sefer bitince uygulanır.
  useEffect(() => {
    holdUpdate("sefer", running);
    return () => holdUpdate("sefer", false);
  }, [running]);
  const [error, setError] = useState<string | null>(null);
  const [position, setPosition] = useState<GeolocationPosition | null>(null);
  const [peerReady, setPeerReady] = useState(false);
  const [awake, setAwake] = useState(false);
  const [gpsWarn, setGpsWarn] = useState<string | null>(null);
  const [connCount, setConnCount] = useState(0);
  // Hangi durakta kaç yolcu takip ediyor (yolcunun seçtiği durak bilgisi)
  const [riders, setRiders] = useState<Rider[]>([]);
  // Tüm noktalar listelenir; durak yönetiminde tiki kaldırılmış olanlar
  // burada varsayılan olarak "ATLANDI" gelir ama şoför gerektiğinde tek dokunuşla
  // güzergâha geri alabilir (admin paneline uğramadan).
  const [allStops] = useState<Stop[]>(() => getStops());
  // Bitirilmemiş bugünkü sefer: sayfa yenilense de aynı kimlik ve aynı planla sürer.
  const [savedTrip] = useState(() => readTrip());
  const [startStopId, setStartStopId] = useState<string>(() =>
    savedTrip && allStops.some((s) => s.id === savedTrip.startStopId) ? savedTrip.startStopId : "",
  );
  const [skipped, setSkipped] = useState<Set<string>>(() =>
    savedTrip
      ? new Set(savedTrip.skipped.filter((id) => allStops.some((s) => s.id === id)))
      : new Set(allStops.filter((s) => !s.active).map((s) => s.id)),
  );
  const planRef = useRef({ startStopId, skipped });
  planRef.current = { startStopId, skipped };
  const [tripId, setTripId] = useState(savedTrip?.id ?? "");
  // Sefer bitirilince artar: geçilen duraklar baştan başlar.
  const [tripEpoch, setTripEpoch] = useState(0);
  // Şoför oturumu düştüyse kayıtlar telefonda bekler ve uyarı çıkar.
  const [sessionLost, setSessionLost] = useState(false);
  const [queuedRecords, setQueuedRecords] = useState(0);
  const riderGroups = useMemo(
    () =>
      groupRiders(
        riders,
        allStops.map((s) => s.id),
      ),
    [riders, allStops],
  );
  const [routePath, setRoutePath] = useState<[number, number][] | null>(null);
  const [selectedMapStopId, setSelectedMapStopId] = useState<string | null>(null);
  const [mapStopEtas, setMapStopEtas] = useState<Record<string, RouteEtaResult>>({});
  const [stats, setStats] = useState<TripStats>(EMPTY_STATS);
  const [liveSpeed, setLiveSpeed] = useState(0);
  const [liveHeading, setLiveHeading] = useState<number | null>(null);
  const [alerts, setAlerts] = useState<VoiceAlertPayload[]>([]);
  // Okunmamış yolcu uyarısı sayısı (Uyarı sekmesinde rozet olarak gösterilir)
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  // Sürüş sırasında pencere açmak yerine kısa bir alt bant gösterilir
  const [alertToast, setAlertToast] = useState<VoiceAlertPayload | null>(null);
  const tabRef = useRef(0);
  tabRef.current = tab;
  const toastTimerRef = useRef<number | null>(null);
  // Sefer boyunca kilit ekranı kartı ve arka plan sesi açık kalır.
  useEffect(() => (running ? startSilentCarrier() : undefined), [running]);
  // Uyarı sekmesi açıldığında rozet sıfırlanır
  useEffect(() => {
    if (tab === 2) setUnreadAlerts(0);
  }, [tab]);
  const [day, setDay] = useState<DayLog | null>(null);
  const dayRef = useRef<DayLog | null>(null);
  const lastIdleTsRef = useRef<number>(0);
  const [autoStart, setAutoStart] = useState(
    () => localStorage.getItem("acrob-auto-start") !== "0",
  );
  const autoStartRef = useRef(autoStart);
  autoStartRef.current = autoStart;
  const runningRef = useRef(false);
  // Gerçek durak süresi öğrenimi: her seferin kendi kimliği ve varış durumu.
  const travelRef = useRef(initialTravelState());
  const travelTripRef = useRef(savedTrip?.id ?? "");
  /** Bugünkü seferi sürdürür; yoksa (ilk başlatma ya da yeni gün) yenisini açar. */
  const syncTrip = () => {
    const trip = beginTrip(planRef.current);
    if (trip.id === travelTripRef.current) return;
    travelTripRef.current = trip.id;
    travelRef.current = initialTravelState();
    setTripId(trip.id);
  };
  const noteQueue = (result: QueueResult) => {
    setQueuedRecords(queuedTravelCount());
    if (result === "session") setSessionLost(true);
  };
  const flushQueue = () => void flushTravelQueue(driverAccessToken).then(noteQueue);
  useEffect(() => onDriverSessionLost(() => setSessionLost(true)), []);
  useEffect(() => {
    if (!running) return;
    // Önceki kopmadan kalan kayıtlar; gece boyu açık kalan sayfada yeni günün seferi.
    flushQueue();
    const id = window.setInterval(syncTrip, 60_000);
    window.addEventListener("online", flushQueue);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("online", flushQueue);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);
  // Başlangıç durağı ve atlanan duraklar seferle birlikte saklanır.
  useEffect(() => {
    if (running && tripId) saveTripPlan(startStopId, skipped);
  }, [running, tripId, startStopId, skipped]);
  const prevChargingRef = useRef<boolean | null>(null);
  const idRetryRef = useRef(0);
  const startRef = useRef<() => void>(() => undefined);

  // --- Otomatik durak anonsları ---
  // Durak tahmini oyunu sıralaması (şoför derler, yolculara dağıtır)
  const guessBoardRef = useRef<GuessBoardRow[]>([]);
  const announceStateRef = useRef(initialAnnounceState());
  // Konuma göre otomatik radyo anonsu (25 Saat Fırın 2 dk + 30 sn, Eloktroland 30 sn)
  const autoAnnounceRef = useRef(initialAutoAnnounceState());
  // 1. ve 9. duraktan kalkışta karşılama anonsu
  const greetingRef = useRef(initialDepartureGreetingState());

  const statsRef = useRef<TripStats>(EMPTY_STATS);
  const filterRef = useRef<FilterState>(initialFilterState());
  const lastSaveRef = useRef<number>(0);

  const peerRef = useRef<Peer | null>(null);
  const connectionsRef = useRef<Set<DataConnection>>(new Set());
  const watchIdRef = useRef<number | null>(null);
  const radioStreamRef = useRef<MediaStream | null>(null);
  // YAPILACAKLAR3 #1/#5/#10: kalp atışı, fix watchdog'u ve düşük hassasiyet yedeği
  const lastFixTsRef = useRef<number>(0);
  const gpsRetryRef = useRef(0);
  const lowAccuracyRef = useRef(false);
  const [fixAgeMs, setFixAgeMs] = useState<number | null>(null);
  const [calibrating, setCalibrating] = useState(false);
  // YAPILACAKLAR3 #16/#17/#18: ICE izleme, pong takibi ve röle (TURN) durumu
  const lastPongRef = useRef<Map<string, number>>(new Map());
  const iceStopRef = useRef<Map<string, () => void>>(new Map());
  const [relayStatus, setRelayStatus] = useState<RelayStatus>("unknown");
  // #65: yolcu bağlantı kalitesi (en kötü gecikme, röle üzerinden akan bağlantı sayısı)
  const [linkQuality, setLinkQuality] = useState<{ rttMs: number | null; relay: number }>({
    rttMs: null,
    relay: 0,
  });
  const lastBroadcastRef = useRef<number>(0);
  /** #42: aracın ne zamandır durduğu (ms epoch, 0 = hareket halinde) */
  const stoppedSinceRef = useRef<number>(0);
  // YAPILACAKLAR3 #27: radyo yayınını gerçekten alan / dinleyen yolcu sayısı
  const [radioAudio, setRadioAudio] = useState({ receiving: 0, listening: 0 });
  // YAPILACAKLAR3 #49: şoför tarafı yayın sağlığı (sinyal sunucusu + ağ durumu)
  const [signalOk, setSignalOk] = useState(true);
  const [netOnline, setNetOnline] = useState(true);
  const [signalRetry, setSignalRetry] = useState(0);
  const signalRetryRef = useRef(0);
  // YAPILACAKLAR3 #69: "yayın açık kalmalı" niyeti. Şoför sürüş sırasında
  // bağlantıyı düşünemez; yalnızca "Durdur"a basınca kapanır, diğer tüm
  // kopmalarda (peer hatası, ağ, sekme/uygulama değişimi, sayfa yenileme)
  // yayın kendi kendine geri gelir.
  const wantLiveRef = useRef(false);
  const restartTimerRef = useRef<number | null>(null);
  const restartAttemptRef = useRef(0);
  const [recovering, setRecovering] = useState(false);
  // Harita sekmesindeki hız rozeti: üstüne basınca geçici olarak büyür
  const [speedBig, setSpeedBig] = useState(false);

  // Rota noktaları dahil tüm liste (şoför her noktayı başlangıç seçebilir / atlayabilir)
  const realStops = allStops;

  // İlk açılışta başlangıç = listedeki ilk nokta
  useEffect(() => {
    if (!startStopId && allStops.length > 0) setStartStopId(allStops[0]!.id);
  }, [allStops, startStopId]);

  // Şoförün bugün için seçtiği aktif güzergâh (atlanan durak/rota noktaları çıkarılmış)
  const stops = useMemo<Stop[]>(
    () => resolveRoute(allStops, startStopId, skipped),
    [allStops, startStopId, skipped],
  );

  const stopsRef = useRef<Stop[]>(stops);
  stopsRef.current = stops;

  // 14. madde: tam varış + uzaklaşma ile "geçildi" tespiti
  const busPos = position
    ? { lat: position.coords.latitude, lng: position.coords.longitude }
    : null;
  const foggy = useFog(busPos);
  const passedIds = usePassedStops(stops, busPos, position?.coords.accuracy ?? null, {
    speedKmh: liveSpeed,
    trip: true,
    resetKey: tripEpoch,
  });
  const activeStops = useMemo(() => stops.filter((s) => !passedIds.has(s.id)), [stops, passedIds]);

  // "Gelmeyeceğim" uyarısı: yoklama listesi (bildirimden verilen cevaplar) ve
  // canlı hattaki cevaplar birleşir; durağın bütün yolcuları yoksa atlama önerilir.
  const [listAbsent, setListAbsent] = useState<Record<string, number>>({});
  const [handledAbsent, setHandledAbsent] = useState<Record<string, number>>({});
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const result = await pushRequest("attendance-list", {}, await driverAccessToken());
        if (!cancelled) setListAbsent(absentFromList(result.attendance ?? [], new Date()));
      } catch {
        /* oturum ya da bağlantı yoksa canlı hattaki cevaplar yeter */
      }
    };
    void load();
    const id = window.setInterval(() => void load(), 90_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [running]);
  const absence = useMemo(
    () =>
      nextAbsence(
        activeStops.filter((s) => s.kind === "stop").map((s) => s.id),
        mergeAbsent(listAbsent, absentFromRiders(riders)),
        handledAbsent,
        new Date(),
      ),
    [activeStops, listAbsent, riders, handledAbsent],
  );
  const absenceStop = absence ? allStops.find((s) => s.id === absence.stopId) : undefined;
  const absenceKey = absence ? `${absence.stopId}:${absence.absent}` : "";
  useEffect(() => {
    if (absenceKey) playAbsentAlert();
  }, [absenceKey]);
  const closeAbsence = (skip: boolean) => {
    if (!absence) return;
    setHandledAbsent((prev) => ({ ...prev, [absence.stopId]: absence.absent }));
    if (skip) setSkipped((prev) => new Set(prev).add(absence.stopId));
  };
  // Son geçilen nokta: sayfa yenilenince çizgi oradan kırpılmaya devam eder.
  const lastPassed = useMemo(() => {
    for (let i = stops.length - 1; i >= 0; i--) {
      const s = stops[i]!;
      if (passedIds.has(s.id)) return { lat: s.lat, lng: s.lng };
    }
    return null;
  }, [stops, passedIds]);
  // 17. madde: rota kırpma artık throttle'lı ve son indeksten devam ediyor
  const activeRoutePath = useTrimmedRoutePath(routePath, busPos, 1200, lastPassed);

  useEffect(() => {
    const visibleStops = activeStops.filter((stop) => stop.kind === "stop");
    if (!visibleStops.some((stop) => stop.id === selectedMapStopId)) {
      setSelectedMapStopId(visibleStops[0]?.id ?? null);
      stopStripRef.current?.scrollTo({ left: 0, behavior: "smooth" });
    }
  }, [activeStops, selectedMapStopId]);

  // Yolcu ekranıyla aynı güzergâh servisini kullan: ara duraklar ve bekleme süreleri dahildir.
  useEffect(() => {
    if (!busPos || activeStops.length === 0) {
      setMapStopEtas({});
      return;
    }
    let cancelled = false;
    // Yalnızca sıradaki noktalar: geride kalan duraklar süre hesabına girmez.
    const visibleStops = activeStops.filter((stop) => stop.kind === "stop");
    void Promise.all(
      visibleStops.map(
        async (stop) => [stop.id, await getRouteEta(busPos, activeStops, stop.id)] as const,
      ),
    ).then((results) => {
      if (cancelled) return;
      const next: Record<string, RouteEtaResult> = {};
      results.forEach(([id, result]) => {
        if (result) next[id] = result;
      });
      setMapStopEtas(next);
    });
    return () => {
      cancelled = true;
    };
  }, [busPos?.lat, busPos?.lng, activeStops]);
  // D bölümü (#32/#36/#37): yol mesafesi + sıradaki durak + geçilince kilit sıfırlama
  const passedRef = useRef<Set<string>>(new Set());
  passedRef.current = passedIds;
  const routePathRef = useRef<[number, number][] | null>(null);
  routePathRef.current = routePath;
  const trendRef = useRef(initialTrendState());
  useEffect(() => {
    // #36: anons kilidi mesafeye değil "durak geçildi" olayına bağlı
    passedIds.forEach((id) => resetAnnounce(announceStateRef.current, id));
  }, [passedIds]);

  // 15. madde: son geçilen durak kaydı + kopma sonrası devam
  const [resume, setResume] = useState<ResumePoint | null>(null);
  const [resumeHandled, setResumeHandled] = useState(false);

  useEffect(() => {
    void loadResume().then(setResume);
  }, []);

  // Geçilen duraklar arasından listedeki en ileri olanı kaydet
  useEffect(() => {
    if (passedIds.size === 0) return;
    let lastIdx = -1;
    allStops.forEach((s, i) => {
      if (passedIds.has(s.id) && i > lastIdx) lastIdx = i;
    });
    const lastStop = lastIdx >= 0 ? allStops[lastIdx] : null;
    if (!lastStop) return;
    const point: ResumePoint = {
      stopId: lastStop.id,
      stopName: lastStop.name,
      index: lastIdx,
      ts: Date.now(),
    };
    setResume(point);
    void saveResume(point);
  }, [passedIds, allStops]);

  const continueFromResume = () => {
    if (!resume) return;
    const next = allStops[resume.index + 1] ?? allStops[resume.index];
    if (next) setStartStopId(next.id);
    setResumeHandled(true);
  };

  const restartFromBeginning = () => {
    if (allStops[0]) setStartStopId(allStops[0].id);
    setResume(null);
    setResumeHandled(true);
    void clearResume();
  };

  // Yolculara kadro yayını: her yolcu diğerlerinin telsiz kodlarını görür ve onları arayabilir.
  useEffect(() => {
    const entries = toRoster(riders);
    connectionsRef.current.forEach((c) => {
      try {
        if (!c.open) return;
        const you = riders.find((r) => r.peerId === c.peer)?.code ?? null;
        const payload: RosterPayload = {
          type: "roster",
          you,
          entries,
          privateLine: true,
          ts: Date.now(),
        };
        c.send(payload);
      } catch {
        /* ignore */
      }
    });
  }, [riders]);

  const routePayload = () => ({ type: "route" as const, stops: stopsRef.current, ts: Date.now() });

  // Geçilen noktalar yolculara da gider: sefere sonradan katılan yolcu geriden başlamaz.
  const passedPayload = () => ({
    type: "passed" as const,
    ids: [...passedRef.current],
    ts: Date.now(),
  });
  useEffect(() => {
    if (!running || passedIds.size === 0) return;
    const payload = { type: "passed" as const, ids: [...passedIds], ts: Date.now() };
    connectionsRef.current.forEach((c) => {
      try {
        if (c.open) c.send(payload);
      } catch {
        /* ignore */
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passedIds, running]);

  const broadcastRoute = () => {
    const payload = routePayload();
    connectionsRef.current.forEach((c) => {
      try {
        if (c.open) c.send(payload);
      } catch {
        /* ignore */
      }
    });
  };

  const lastRadioRef = useRef<RadioStatePayload | null>(null);
  const broadcastRadio = (payload: RadioStatePayload) => {
    lastRadioRef.current = payload;
    connectionsRef.current.forEach((c) => {
      try {
        if (c.open) c.send(payload);
      } catch {
        /* ignore */
      }
    });
  };

  // Telsizde konuşan (şoför ya da yolcu) herkese duyurulur; plaka rozeti bunu gösterir.
  const [speaker, setSpeaker] = useState<TelsizSpeakerPayload | null>(null);
  const broadcastSpeaker = (payload: TelsizSpeakerPayload, toPeerId?: string) => {
    setSpeaker(payload.who ? payload : null);
    connectionsRef.current.forEach((c) => {
      try {
        if (c.open && (!toPeerId || c.peer === toPeerId)) c.send(payload);
      } catch {
        /* ignore */
      }
    });
  };

  // Durak anonsu paketini tüm yolculara gönder
  const broadcastEvent = (payload: StopAnnouncePayload) => {
    connectionsRef.current.forEach((c) => {
      try {
        if (c.open) c.send(payload);
      } catch {
        /* ignore */
      }
    });
  };

  // --- 7. madde: günlük hareket kaydı (IndexedDB) ---
  // #41: yolculara tam DayLog yerine delta gönderilir; #43: disk yazımı toplanır.
  const sentDayRef = useRef<DayLog | null>(null);
  const applyDay = (fn: (d: DayLog) => DayLog) => {
    const cur = dayRef.current;
    if (!cur) return;
    const next = fn(cur);
    if (next === cur) return;
    dayRef.current = next;
    setDay(next);
    saveDayBatched(next);
    const delta = diffDay(sentDayRef.current, next);
    const payload: JourneyPayload | JourneyDeltaPayload = delta ?? {
      type: "journey",
      day: next,
      ts: Date.now(),
    };
    if (delta === null && sentDayRef.current === next) return;
    sentDayRef.current = next;
    connectionsRef.current.forEach((c) => {
      try {
        if (c.open) c.send(payload);
      } catch {
        /* ignore */
      }
    });
  };

  useEffect(() => {
    void loadDay(todayKey()).then((d) => {
      dayRef.current = d;
      setDay(d);
    });
    // #43: sekme gizlenince / kapanınca bekleyen kayıt anında diske yazılır
    const flush = () => void flushDay();
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  // Kontak hack'i: şarj başladı = kontak açık, kesildi = duruş
  // NOT: gün kaydı (hareket saatleri) her durumda işlenir; yayın ise SADECE
  // gerçek bir "şarj yok -> şarj var" geçişinde otomatik başlar. Sayfa açılışında
  // zaten şarjdaysa otomatik başlamaz; böylece açık kalan başka bir sekme/cihaz
  // sabit yayın kimliğini kendiliğinden kapmaz.
  useEffect(() => {
    let battery: (EventTarget & { charging: boolean }) | null = null;
    const onChange = () => {
      if (!battery) return;
      const charging = battery.charging;
      applyDay((d) => (charging ? openSession(d) : closeSession(d)));
      const prev = prevChargingRef.current;
      prevChargingRef.current = charging;
      if (prev === null) return; // ilk okuma: otomatik başlatma yok
      if (charging && !prev && autoStartRef.current && !runningRef.current) {
        startRef.current();
      }
    };
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<EventTarget & { charging: boolean }>;
    };
    nav
      .getBattery?.()
      .then((b) => {
        battery = b;
        b.addEventListener("chargingchange", onChange);
        onChange();
      })
      .catch(() => undefined);
    return () => battery?.removeEventListener("chargingchange", onChange);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setRoutePath(null);
    if (stops.length >= 2) {
      getRoute(stops).then((r) => {
        if (!cancelled) setRoutePath(r?.path ?? null);
      });
    }
    if (running) broadcastRoute();
    return () => {
      cancelled = true;
    };
  }, [stops]);

  // Kalıcı istatistikleri IndexedDB'den yükle
  useEffect(() => {
    loadStats().then((s) => {
      statsRef.current = s;
      setStats(s);
    });
  }, []);

  const handleGpsPosition = (pos: GeolocationPosition) => {
    lastFixTsRef.current = Date.now();
    gpsRetryRef.current = 0;
    setPosition(pos);
    setGpsWarn(null);
    // --- Filtrelenmiş, kalıcı sürüş istatistikleri (IndexedDB) ---
    const now = pos.timestamp || Date.now();
    const gpsSpeed = pos.coords.speed != null ? Math.max(0, pos.coords.speed * 3.6) : null;
    const res = ingestFix(statsRef.current, filterRef.current, {
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      ts: now,
      accuracy: pos.coords.accuracy,
      gpsSpeedKmh: gpsSpeed,
    });
    setLiveSpeed(res.speedKmh);
    setLiveHeading(pos.coords.heading);
    // Kontak API'si olmayan cihazlarda hareket/duruş yedeği
    if (res.speedKmh > 5) {
      lastIdleTsRef.current = now;
      applyDay((d) => openSession(d, now));
    } else if (now - lastIdleTsRef.current > 180000 && lastIdleTsRef.current > 0) {
      applyDay((d) => closeSession(d, now));
    }
    // Durak varış saatleri (100 m yakınlık, gün içinde tek kayıt)
    const here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    // Seferde durağa varınca önceki duraktan geçen gerçek süre sessizce kaydedilir.
    if (runningRef.current && travelTripRef.current) {
      const passage = ingestTravelFix(
        travelRef.current,
        { ...here, accuracyM: pos.coords.accuracy, ts: now },
        stopsRef.current,
      );
      if (passage)
        void sendTravelRecord(travelTripRef.current, passage, driverAccessToken).then(noteQueue);
    }
    stopsRef.current
      .filter((s) => s.kind === "stop")
      .forEach((s) => {
        const dm = distanceM(here, { lat: s.lat, lng: s.lng });
        if (dm <= ARRIVAL_RADIUS_M) applyDay((d) => recordArrival(d, s.id, s.name, now));
        // 1. ve 9. duraktan kalkışta karşılama anonsu (radyodan yayına girer)
        const greet = ingestDepartureGreeting(greetingRef.current, {
          stopId: s.id,
          stopName: s.name,
          distanceM: dm,
          speedKmh: res.speedKmh,
          accuracyM: pos.coords.accuracy,
          now,
        });
        void greet;
      });

    // 10.1 + D bölümü: anons yalnızca SIRADAKİ durak için, güzergâh (yol)
    // mesafesine ve hıza göre dinamik eşikle, yaklaşma yönü doğrulanarak yapılır.
    const target = pickNextStop(stopsRef.current, passedRef.current);
    if (target) {
      const tgt = { lat: target.lat, lng: target.lng };
      const dm = effectiveDistanceM(routePathRef.current, here, tgt);
      const avgKmh = avgSpeedKmh(statsRef.current);
      const approaching =
        ingestTrend(trendRef.current, target.id, dm) &&
        headingAgrees(pos.coords.heading, here, tgt, res.speedKmh);
      const thresholdM = announceDistanceM(res.speedKmh, avgKmh);
      const etaS = etaSeconds(dm, res.speedKmh, avgKmh);
      if (approaching && ingestStopDistance(announceStateRef.current, target.id, dm, thresholdM)) {
        const payload: StopAnnouncePayload = {
          type: "announce",
          stopId: target.id,
          stopName: target.name,
          distanceM: Math.round(dm),
          etaS: Math.round(etaS),
          ts: Date.now(),
        };
        broadcastEvent(payload);
      }
      // Konuma göre otomatik radyo anonsu (düğmeye basmaya gerek yok)
      const autoLabel = ingestAutoAnnounce(autoAnnounceRef.current, {
        stopId: target.id,
        stopName: target.name,
        distanceM: dm,
        etaS: isFinite(etaS) ? etaS : null,
        approaching,
      });
      void autoLabel;
    }

    if (res.accepted) {
      // 8. madde: günlük mesafe ve fiili hareket süresi
      const dMeters = res.stats.totalMeters - statsRef.current.totalMeters;
      const dSeconds = res.stats.movingSeconds - statsRef.current.movingSeconds;
      if (dMeters > 0 && dSeconds > 0 && res.speedKmh > 5) {
        applyDay((d) => addDriving(d, dMeters, dSeconds));
      }
      statsRef.current = res.stats;
      setStats(res.stats);
      // Yazmayı seyrekleştir (IndexedDB'yi yormamak için ~5 sn)
      if (now - lastSaveRef.current > 5000) {
        lastSaveRef.current = now;
        void saveStats(res.stats);
      }
    }

    setCalibrating(res.calibrating);
    const payload = {
      type: "position" as const,
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      speedKmh: res.speedKmh,
      avgSpeedKmh: avgSpeedKmh(statsRef.current),
      totalKm: statsRef.current.totalMeters / 1000,
      maxSpeedKmh: statsRef.current.maxSpeedKmh,
      heading: pos.coords.heading,
      plate: SERVICE_INFO.plate,
      vehicle: vehicleRef.current,
      cockpit: cockpitOnRef.current,
      accuracyM: pos.coords.accuracy,
      calibrating: res.calibrating,
      // YAPILACAKLAR3 #1/#2: fix zamanı ve veri yaşı yolcuya gider
      fixTs: now,
      ageMs: 0,
      ts: Date.now(),
    };
    watchLastRef.current = payload;
    setFixAgeMs(0);
    broadcastPosition(payload);
  };

  /** YAPILACAKLAR3 #1: son konum paketini (yaş bilgisiyle) tüm yolculara gönderir. */
  const broadcastPosition = (payload: PositionPayload) => {
    connectionsRef.current.forEach((c) => {
      try {
        if (c.open) c.send(payload);
      } catch {
        /* ignore */
      }
    });
  };

  const handleGpsError = (err: GeolocationPositionError) => {
    // Bulgu 13: izin / sinyal / zaman aşımı ayrımı ve net kullanıcı mesajı
    if (err.code === err.PERMISSION_DENIED) {
      setGpsWarn(
        "Konum izni reddedildi. Tarayıcı ayarlarından bu site için konumu 'İzin ver' yapın.",
      );
    } else if (err.code === err.POSITION_UNAVAILABLE) {
      setGpsWarn("GPS sinyali alınamıyor. Telefonu cam kenarına alın, konum servisini açın.");
    } else if (err.code === err.TIMEOUT) {
      setGpsWarn("GPS gecikti, yeniden deneniyor…");
    } else {
      setGpsWarn(`Konum alınamadı: ${err.message}`);
    }
  };

  // YAPILACAKLAR3 #5/#10: watchPosition'ı yeniden kurabilmek için tek giriş noktası
  const startGpsWatch = (lowAccuracy = false) => {
    if (watchIdRef.current !== null) {
      try {
        navigator.geolocation.clearWatch(watchIdRef.current);
      } catch {
        /* ignore */
      }
    }
    lowAccuracyRef.current = lowAccuracy;
    lastFixTsRef.current = Date.now();
    watchIdRef.current = navigator.geolocation.watchPosition(
      handleGpsPosition,
      handleGpsError,
      lowAccuracy
        ? { enableHighAccuracy: false, maximumAge: 5000, timeout: 30000 }
        : { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
    );
  };

  const start = () => {
    setError(null);
    if (runningRef.current) return;
    // Plaka doğrulama (boşluk ve büyük/küçük harf toleranslı)
    const norm = (s: string) => s.replace(/\s+/g, "").toUpperCase();
    if (norm(plate) !== norm(SERVICE_INFO.plate)) {
      setError(`Bu plaka sisteme kayıtlı değil. Beklenen: ${SERVICE_INFO.plate}`);
      return;
    }
    if (!("geolocation" in navigator)) {
      setError("Tarayıcınız konum servisini desteklemiyor.");
      return;
    }

    // #69: yayın niyeti kaydedilir; sayfa yenilense/çökse bile geri döner.
    wantLiveRef.current = true;
    try {
      localStorage.setItem(LIVE_WANT_KEY, "1");
    } catch {
      /* ignore */
    }
    if (restartTimerRef.current) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }

    // Eski örnek varsa temizle (çift Peer kimliği çakışmasın)
    if (peerRef.current && !peerRef.current.destroyed) {
      try {
        peerRef.current.destroy();
      } catch {
        /* ignore */
      }
    }
    const peer = new Peer(DRIVER_PEER_ID, { ...PEER_OPTIONS });
    peerRef.current = peer;

    peer.on("open", () => {
      idRetryRef.current = 0;
      restartAttemptRef.current = 0;
      setRecovering(false);
      setError(null);
      setPeerReady(true);
      setSignalOk(true);
      setSignalRetry(0);
      syncTrip();
      setRunning(true);
      setTab(0);
      runningRef.current = true;
      applyDay((d) => openSession(d));
    });

    // YAPILACAKLAR3 #49: sinyal (signaling) sunucusuyla bağlantı koparsa yayın
    // kimliği düşer ve yeni yolcu bağlanamaz. Kademeli olarak kendini toparlar.
    peer.on("disconnected", () => {
      setSignalOk(false);
      if (!runningRef.current || peer.destroyed) return;
      const attempt = signalRetryRef.current++;
      setSignalRetry(attempt + 1);
      window.setTimeout(() => {
        if (!runningRef.current || peer.destroyed || !peer.disconnected) return;
        try {
          peer.reconnect();
        } catch {
          /* bir sonraki denemede tekrar */
        }
      }, reconnectDelay(attempt));
    });

    peer.on("connection", (conn) => {
      // Aynı yolcu yeniden bağlandıysa eski bağlantısını kapat (mükerrer sayım).
      connectionsRef.current.forEach((old) => {
        if (old !== conn && old.peer === conn.peer) {
          connectionsRef.current.delete(old);
          iceStopRef.current.get(old.peer)?.();
          try {
            old.close();
          } catch {
            /* ignore */
          }
        }
      });
      connectionsRef.current.add(conn);
      setConnCount(countLivePeers(connectionsRef.current));
      lastPongRef.current.set(conn.peer, Date.now());
      // #17: bağlantıyı temizleyen tek giriş noktası
      const dropConn = () => {
        iceStopRef.current.get(conn.peer)?.();
        iceStopRef.current.delete(conn.peer);
        lastPongRef.current.delete(conn.peer);
        forgetPeer(conn.peer);
        connectionsRef.current.delete(conn);
        setConnCount(countLivePeers(connectionsRef.current));
        setRiders((prev) => prev.filter((r) => r.peerId !== conn.peer));
        try {
          conn.close();
        } catch {
          /* ignore */
        }
      };
      conn.on("open", () => {
        lastPongRef.current.set(conn.peer, Date.now());
        // #16: ICE kopar/başarısız olursa önce ICE restart, olmazsa bağlantıyı düş
        iceStopRef.current.get(conn.peer)?.();
        iceStopRef.current.set(
          conn.peer,
          watchIceState(conn, () => {
            if (!tryIceRestart(conn)) dropConn();
          }),
        );
        // Aktif güzergâhı ve son bilinen konumu hemen gönder
        try {
          conn.send(routePayload());
          if (passedRef.current.size > 0) conn.send(passedPayload());
        } catch {
          /* ignore */
        }
        const p = watchLastRef.current;
        if (p) conn.send(p);
        if (dayRef.current) {
          try {
            // Yeni bağlanan yolcu tam anlık görüntü alır; sonrası delta.
            conn.send({ type: "journey", day: dayRef.current, ts: Date.now() } as JourneyPayload);
            sentDayRef.current = dayRef.current;
          } catch {
            /* ignore */
          }
        }
        // Radyo durumunu her zaman gönder: #28 (yenilenmiş şoför sekmesinde parça
        // listesi kaybolduysa yolcu "canlı" görünmeye devam etmesin).
        try {
          conn.send(
            lastRadioRef.current
              ? { ...lastRadioRef.current, ts: Date.now() }
              : ({
                  type: "radio",
                  playing: false,
                  title: null,
                  index: 0,
                  total: 0,
                  ts: Date.now(),
                } as RadioStatePayload),
          );
        } catch {
          /* ignore */
        }
        // #23: yayın açıksa sonradan giren yolcuya hemen ses akışı gönder
        if (radioStreamRef.current && peerRef.current) {
          callPeer(peerRef.current, conn.peer, radioStreamRef.current);
        }
      });
      conn.on("data", (data) => {
        // #17: yolcunun pong'u → bağlantı canlı sayılır
        if ((data as PongPayload)?.type === "pong") {
          lastPongRef.current.set(conn.peer, Date.now());
          return;
        }
        // Yolcu hangi duraktan takip ediyor?
        if ((data as PresencePayload)?.type === "presence") {
          const pr = data as PresencePayload;
          lastPongRef.current.set(conn.peer, Date.now());
          setRiders((prev) => upsertRider(prev, conn.peer, pr, Date.now()));
          return;
        }
        // #27: yolcu radyo sesini alıyor mu?
        if ((data as RadioAckPayload)?.type === "audio-ok") {
          const ack = data as RadioAckPayload;
          lastPongRef.current.set(conn.peer, Date.now());
          markAudioOk(conn.peer, Boolean(ack.listening));
          return;
        }
        // #24: yolcuya ses gelmediyse çağrıyı yeniden kur
        if ((data as RadioRequestPayload)?.type === "radio-req") {
          lastPongRef.current.set(conn.peer, Date.now());
          const stream = radioStreamRef.current;
          if (stream && peerRef.current) callPeer(peerRef.current, conn.peer, stream);
          return;
        }
        // Durak tahmini oyunu: puanı sıralamaya işle ve tüm yolculara dağıt
        if ((data as GuessScorePayload)?.type === "guess-score") {
          const g = data as GuessScorePayload;
          lastPongRef.current.set(conn.peer, Date.now());
          const rows = mergeBoard(
            guessBoardRef.current,
            {
              name: (g.name || "Yolcu").slice(0, 16),
              points: Number(g.points) || 0,
              games: 1,
              ts: Date.now(),
            },
            g.name || "Yolcu",
          );
          guessBoardRef.current = rows;
          const payload: GuessBoardPayload = { type: "guess-board", rows, ts: Date.now() };
          connectionsRef.current.forEach((c) => {
            try {
              if (c.open) c.send(payload);
            } catch {
              /* ignore */
            }
          });
          return;
        }
        // Yolcunun gönderdiği müzik parçaları (istek şarkısı)
        if (ingestSongPacket(conn.peer, data)) {
          lastPongRef.current.set(conn.peer, Date.now());
          return;
        }
        const p = data as VoiceAlertPayload;
        if (p?.type !== "alert") return;
        setAlerts((prev) => [p, ...prev].slice(0, 20));
        // Uyarı sekmesi açık değilse okunmamış sayacı artar (rozet)
        if (tabRef.current !== 2) setUnreadAlerts((n) => Math.min(n + 1, 99));
        setAlertToast(p);
        if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = window.setTimeout(() => setAlertToast(null), 7000);
        beep();
        // Telsiz hissi: kısa hışırtı → mesaj → kapanış cızırtısı
        squelchOpen();
        window.setTimeout(() => {
          if (p.kind === "voice" && p.audio) {
            void playBase64Audio(p.audio, p.mime ?? "audio/webm");
            window.setTimeout(() => squelchClose(), 900);
          } else {
            playAbsentAlert();
          }
        }, 350);
      });

      conn.on("close", dropConn);
      conn.on("error", dropConn);
    });

    peer.on("error", (err) => {
      if (String(err?.type) === "unavailable-id") {
        // Eski oturum sunucuda hâlâ kayıtlı olabilir (sekme kapansa da ~1-2 dk sürer).
        // Kısa aralıklarla yeniden dene, kullanıcıyı bekletmeden devral.
        stopInternal();
        if (idRetryRef.current < 8) {
          idRetryRef.current += 1;
          setError(
            `Önceki yayın oturumu kapanıyor, kimlik devralınıyor… (${idRetryRef.current}/8)`,
          );
          window.setTimeout(() => startRef.current(), reconnectDelay(idRetryRef.current - 1));
        } else {
          idRetryRef.current = 0;
          setError(
            "Bu servis şu an başka bir cihazdan yayınlanıyor. Diğer cihazdaki yayını durdurup tekrar deneyin.",
          );
          // #69: yine de nöbetçi arka planda denemeye devam eder.
          scheduleRestartRef.current();
        }
        return;
      }
      // #69: eskiden burada yayın tamamen duruyordu. Artık kopma kalıcı değil:
      // yayın kapatılır, otomatik olarak yeniden kurulur.
      setError(`Bağlantı koptu (${err.message}) · otomatik yeniden bağlanılıyor…`);
      stopInternal();
      scheduleRestartRef.current();
    });

    // Konum takibi (watchdog + kalp atışı efektleri aşağıda)
    startGpsWatch(false);
  };

  const watchLastRef = useRef<PositionPayload | null>(null);

  // YAPILACAKLAR3 #1 & #5: kalp atışı (1 sn) + fix watchdog'u.
  // Sinyal kesilse bile yolcuya "son paket + yaşı" gider; 15 sn fix yoksa
  // watchPosition yeniden kurulur, 3 denemede düşük hassasiyete düşülür.
  useEffect(() => {
    if (!running) {
      setFixAgeMs(null);
      return;
    }
    const id = window.setInterval(() => {
      const last = watchLastRef.current;
      const now = Date.now();
      if (last) {
        const ageMs = now - last.fixTs;
        setFixAgeMs(ageMs);
        // #20/#42: araç duruyorsa yayın periyodu kademeli seyreltilir.
        // 0-15 sn duruş: 3 sn · 15 sn+ duruş: 6 sn · 60 sn+ duruş: 10 sn
        const stationary = last.speedKmh < 2;
        if (!stationary) stoppedSinceRef.current = 0;
        else if (stoppedSinceRef.current === 0) stoppedSinceRef.current = now;
        const stoppedMs = stationary ? now - stoppedSinceRef.current : 0;
        const period = !stationary
          ? 1000
          : stoppedMs > 60000
            ? 10000
            : stoppedMs > 15000
              ? 6000
              : 3000;
        if (now - lastBroadcastRef.current >= period - 100) {
          lastBroadcastRef.current = now;
          broadcastPosition({ ...last, ageMs, ts: now });
        }
      }
      const sinceFix = now - lastFixTsRef.current;
      if (lastFixTsRef.current > 0 && sinceFix > 15000) {
        gpsRetryRef.current += 1;
        const goLow = gpsRetryRef.current >= 3;
        setGpsWarn(
          goLow
            ? "GPS yanıt vermiyor — düşük hassasiyet moduna geçildi."
            : `GPS ${Math.round(sinceFix / 1000)} sn'dir veri göndermiyor, takip yeniden kuruluyor…`,
        );
        startGpsWatch(goLow || lowAccuracyRef.current);
      }
    }, 1000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  // YAPILACAKLAR3 #17: ping/pong ile ölü bağlantı temizliği.
  // Yolcu sayacı böylece gerçek dinleyici sayısını gösterir.
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      const ping: PingPayload = { type: "ping", ts: now };
      connectionsRef.current.forEach((c) => {
        const last = lastPongRef.current.get(c.peer) ?? now;
        if (!c.open || now - last > PONG_TIMEOUT_MS) {
          iceStopRef.current.get(c.peer)?.();
          iceStopRef.current.delete(c.peer);
          lastPongRef.current.delete(c.peer);
          connectionsRef.current.delete(c);
          try {
            c.close();
          } catch {
            /* ignore */
          }
          return;
        }
        try {
          c.send(ping);
        } catch {
          /* ignore */
        }
      });
      setConnCount(countLivePeers(connectionsRef.current));
      // Bağlantısı düşen yolcular "takip eden duraklar" listesinden de silinir.
      const alive = new Set(Array.from(connectionsRef.current).map((c) => c.peer));
      setRiders((prev) =>
        prev.length === prev.filter((r) => alive.has(r.peerId)).length
          ? prev
          : prev.filter((r) => alive.has(r.peerId)),
      );
    }, PING_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [running]);

  // YAPILACAKLAR3 #65: yolcu bağlantılarının kalitesi (en kötü gecikme + röle sayısı)
  useEffect(() => {
    if (!running) {
      setLinkQuality({ rttMs: null, relay: 0 });
      return;
    }
    let alive = true;
    const read = async () => {
      const list = Array.from(connectionsRef.current);
      const results = await Promise.all(list.map((c) => readConnectionQuality(c)));
      if (!alive) return;
      const rtts = results.map((r) => r.rttMs).filter((v): v is number => v != null);
      setLinkQuality({
        rttMs: rtts.length ? Math.max(...rtts) : null,
        relay: results.filter((r) => r.transport === "relay").length,
      });
    };
    read();
    const id = window.setInterval(read, 5000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [running]);

  // YAPILACAKLAR3 #23/#24/#27: radyo çağrı bekçisi.
  // Yayın açıkken tüm açık bağlantılarda ses akışının kurulduğunu doğrular,
  // onay gelmeyen (sessiz kalan) yolcuya çağrıyı yeniler.
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      const peer = peerRef.current;
      if (!peer) return;
      const peers = Array.from(connectionsRef.current)
        .filter((c) => c.open)
        .map((c) => c.peer);
      reconcileCalls(peer, peers, radioStreamRef.current);
      setRadioAudio(audioStats());
    }, 2000);
    return () => window.clearInterval(id);
  }, [running]);

  // YAPILACAKLAR3 #18: TURN (röle) erişilebilirlik testi.
  // Yayın açılışında TURN'ü meşgul edip bağlanmayı yavaşlatmaması için
  // ilk bağlantı kurulduktan ~12 sn sonra çalışır.
  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    setRelayStatus("checking");
    const t = window.setTimeout(() => {
      void checkTurnReachable().then((ok) => {
        if (!cancelled) setRelayStatus(ok ? "ok" : "unavailable");
      });
    }, 12000);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [running]);

  const stopInternal = () => {
    runningRef.current = false;
    applyDay((d) => closeSession(d));
    void flushDay(); // #43: sefer bitişinde bekleyen kayıt anında diske yazılır

    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    connectionsRef.current.forEach((c) => c.close());
    connectionsRef.current.clear();
    iceStopRef.current.forEach((stop) => stop());
    iceStopRef.current.clear();
    lastPongRef.current.clear();
    clearCalls();
    setRadioAudio({ receiving: 0, listening: 0 });
    setRelayStatus("unknown");
    peerRef.current?.destroy();
    peerRef.current = null;
    setConnCount(0);
    setPeerReady(false);
    setRunning(false);
    setTab(2);
    setPosition(null);
    filterRef.current = initialFilterState();
    setLiveSpeed(0);
  };

  /**
   * #69: yayını kalıcı olarak durdurma — YALNIZCA şoför "Durdur"a basınca.
   * Niyet silinir, nöbetçi bir daha başlatmaz.
   */
  const stopBroadcast = () => {
    wantLiveRef.current = false;
    try {
      localStorage.removeItem(LIVE_WANT_KEY);
    } catch {
      /* ignore */
    }
    if (restartTimerRef.current) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    restartAttemptRef.current = 0;
    setRecovering(false);
    // Sefer yalnızca burada biter: kimlik, plan ve geçilen duraklar sıfırlanır.
    endTrip();
    clearStoredPassed();
    void clearResume();
    setResume(null);
    travelTripRef.current = "";
    travelRef.current = initialTravelState();
    setTripId("");
    setTripEpoch((n) => n + 1);
    stopInternal();
  };

  /** #69: kopma sonrası kademeli otomatik yeniden başlatma (2s → 30s). */
  const scheduleRestart = (immediate = false) => {
    if (!wantLiveRef.current) return;
    if (restartTimerRef.current) return;
    if (runningRef.current) return;
    const attempt = restartAttemptRef.current++;
    setRecovering(true);
    setSignalOk(false);
    setSignalRetry(attempt + 1);
    const delay = immediate ? 300 : reconnectDelay(attempt);
    restartTimerRef.current = window.setTimeout(() => {
      restartTimerRef.current = null;
      if (!wantLiveRef.current || runningRef.current) return;
      startRef.current();
    }, delay);
  };

  const scheduleRestartRef = useRef<(immediate?: boolean) => void>(() => undefined);
  scheduleRestartRef.current = scheduleRestart;

  useEffect(() => () => stopInternal(), []);
  startRef.current = start;

  // Bulgu 1 & 2: yayın açıkken ekranın kapanmasını engelle (GPS + yayın kesilmesin),
  // sekme arka plandan dönünce kilidi yeniden al.
  useEffect(() => {
    if (!running) {
      void releaseScreenAwake();
      setAwake(false);
      return;
    }
    let cancelled = false;
    void keepScreenAwake().then((ok) => {
      if (!cancelled) setAwake(ok);
    });
    const onVis = () => {
      if (document.visibilityState !== "visible") return;
      void keepScreenAwake().then((ok) => {
        if (!cancelled) setAwake(ok);
      });
      // Arka plandan dönüşte bağlantı kopmuşsa yayını toparla
      const p = peerRef.current;
      if (p && p.disconnected && !p.destroyed) {
        try {
          p.reconnect();
        } catch {
          /* ignore */
        }
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVis);
      void releaseScreenAwake();
      setAwake(false);
    };
  }, [running]);

  // YAPILACAKLAR3 #49 + #69: yayın nöbetçisi.
  // Ağ döndüğünde, sinyal sessizce düştüğünde veya Peer tamamen öldüğünde
  // yayın kendini toparlar. Şoförün hiçbir şeye dokunması gerekmez.
  useEffect(() => {
    if (typeof window === "undefined") return;
    setNetOnline(navigator.onLine);
    const kick = (immediate = false) => {
      const p = peerRef.current;
      if (!wantLiveRef.current) return;
      // Peer tamamen öldüyse (ya da hiç yoksa) baştan kur
      if (!p || p.destroyed || !runningRef.current) {
        scheduleRestartRef.current(immediate);
        return;
      }
      if (p.disconnected) {
        try {
          p.reconnect();
        } catch {
          /* nöbetçi tekrar deneyecek */
        }
      }
    };
    const onOnline = () => {
      setNetOnline(true);
      kick(true);
    };
    const onOffline = () => setNetOnline(false);
    // Telefon uykudan kalkınca / uygulamalar arası dönüşte anında kontrol
    const onVisible = () => {
      if (document.visibilityState === "visible") kick(true);
    };
    const onPageShow = () => kick(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", onPageShow);
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(() => {
      if (!wantLiveRef.current) return;
      const p = peerRef.current;
      if (!p || p.destroyed || !runningRef.current) {
        setSignalOk(false);
        kick();
        return;
      }
      const ok = !p.disconnected;
      setSignalOk(ok);
      if (ok) {
        signalRetryRef.current = 0;
        restartAttemptRef.current = 0;
        setRecovering(false);
      } else kick();
    }, 5000);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", onPageShow);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, []);

  // #69: sayfa yenilenirse / uygulama çökerse yayın niyeti hatırlanır ve
  // panel açılır açılmaz yayın kendiliğinden geri gelir.
  useEffect(() => {
    if (typeof window === "undefined") return;
    let want = false;
    try {
      want = localStorage.getItem(LIVE_WANT_KEY) === "1";
    } catch {
      /* ignore */
    }
    if (!want) return;
    wantLiveRef.current = true;
    const t = window.setTimeout(() => {
      if (!runningRef.current) startRef.current();
    }, 400);
    return () => window.clearTimeout(t);
  }, []);

  // Sayfa gerçekten kapanırken yayın kimliğini sunucuda serbest bırak.
  // (bfcache'e giren "pagehide" sayılmaz: geri dönüşte yayın devam etmeli.)
  useEffect(() => {
    const release = (e?: PageTransitionEvent) => {
      if (e && "persisted" in e && e.persisted) return;
      if (!runningRef.current && !peerRef.current) return;
      try {
        connectionsRef.current.forEach((c) => c.close());
        peerRef.current?.destroy();
      } catch {
        /* ignore */
      }
      peerRef.current = null;
      runningRef.current = false;
    };
    const onPageHide = (e: Event) => release(e as PageTransitionEvent);
    const onUnload = () => release();
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, []);

  const pushEtas = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(mapStopEtas).filter(([id]) => activeStops.some((stop) => stop.id === id)),
      ),
    [mapStopEtas, activeStops],
  );
  const speedKmh = liveSpeed;
  const selectedMapStopEta = useMemo(() => {
    if (!selectedMapStopId) return {};
    const eta = mapStopEtas[selectedMapStopId];
    return eta ? { [selectedMapStopId]: formatEta(eta.durationS).text } : {};
  }, [mapStopEtas, selectedMapStopId]);

  const onTouchStart = (event: React.TouchEvent<HTMLElement>) => {
    // Harita sekmesinde kaydırma ile sekme değiştirme kapalı
    if (tab === 0) {
      touchStartRef.current = null;
      swipeBlockedRef.current = true;
      return;
    }
    const target = event.target as HTMLElement;
    swipeBlockedRef.current = Boolean(
      target.closest("button, input, select, textarea, label, [role='slider'], .maplibregl-map"),
    );
    const touch = event.touches[0];
    touchStartRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
  };

  const onTouchEnd = (event: React.TouchEvent<HTMLElement>) => {
    const startPoint = touchStartRef.current;
    touchStartRef.current = null;
    if (!startPoint || swipeBlockedRef.current) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    const deltaX = touch.clientX - startPoint.x;
    const deltaY = touch.clientY - startPoint.y;
    if (Math.abs(deltaX) < 60 || Math.abs(deltaX) < Math.abs(deltaY) * 1.5) return;
    setTab((current) =>
      deltaX < 0 ? Math.min(current + 1, DRIVER_TABS.length - 1) : Math.max(current - 1, 0),
    );
  };

  return (
    <div className="mobile-app-shell">
      {garageOpen && (
        <Garage
          initial={vehicle}
          onSelect={(id) => {
            saveVehicle(id);
            setVehicle(id);
            setGarageOpen(false);
          }}
        />
      )}
      <main
        className="mobile-app-main w-full max-w-3xl"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <div className={tab === 0 ? "relative h-full min-h-0 overflow-hidden" : "hidden"}>
          <div
            className="absolute inset-0"
            style={
              { "--map-bottom-inset": cockpitOn ? "0px" : `${sheetPeek}px` } as React.CSSProperties
            }
          >
            <Suspense fallback={null}>
              <MapView
                stops={activeStops}
                busPosition={busPos}
                routePath={activeRoutePath}
                vehicle={vehicle}
                cockpitOn={cockpitOn}
                onCockpitChange={setCockpitOn}
                busHeading={liveHeading}
                busSpeedKmh={liveSpeed}
                foggy={foggy}
                selectedStopId={selectedMapStopId}
                stopEta={selectedMapStopEta}
                active={tab === 0}
                className="h-full"
              />
            </Suspense>
          </div>
          {!cockpitOn && <DriverInfoBadge speaker={speaker} />}
          <div className="absolute left-3 top-5 z-[500] flex flex-col items-center gap-1.5">
            <button
              type="button"
              aria-label="Hız göstergesini büyüt"
              onClick={() => setSpeedBig((value) => !value)}
              className={`flex flex-col items-center justify-center rounded-full border border-primary/50 bg-card/95 text-primary shadow-lg backdrop-blur ${speedBig ? "h-16 w-16" : "h-12 w-12"}`}
            >
              <span className={speedBig ? "text-2xl font-black" : "text-xl font-black"}>
                {Math.round(speedKmh)}
              </span>
              <span className="text-[8px] font-bold">km/s</span>
            </button>
            {/* Bağlı yolcu sayısı: şoför haritadan gözünü ayırmadan görsün diye hızın altında, yeşil. */}
            <div
              role="status"
              aria-label={`${riders.length} yolcu takip ediyor`}
              className="flex min-w-12 flex-col items-center rounded-2xl border border-live/60 bg-card/95 px-2 py-1 leading-none text-live shadow-lg backdrop-blur"
            >
              <span className="text-2xl font-black tabular-nums">{riders.length}</span>
              <span className="mt-0.5 text-[8px] font-bold uppercase">yolcu</span>
            </div>
          </div>
          {!cockpitOn && (
            <DriverSheet
              stops={activeStops}
              selectedId={selectedMapStopId}
              etas={mapStopEtas}
              onSelect={setSelectedMapStopId}
              live={running && signalOk && netOnline}
              riders={riders.length}
              onPeekHeight={onSheetPeek}
            />
          )}
        </div>
        <div className={tab === 1 ? "h-full min-h-0 overflow-hidden" : "hidden"}>
          <Suspense fallback={null}>
            <DriverRadio
              active={running}
              peerRef={peerRef}
              connectionsRef={connectionsRef}
              radioStreamRef={radioStreamRef}
              broadcast={broadcastRadio}
              onSpeaker={broadcastSpeaker}
              riders={riders}
              listeningCount={radioAudio.listening}
              receivingCount={radioAudio.receiving}
            />
          </Suspense>
        </div>
        <div
          className={tab === 2 ? "driver-settings mobile-scroll" : "hidden"}
          onTouchStart={(e) => e.stopPropagation()}
        >
          <div className="mb-3 flex items-center justify-between gap-2 border-b border-border pb-3">
            <Link to="/" className="text-xs text-muted-foreground">
              ← Ana sayfa
            </Link>
            <button
              type="button"
              onClick={() => setGarageOpen(true)}
              className="min-h-10 rounded-full border border-border px-3 text-xs"
            >
              Garaj
            </button>
            <DataSheet
              day={day}
              history
              onReset={async () => {
                const fresh = await clearDay(todayKey());
                dayRef.current = fresh;
                setDay(fresh);
              }}
            />
          </div>
          <DriverPush
            running={running}
            etas={pushEtas}
            getToken={driverAccessToken}
            onSignOut={onSignOut}
            {...(tripId ? { tripId } : {})}
          />
          {!running ? (
            <div className="w-full">
              <div className="hud-label mb-2">Servis Bilgisi</div>
              <div className="text-lg font-bold mb-1">
                {SERVICE_INFO.vehicle} {SERVICE_INFO.year}
              </div>
              <div className="text-xs text-muted-foreground mb-6">{SERVICE_INFO.operator}</div>

              <div className="hud-label">{plate}</div>

              {resume && !resumeHandled && (
                <div className="mt-6 rounded-md border border-primary/40 bg-primary/10 p-4">
                  <div className="hud-label mb-1">Yarım Kalan Sefer</div>
                  <p className="text-sm">
                    Son geçilen durak: <strong>{resume.stopName}</strong> ·{" "}
                    {new Date(resume.ts).toLocaleTimeString("tr-TR")}
                  </p>
                  <div className="flex flex-wrap gap-2 mt-3">
                    <button
                      onClick={continueFromResume}
                      className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90"
                    >
                      Kaldığım yerden devam et
                    </button>
                    <button
                      onClick={restartFromBeginning}
                      className="px-4 py-2 rounded-md border border-border text-sm font-semibold hover:bg-muted"
                    >
                      Baştan başla
                    </button>
                  </div>
                </div>
              )}

              <div className="mt-6">
                <StopPlanner
                  realStops={realStops}
                  startStopId={startStopId}
                  setStartStopId={setStartStopId}
                  skipped={skipped}
                  setSkipped={setSkipped}
                  riderGroups={riderGroups}
                />
              </div>

              {error && (
                <div className="mt-3 text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-md p-3">
                  {error}
                </div>
              )}
              <button
                onClick={start}
                className="mt-6 w-full bg-primary text-primary-foreground font-bold py-4 rounded-md hover:bg-primary/90 transition glow-primary text-lg tracking-wide"
              >
                YAYINI BAŞLAT
              </button>
              <label className="mt-4 flex items-center gap-3 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoStart}
                  onChange={(e) => {
                    setAutoStart(e.target.checked);
                    localStorage.setItem("acrob-auto-start", e.target.checked ? "1" : "0");
                  }}
                  className="w-4 h-4 accent-primary"
                />
                <span>
                  Araç kontağı açılınca (telefon şarja girince) yayını{" "}
                  <strong>otomatik başlat</strong>
                </span>
              </label>
              <Link to="/rapor" className="hud-label block mt-4 text-center hover:text-primary">
                → Haftalık Sürüş Raporu
              </Link>
              <p className="text-xs text-muted-foreground mt-4 leading-relaxed">
                "Başlat"a bastığınızda tarayıcı konum izni isteyecek. İzin verdikten sonra yolcular
                konumunuzu ve durağa kalan süreyi görebilecek. Bu sekmeyi{" "}
                <strong>açık tutun</strong>.
              </p>
            </div>
          ) : (
            <>
              <div className="my-3 flex items-center justify-between gap-2 border-y border-border py-3">
                <span className="text-xs font-bold">
                  {!netOnline
                    ? "İnternet yok"
                    : recovering
                      ? "Bağlantı yenileniyor"
                      : !signalOk
                        ? "Konum bekleniyor"
                        : "● Yayında"}{" "}
                  · {connCount} yolcu
                </span>
                <button
                  type="button"
                  onClick={stopBroadcast}
                  className="min-h-10 rounded-full bg-destructive px-4 text-xs font-bold text-destructive-foreground"
                >
                  Seferi bitir
                </button>
              </div>
              <StopPlanner
                realStops={realStops}
                startStopId={startStopId}
                setStartStopId={setStartStopId}
                skipped={skipped}
                setSkipped={setSkipped}
                riderGroups={riderGroups}
              />
              <section className="mt-5 border-t border-border pt-3" aria-label="Yolcu uyarıları">
                <div className="flex items-center justify-between mb-3">
                  <div className="hud-label">Yolcu Uyarıları (sesli)</div>
                  {alerts.length > 0 && (
                    <button
                      onClick={() => setAlerts([])}
                      className="text-xs px-3 py-1.5 rounded-md border border-border hover:bg-muted/50"
                    >
                      Temizle
                    </button>
                  )}
                </div>
                {alerts.length === 0 ? (
                  <div className="text-sm text-muted-foreground">
                    Henüz uyarı yok. Yolcular mikrofonla "ben yokum" dediğinde burada sesli olarak
                    duyacaksın.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2 max-h-56 overflow-y-auto pr-1">
                    {alerts.map((a) => (
                      <div
                        key={a.ts}
                        className="flex items-center gap-3 px-3 py-2 rounded-md border border-border"
                      >
                        <span className="text-lg">{a.kind === "voice" ? "🎙" : "🙅"}</span>
                        <div className="flex-1 text-sm">
                          <div className="font-semibold">{a.stopName ?? "Bilinmeyen durak"}</div>
                          <div className="text-[11px] font-mono text-muted-foreground">
                            {new Date(a.ts).toLocaleTimeString("tr-TR")} ·{" "}
                            {a.kind === "voice" ? "SESLİ MESAJ" : "GELMİYOR"}
                          </div>
                        </div>
                        {a.kind === "voice" && a.audio && (
                          <button
                            onClick={() => void playBase64Audio(a.audio!, a.mime ?? "audio/webm")}
                            className="text-xs px-3 py-1.5 rounded-md border border-border hover:bg-muted/50"
                          >
                            ▶ Dinle
                          </button>
                        )}
                        {a.stopId && !skipped.has(a.stopId) && (
                          <button
                            onClick={() => {
                              const next = new Set(skipped);
                              next.add(a.stopId!);
                              setSkipped(next);
                            }}
                            className="text-xs px-3 py-1.5 rounded-md bg-destructive text-destructive-foreground"
                          >
                            Durağı Atla
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
              <details className="mt-4 border-t border-border py-3">
                <summary className="cursor-pointer text-sm font-semibold">
                  Hava durumu ve sürüş özeti
                </summary>
                <WeatherCard
                  position={
                    position
                      ? { lat: position.coords.latitude, lng: position.coords.longitude }
                      : null
                  }
                />
                <div className="flex items-center justify-between mb-3">
                  <div className="hud-label">Sürüş özeti</div>
                  <button
                    onClick={async () => {
                      const fresh = await resetStats();
                      statsRef.current = fresh;
                      setStats(fresh);
                      filterRef.current = initialFilterState();
                      setLiveSpeed(0);
                    }}
                    className="text-xs px-3 py-1.5 rounded-md border border-border hover:bg-muted/50"
                  >
                    Sıfırla
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <div className="hud-label mb-1">Toplam KM</div>
                    <div className="text-xl font-mono font-bold text-primary">
                      {(stats.totalMeters / 1000).toFixed(2)}
                    </div>
                  </div>
                  <div>
                    <div className="hud-label mb-1">Ortalama Hız</div>
                    <div className="text-xl font-mono font-bold">
                      {Math.round(avgSpeedKmh(stats))}
                      <span className="text-xs text-muted-foreground ml-1">km/s</span>
                    </div>
                  </div>
                  <div>
                    <div className="hud-label mb-1">En Yüksek Hız</div>
                    <div className="text-xl font-mono font-bold">
                      {Math.round(stats.maxSpeedKmh)}
                      <span className="text-xs text-muted-foreground ml-1">km/s</span>
                    </div>
                  </div>
                </div>
                <div className="text-xs text-muted-foreground mt-3 font-mono">
                  HAREKET SÜRESİ: {Math.floor(stats.movingSeconds / 60)} dk
                </div>
                <Link to="/rapor" className="mt-3 block text-sm text-primary">
                  Haftalık sürüş raporu →
                </Link>
              </details>
            </>
          )}
        </div>
      </main>
      {absence && absenceStop && (
        <div
          role="alertdialog"
          aria-label="Yolcu gelmiyor"
          className="absolute inset-x-2 bottom-[calc(68px_+_env(safe-area-inset-bottom))] z-[610] rounded-2xl border border-destructive/70 bg-card px-4 py-3 shadow-lg"
        >
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="text-xl">
              🙅
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-base font-bold">{absenceStop.name}</span>
              <span className="block text-sm text-muted-foreground">{absenceText(absence)}</span>
            </span>
          </div>
          <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            {absence.canSkip ? (
              <>
                <button
                  type="button"
                  onClick={() => closeAbsence(true)}
                  className="min-h-12 rounded-xl bg-destructive px-3 text-sm font-bold text-destructive-foreground"
                >
                  Durağı ve Deturu Atla
                </button>
                <button
                  type="button"
                  onClick={() => closeAbsence(false)}
                  className="min-h-12 rounded-xl border border-border px-5 text-sm font-semibold"
                >
                  Yoksay
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => closeAbsence(false)}
                className="col-span-2 min-h-12 rounded-xl border border-border px-5 text-sm font-semibold"
              >
                Tamam, durağa uğrayacağım
              </button>
            )}
          </div>
        </div>
      )}
      {sessionLost && (
        <DriverSessionAlert
          queued={queuedRecords}
          onSignedIn={() => {
            setSessionLost(false);
            flushQueue();
          }}
        />
      )}
      {running && alertToast && !absence && (
        <button
          type="button"
          onClick={() => {
            setTab(2);
            setAlertToast(null);
          }}
          className="absolute inset-x-2 bottom-[calc(68px_+_env(safe-area-inset-bottom))] z-[600] flex items-center gap-3 rounded-2xl border border-primary/60 bg-card/95 px-4 py-3 text-left shadow-lg"
        >
          <span aria-hidden="true">{alertToast.kind === "voice" ? "🎙" : "🙅"}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">
              {alertToast.stopName ?? "Bilinmeyen durak"}
            </span>
            <span className="text-[11px] text-muted-foreground">
              {alertToast.kind === "voice" ? "Sesli mesaj" : "Gelmiyor"} · dokun ve gör
            </span>
          </span>
        </button>
      )}
      <nav className="mobile-app-nav z-40 border-t border-border bg-card/95 backdrop-blur">
        <div className="mx-auto grid max-w-3xl grid-cols-3">
          {DRIVER_TABS.map((item, index) => {
            const Icon = item.icon;
            return (
              <button
                type="button"
                key={item.id}
                onClick={() => setTab(index)}
                aria-current={index === tab ? "page" : undefined}
                aria-label={`${item.label} sekmesi`}
                className={`relative flex flex-col items-center justify-center gap-1 px-1 py-2.5 text-[11px] font-semibold uppercase ${index === tab ? "text-primary" : "text-muted-foreground"}`}
              >
                <Icon className="h-5 w-5" strokeWidth={1.8} />
                <span className="w-full truncate">{item.label}</span>
                {index === 2 && unreadAlerts > 0 && (
                  <span className="absolute right-1/2 top-1 translate-x-5 rounded-full bg-destructive px-1.5 text-[10px] text-destructive-foreground">
                    {unreadAlerts}
                  </span>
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

function StopPlanner({
  realStops,
  startStopId,
  setStartStopId,
  skipped,
  setSkipped,
  riderGroups,
}: {
  realStops: Stop[];
  startStopId: string;
  setStartStopId: (id: string) => void;
  skipped: Set<string>;
  setSkipped: (s: Set<string>) => void;
  riderGroups: { stopId: string; count: number }[];
}) {
  // Şoför yalnızca durakları görür; ROTA noktaları arka planda otomatik yönetilir.
  const onlyStops = realStops.filter((s) => s.kind === "stop");
  const startIdx = onlyStops.findIndex((s) => s.id === startStopId);
  const riderCount = (id: string) => riderGroups.find((g) => g.stopId === id)?.count ?? 0;
  const toggle = (id: string) => {
    const next = new Set(skipped);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSkipped(next);
  };
  return (
    <div>
      <label className="hud-label block mb-2">Başlangıç</label>
      <select
        value={startStopId}
        onChange={(e) => {
          setStartStopId(e.target.value);
          const idx = onlyStops.findIndex((s) => s.id === e.target.value);
          const next = new Set(skipped);
          onlyStops.slice(0, Math.max(idx, 0)).forEach((s) => next.delete(s.id));
          setSkipped(next);
        }}
        className="w-full bg-input border border-border rounded-md px-3 py-2.5 font-semibold focus:outline-none focus:ring-2 focus:ring-primary"
      >
        {onlyStops.map((s, i) => (
          <option key={s.id} value={s.id}>
            {i}. {s.name}
          </option>
        ))}
      </select>

      <div className="hud-label mt-4 mb-2">Duraklar · gelmeyen durağa dokun</div>
      <div className="grid grid-cols-2 gap-2">
        {onlyStops.map((s, i) => {
          const before = startIdx >= 0 && i < startIdx;
          const isLast = i === onlyStops.length - 1;
          const off = before || skipped.has(s.id);
          const count = riderCount(s.id);
          const locked = before || isLast;
          return (
            <button
              key={s.id}
              type="button"
              disabled={locked}
              aria-pressed={!off}
              onClick={() => toggle(s.id)}
              className={`relative min-w-0 text-left rounded-lg border px-3 py-2.5 transition-colors ${
                off
                  ? "border-border/40 bg-muted/20 text-muted-foreground line-through opacity-50"
                  : count > 0
                    ? "border-green-500/60 bg-green-500/15"
                    : "border-border bg-card"
              } ${locked ? "cursor-not-allowed" : "active:scale-[0.98]"}`}
            >
              <div className="text-[10px] font-mono text-muted-foreground">{i}</div>
              <div className="text-sm font-semibold leading-tight truncate">{s.name}</div>
              {count > 0 && !off && (
                <span className="absolute top-1.5 right-1.5 rounded-full bg-green-500 px-1.5 text-[10px] font-bold text-black">
                  ×{count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
