import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  LngLatBounds,
  Map as MlMap,
  Marker,
  Popup,
  setWorkerUrl,
  type GeoJSONSource,
} from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Stop } from "@/lib/stops";
import {
  BUILDINGS_LAYER,
  buildMapStyle,
  buildingHeight,
  ROUTE_ARROW_IMAGE,
  ROUTE_SOURCE,
} from "@/lib/map-style";
import { requestMotionPermission, wheelAngleFromYaw, yawRate } from "@/lib/steering-gyro";
import {
  HAZARD_RADIUS_M,
  pickSignal,
  signedAngle,
  steerAngle,
  upcomingTurn,
  type Signal,
} from "@/lib/turn-signal";
import { DEFAULT_VEHICLE, type VehicleId } from "@/lib/vehicles";
import { swapVehicle, vehicleBadge } from "@/components/map-vehicle";
import { Eye, LocateFixed, Minus, Plus } from "lucide-react";
import cockpitUrl from "@/assets/cockpit.webp";
import { gearFor, rpmFor, isReversing, REVERSE_MAX_KMH } from "@/lib/gauges";
import { Button } from "@/components/ui/button";

export interface MapViewProps {
  stops: Stop[];
  selectedStopId?: string | null;
  busPosition?: { lat: number; lng: number } | null;
  routePath?: [number, number][] | null;
  center?: [number, number];
  className?: string;
  onMapClick?: (lat: number, lng: number) => void;
  /** YAPILACAKLAR3 #58: araç rozeti — yön oku (derece) */
  busHeading?: number | null;
  /** #58: araç rozeti — hız etiketi (km/s) */
  busSpeedKmh?: number | null;
  /** #58: durak pinlerinde "kalan süre" balonu (durak id → "4 dk") */
  stopEta?: Record<string, string>;
  /** Hava sisliyse araç mavi tonlu sis farı yakar. */
  foggy?: boolean;
  /** Şoförün garajdan seçtiği araç. */
  vehicle?: VehicleId;
  /** Harita sekmesi görünür olduğunda boyutu ve araç odağını yeniler. */
  active?: boolean;
  /** Düz (kuşbakışı) açılır; durak yerleştirme gibi hassas işler için. */
  flat?: boolean;
  /** Sürücü gözü dışarıdan açılıp kapatılır (yolcu: şoförün yayınını izler). */
  cockpitOn?: boolean;
  onCockpitChange?: (on: boolean) => void;
}

const STYLE_URL = "https://tiles.openfreemap.org/styles/dark";
const DEFAULT_CENTER: [number, number] = [39.925, 32.85];
const TILEJSON_URL = "https://tiles.openfreemap.org/planet";
/** 2.5D sürüş görünümü: kamera eğimi ve araca kilitlenme yakınlığı. */
const TILT_PITCH = 58;
const OVERVIEW_PITCH = 52;
/** Sürücü gözü: kamera neredeyse yere paralel, aracın içinden ileri bakar. */
const COCKPIT_PITCH = 78;
const COCKPIT_ZOOM = 20.6;
/** Sürücü gözü: kamera alçak (yaklaşık göz hizası), araç ekranın ortasında. */
const COCKPIT_TOP = 0;
const FOLLOW_ZOOM = 16.6;
/** Konum güncellemeleri arasında araç ve kamera bu sürede kayarak ilerler. */
const GLIDE_MS = 1000;
/** Bu hızın altında GPS yönü güvenilmez; harita boşuna dönmesin. */
const MIN_TURN_KMH = 3;
/** Dururken GPS bu yarıçapın içinde oynarsa araç yerinden kıpırdamaz (metre). */
const STILL_RADIUS_M = 8;
/** Sinyal, sebebi geçtikten sonra bu kadar daha yanık kalır; tek konumda yanıp sönmez. */
const SIGNAL_HOLD_MS = 2500;
/** Direksiyon bu açıyı geçince şoför o yandaki dış aynaya bakar. */
const LOOK_STEER_DEG = 65;

type LatLng = { lat: number; lng: number };

function isNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** a'dan b'ye en kısa yönden açı geçişi (derece). */
function lerpAngle(a: number, b: number, t: number) {
  const diff = ((((b - a) % 360) + 540) % 360) - 180;
  return a + diff * t;
}

/** Güzergâh çizgisinin üstündeki gidiş yönü oku (sağa bakar, çizgi boyunca döner). */
function routeArrowImage() {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.strokeStyle = "#3b2300";
  ctx.lineWidth = 4.5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(12, 8);
  ctx.lineTo(20, 16);
  ctx.lineTo(12, 24);
  ctx.stroke();
  return ctx.getImageData(0, 0, 32, 32);
}

/** Harita işaretçisi: zemine yatan rozetin içinde seçili araç. */
function busElement(vehicle: VehicleId) {
  const root = document.createElement("div");
  root.className = "map-bus-root";
  const badge = vehicleBadge(vehicle);
  badge.setAttribute("aria-label", "Servis aracı");
  root.append(badge);
  return root;
}

/** İki nokta arası yaklaşık mesafe (metre); kısa mesafeler için yeterli. */
function metersBetween(a: LatLng, b: LatLng) {
  const dLat = (b.lat - a.lat) * 111_320;
  const dLng = (b.lng - a.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dLat, dLng);
}

export default function MapView({
  stops,
  selectedStopId,
  busPosition,
  routePath,
  center = DEFAULT_CENTER,
  className = "",
  onMapClick,
  busHeading = null,
  busSpeedKmh = null,
  stopEta,
  foggy = false,
  vehicle = DEFAULT_VEHICLE,
  active = true,
  flat = false,
  cockpitOn,
  onCockpitChange,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const clickRef = useRef(onMapClick);
  clickRef.current = onMapClick;
  const centerRef = useRef(center);

  const followRef = useRef(true);
  const [following, setFollowing] = useState(true);
  const cockpitRef = useRef(false);
  const [cockpit, setCockpit] = useState(false);
  const [shownSignal, setShownSignal] = useState<Signal>(null);
  const [steer, setSteer] = useState(0);
  /** Jiroskop çalışıyorsa direksiyonu o yönetir. */
  const gyroActiveRef = useRef(false);
  const speedMsRef = useRef(0);
  const [gyroOn, setGyroOn] = useState(false);
  /** Şoför dönüşten önce o taraftaki aynaya kısa bir bakış atar. */
  const [glance, setGlance] = useState<"left" | "right" | null>(null);
  const glanceTimerRef = useRef<number | undefined>(undefined);
  const prevSignalRef = useRef<Signal>(null);
  const tiltedRef = useRef(!flat);
  const [tilted, setTilted] = useState(!flat);

  const hasPositionedRef = useRef(false);
  /** Araç konumu ilk gelince haritayı bir kez araca kilitlemek için. */
  const hasBusFocusRef = useRef(false);

  const stopsRef = useRef(stops);
  stopsRef.current = stops;
  const routePathRef = useRef(routePath);
  routePathRef.current = routePath;
  const stopMarkersRef = useRef<Map<string, { marker: Marker; bubble: HTMLSpanElement }>>(
    new Map(),
  );

  const busMarkerRef = useRef<Marker | null>(null);
  const speedMarkerRef = useRef<Marker | null>(null);
  /** Ekranda o an çizili (kayarak ilerleyen) araç konumu ve yönü. */
  const shownPosRef = useRef<LatLng | null>(null);
  const shownHeadingRef = useRef(0);
  const glideFrameRef = useRef(0);
  /** Sinyal lambaları: son gelen GPS yönü ve yanık sinyalin sönme zamanı. */
  const lastHeadingRef = useRef<number | null>(null);
  const signalRef = useRef<{ value: Signal; until: number }>({ value: null, until: 0 });

  /** Takip sırasında her karede ölçüm yapılmasın diye harita yüksekliği saklanır. */
  const heightRef = useRef(0);
  const followPadding = () => Math.round(heightRef.current * 0.28);

  const stopFollow = () => {
    if (!followRef.current) return;
    followRef.current = false;
    setFollowing(false);
  };

  /** Takip kamerası: araç ekranın alt-ortasında, harita gidiş yönüne dönük. */
  const followCamera = (pos: LatLng, bearing: number) => {
    const map = mapRef.current;
    if (!map) return;
    // Görünüm geçişi sürerken kamerayı ezme; yoksa geçiş yarıda takılır.
    if (Date.now() < transitionUntilRef.current) return;
    if (cockpitRef.current) {
      map.jumpTo({
        center: [pos.lng, pos.lat],
        bearing,
        pitch: COCKPIT_PITCH,
        zoom: COCKPIT_ZOOM,
        padding: { top: Math.round(heightRef.current * COCKPIT_TOP) },
      });
      hasBusFocusRef.current = true;
      hasPositionedRef.current = true;
      return;
    }
    const tilt = tiltedRef.current;
    map.jumpTo({
      center: [pos.lng, pos.lat],
      bearing: tilt ? bearing : 0,
      pitch: tilt ? TILT_PITCH : 0,
      zoom: hasBusFocusRef.current ? map.getZoom() : Math.max(map.getZoom(), FOLLOW_ZOOM),
      padding: { top: tilt ? followPadding() : 0 },
    });
    hasBusFocusRef.current = true;
    hasPositionedRef.current = true;
  };

  const applyRoute = () => {
    const source = mapRef.current?.getSource<GeoJSONSource>(ROUTE_SOURCE);
    if (!source) return;
    const path = routePathRef.current;
    source.setData({
      type: "FeatureCollection",
      features:
        path && path.length >= 2
          ? [
              {
                type: "Feature",
                properties: {},
                geometry: {
                  type: "LineString",
                  coordinates: path.map(([lat, lng]) => [lng, lat]),
                },
              },
            ]
          : [],
    });
  };

  /** Boyut oturunca: aracı yeniden ortala ya da (araç yoksa) durakları çerçevele. */
  const settle = () => {
    const map = mapRef.current;
    const container = containerRef.current;
    if (!map || !container || container.clientWidth === 0 || container.clientHeight === 0) return;
    map.resize();
    heightRef.current = container.clientHeight;
    const pos = shownPosRef.current;
    if (pos) {
      if (followRef.current) followCamera(pos, map.getBearing());
      return;
    }
    const list = stopsRef.current;
    if (hasPositionedRef.current || list.length === 0) return;
    const bounds = new LngLatBounds();
    list.forEach((stop) => bounds.extend([stop.lng, stop.lat]));
    map.fitBounds(bounds, {
      padding: 48,
      maxZoom: 14,
      animate: false,
      pitch: tiltedRef.current ? OVERVIEW_PITCH : 0,
    });
    hasPositionedRef.current = true;
  };
  const settleRef = useRef(settle);
  settleRef.current = settle;

  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    // Vite altında MapLibre işçisini kendisi bulamaz; adresi elle verilir.
    setWorkerUrl(workerUrl);
    // Karo adres listesi stil dosyasıyla aynı anda istenir; ilk karolar daha erken gelir.
    void fetch(TILEJSON_URL).catch(() => undefined);
    const map = new MlMap({
      container,
      style: STYLE_URL,
      // Stil çizilmeden önce tek seferde düzenlenir; açılışta yeniden boyama olmaz.
      transformStyle: (_previous, next) => buildMapStyle(next),
      center: [centerRef.current[1], centerRef.current[0]],
      zoom: 11.5,
      pitch: tiltedRef.current ? OVERVIEW_PITCH : 0,
      maxPitch: 85,
      attributionControl: { compact: true },
      // Yüksek çözünürlüklü ekranlarda 3 kat piksel boyamak telefonu yorar.
      pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
      fadeDuration: 120,
      refreshExpiredTiles: false,
      renderWorldCopies: false,
    });
    mapRef.current = map;

    map.on("load", () => {
      // Kaynak bilgisi küçük (i) düğmesinde kapalı başlar; dokununca açılır.
      const credit = container.querySelector(".maplibregl-ctrl-attrib");
      credit?.classList.remove("maplibregl-compact-show");
      credit?.removeAttribute("open");
      const arrow = routeArrowImage();
      if (arrow && !map.hasImage(ROUTE_ARROW_IMAGE)) {
        map.addImage(ROUTE_ARROW_IMAGE, arrow, { pixelRatio: 2 });
      }
      applyRoute();
    });

    map.on("click", (event) => {
      const target = event.originalEvent.target;
      if (target instanceof Element && target.closest(".maplibregl-marker")) return;
      clickRef.current?.(event.lngLat.lat, event.lngLat.lng);
    });
    // Kullanıcı haritayı kendi eliyle oynattığında (sürükleme, yakınlaştırma,
    // döndürme, eğme) takip bırakılır; böylece harita tekrar araca zorlanmaz.
    const onUserMove = (event: { originalEvent?: unknown }) => {
      if (event.originalEvent) stopFollow();
    };
    map.on("dragstart", onUserMove);
    map.on("zoomstart", onUserMove);
    map.on("rotatestart", onUserMove);
    map.on("pitchstart", onUserMove);

    const observer = new ResizeObserver(() => settleRef.current());
    observer.observe(container);

    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(glideFrameRef.current);
      map.remove();
      mapRef.current = null;
      stopMarkersRef.current.clear();
      busMarkerRef.current = null;
      speedMarkerRef.current = null;
      shownPosRef.current = null;
      hasPositionedRef.current = false;
      hasBusFocusRef.current = false;
    };
  }, []);

  const stopEtaRef = useRef(stopEta);
  stopEtaRef.current = stopEta;

  // Pinler yalnızca durak listesi / seçim değişince yeniden çizilir.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    stopMarkersRef.current.forEach(({ marker }) => marker.remove());
    stopMarkersRef.current.clear();

    stops.forEach((stop) => {
      if (stop.kind === "waypoint") return;
      const selected = stop.id === selectedStopId;
      const root = document.createElement("div");
      const wrap = document.createElement("span");
      wrap.className = "map-stop-wrap";
      const dot = document.createElement("span");
      dot.className = `map-stop-marker${selected ? " is-selected" : ""}`;
      const bubble = document.createElement("span");
      bubble.className = `map-eta-bubble${selected ? " is-selected" : ""}`;
      const eta = stopEtaRef.current?.[stop.id];
      bubble.textContent = eta ?? "";
      bubble.hidden = !eta;
      const stem = document.createElement("span");
      stem.className = "map-stop-stem";
      wrap.append(bubble, dot, stem);
      root.append(wrap);
      const marker = new Marker({ element: root, anchor: "bottom" })
        .setLngLat([stop.lng, stop.lat])
        .setPopup(
          new Popup({ offset: 34, closeButton: false }).setText(`${stop.order}. ${stop.name}`),
        )
        .addTo(map);
      stopMarkersRef.current.set(stop.id, { marker, bubble });
    });
    settleRef.current();
  }, [stops, selectedStopId]);

  // #58: kalan süre balonları pinleri yeniden çizmeden güncellenir.
  useEffect(() => {
    stopMarkersRef.current.forEach(({ bubble }, id) => {
      const eta = stopEta?.[id];
      bubble.textContent = eta ?? "";
      bubble.hidden = !eta;
    });
  }, [stopEta]);

  // Harita önce gizli sekmede kurulabilir; sekme açılınca gerçek ölçüyü al.
  useEffect(() => {
    if (!active) return;
    const frame = window.requestAnimationFrame(() => settleRef.current());
    return () => window.cancelAnimationFrame(frame);
  }, [active]);

  useEffect(() => {
    applyRoute();
  }, [routePath]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    window.cancelAnimationFrame(glideFrameRef.current);
    if (!busPosition) {
      busMarkerRef.current?.remove();
      speedMarkerRef.current?.remove();
      busMarkerRef.current = null;
      speedMarkerRef.current = null;
      shownPosRef.current = null;
      hasBusFocusRef.current = false;
      return;
    }

    const kmh = isNum(busSpeedKmh) ? Math.round(busSpeedKmh) : null;
    const heading = isNum(busHeading) ? busHeading : null;
    /** Hız bilgisi var ve yürüme hızının altında: araç duruyor sayılır. */
    const stopped = kmh !== null && kmh < MIN_TURN_KMH;

    if (!busMarkerRef.current) {
      busMarkerRef.current = new Marker({
        element: busElement(vehicle),
        rotationAlignment: "map",
        pitchAlignment: "map",
      })
        .setLngLat([busPosition.lng, busPosition.lat])
        .addTo(map);
      const pill = document.createElement("div");
      const pillText = document.createElement("span");
      pillText.className = "map-bus-speed";
      pill.append(pillText);
      speedMarkerRef.current = new Marker({ element: pill, offset: [0, 44] })
        .setLngLat([busPosition.lng, busPosition.lat])
        .addTo(map);
      shownPosRef.current = null;
      if (heading !== null) shownHeadingRef.current = heading;
    }
    const busMarker = busMarkerRef.current;
    const speedMarker = speedMarkerRef.current;

    const busEl = busMarker.getElement();
    busEl.style.zIndex = "5";
    const badge = busEl.querySelector<HTMLElement>(".map-bus-badge");
    if (badge) swapVehicle(badge, vehicle);

    // Sinyaller: durakta dörtlü, yolda yaklaşan dönüşe göre sağ/sol.
    const headingDelta =
      heading !== null && lastHeadingRef.current !== null
        ? signedAngle(lastHeadingRef.current, heading)
        : null;
    if (heading !== null && !stopped) lastHeadingRef.current = heading;
    const routeTurn = upcomingTurn(routePathRef.current, busPosition);
    const wanted = pickSignal({
      nearStop: stopsRef.current.some(
        (stop) => stop.kind !== "waypoint" && metersBetween(stop, busPosition) <= HAZARD_RADIUS_M,
      ),
      moving: !stopped,
      routeTurn,
      headingDelta,
    });
    speedMsRef.current = stopped ? 0 : (busSpeedKmh ?? 0) / 3.6;
    if (!gyroActiveRef.current) setSteer(steerAngle(headingDelta, routeTurn, !stopped));
    const nowMs = Date.now();
    if (wanted) signalRef.current = { value: wanted, until: nowMs + SIGNAL_HOLD_MS };
    else if (nowMs >= signalRef.current.until) signalRef.current = { value: null, until: 0 };
    const signal = signalRef.current.value;
    setShownSignal(signal);
    if ((signal === "left" || signal === "right") && prevSignalRef.current !== signal) {
      setGlance(signal);
      window.clearTimeout(glanceTimerRef.current);
      glanceTimerRef.current = window.setTimeout(() => setGlance(null), 1600);
    }
    prevSignalRef.current = signal;
    badge?.classList.toggle("sig-left", signal === "left");
    badge?.classList.toggle("sig-right", signal === "right");
    badge?.classList.toggle("sig-hazard", signal === "hazard");
    // Dururken park farı, yolda normal far; siste ikisi de mavi tona döner.
    badge?.classList.toggle("is-parked", stopped);
    badge?.classList.toggle("is-fog", foggy);
    const ring = busEl.querySelector(".map-bus-ring");
    ring?.classList.toggle("is-moving", !stopped);
    ring?.classList.toggle("is-stopped", stopped);
    const pillText = speedMarker?.getElement().querySelector<HTMLElement>(".map-bus-speed");
    if (pillText) {
      pillText.textContent = kmh === null ? "" : `${kmh} km/s`;
      pillText.hidden = kmh === null;
    }
    if (speedMarker) speedMarker.getElement().style.zIndex = "6";

    const shown = shownPosRef.current;
    // Duruş filtresi: araç dururken küçük GPS oynamaları yok sayılır, yön dondurulur.
    const still = !!shown && stopped && metersBetween(shown, busPosition) < STILL_RADIUS_M;
    const target = still && shown ? shown : busPosition;
    const fromPos = shown ?? busPosition;
    const fromHeading = shownHeadingRef.current;
    const turns = heading !== null && !stopped;
    const toHeading = turns ? (heading ?? fromHeading) : fromHeading;
    const fromBearing = map.getBearing();
    const toBearing = turns && hasBusFocusRef.current ? (heading ?? fromBearing) : fromBearing;
    // İlk konumda ve büyük sıçramalarda (yeniden bağlanma) kaydırma yapılmaz.
    const far =
      Math.abs(fromPos.lat - target.lat) > 0.01 || Math.abs(fromPos.lng - target.lng) > 0.01;
    const instant = !shown || far || still || !hasBusFocusRef.current;
    const startedAt = performance.now();

    const step = (now: number) => {
      const t = instant ? 1 : Math.min(1, (now - startedAt) / GLIDE_MS);
      const pos = {
        lat: fromPos.lat + (target.lat - fromPos.lat) * t,
        lng: fromPos.lng + (target.lng - fromPos.lng) * t,
      };
      const shownHeading = lerpAngle(fromHeading, toHeading, t);
      shownPosRef.current = pos;
      shownHeadingRef.current = shownHeading;
      busMarker.setLngLat([pos.lng, pos.lat]).setRotation(shownHeading);
      speedMarker?.setLngLat([pos.lng, pos.lat]);
      if (followRef.current) {
        const firstFocus = !hasBusFocusRef.current;
        followCamera(
          pos,
          firstFocus && turns ? (heading ?? fromBearing) : lerpAngle(fromBearing, toBearing, t),
        );
      }
      if (t < 1) glideFrameRef.current = window.requestAnimationFrame(step);
    };
    step(startedAt);

    return () => window.cancelAnimationFrame(glideFrameRef.current);
  }, [busPosition, busHeading, busSpeedKmh, foggy, vehicle]);

  const transitionUntilRef = useRef(0);
  const followBus = (resetZoom = false) => {
    const map = mapRef.current;
    const pos = shownPosRef.current;
    if (!map || !pos) return;
    followRef.current = true;
    setFollowing(true);
    const tilt = tiltedRef.current;
    const kmh = isNum(busSpeedKmh) ? busSpeedKmh : null;
    const heading =
      isNum(busHeading) && (kmh === null || kmh >= MIN_TURN_KMH) ? busHeading : map.getBearing();
    map.easeTo({
      center: [pos.lng, pos.lat],
      zoom: resetZoom ? FOLLOW_ZOOM : Math.max(map.getZoom(), FOLLOW_ZOOM),
      pitch: tilt ? TILT_PITCH : 0,
      bearing: tilt ? heading : 0,
      padding: { top: tilt ? followPadding() : 0 },
      duration: 600,
    });
  };

  const hasBus = !!busPosition;
  useEffect(() => {
    if (cockpitOn === undefined || flat) return;
    setCockpitMode(cockpitOn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cockpitOn, hasBus]);
  const cockpitCbRef = useRef(onCockpitChange);
  cockpitCbRef.current = onCockpitChange;
  const noseRef = useRef<number | null>(null);
  const reversing = isReversing(
    noseRef.current,
    isNum(busHeading) ? busHeading : null,
    busSpeedKmh,
  );
  if (!reversing && isNum(busHeading) && isNum(busSpeedKmh) && busSpeedKmh >= 3)
    noseRef.current = busHeading;
  void REVERSE_MAX_KMH;
  const toggleCockpit = () => {
    if (!cockpitRef.current) void requestMotionPermission().then(setGyroOn);
    setCockpitMode(!cockpitRef.current);
  };
  // Jiroskop: telefonun dönüş hızı + araç hızı → gerçek direksiyon açısı (1,5 tura kadar).
  useEffect(() => {
    if (!cockpit || !gyroOn) return;
    let smooth = 0;
    let last = 0;
    let gotData = false;
    const onMotion = (e: DeviceMotionEvent) => {
      const r = e.rotationRate;
      const g = e.accelerationIncludingGravity;
      if (!r || !g || r.alpha == null || g.x == null) return;
      gotData = true;
      gyroActiveRef.current = true;
      const yaw = yawRate(
        { alpha: r.alpha ?? 0, beta: r.beta ?? 0, gamma: r.gamma ?? 0 },
        { x: g.x ?? 0, y: g.y ?? 0, z: g.z ?? 0 },
      );
      const angle = wheelAngleFromYaw(yaw, speedMsRef.current);
      if (angle === null) return; // dururken direksiyon olduğu yerde kalır
      smooth += (angle - smooth) * 0.15;
      const now = performance.now();
      if (now - last > 50) {
        last = now;
        setSteer(Math.round(smooth));
      }
    };
    window.addEventListener("devicemotion", onMotion);
    return () => {
      window.removeEventListener("devicemotion", onMotion);
      if (gotData) gyroActiveRef.current = false;
    };
  }, [cockpit, gyroOn]);
  const setCockpitMode = (next: boolean) => {
    const map = mapRef.current;
    const pos = shownPosRef.current;
    if (!map || !pos || next === cockpitRef.current) return;
    cockpitCbRef.current?.(next);
    cockpitRef.current = next;
    setCockpit(next);
    if (map.getLayer(BUILDINGS_LAYER)) {
      map.setPaintProperty(BUILDINGS_LAYER, "fill-extrusion-height", buildingHeight(next));
    }
    const busEl = busMarkerRef.current?.getElement();
    if (busEl) busEl.style.visibility = next ? "hidden" : "";
    const speedEl = speedMarkerRef.current?.getElement();
    if (speedEl) speedEl.style.visibility = next ? "hidden" : "";
    followRef.current = true;
    setFollowing(true);
    transitionUntilRef.current = Date.now() + (next ? 950 : 650);
    if (!next) {
      followBus(true);
      return;
    }
    map.easeTo({
      center: [pos.lng, pos.lat],
      bearing: isNum(busHeading) ? busHeading : map.getBearing(),
      pitch: COCKPIT_PITCH,
      zoom: COCKPIT_ZOOM,
      padding: { top: Math.round(heightRef.current * COCKPIT_TOP) },
      duration: 900,
    });
  };

  const changeZoom = (delta: number) => {
    const map = mapRef.current;
    if (!map) return;
    stopFollow();
    map.easeTo({ zoom: map.getZoom() + delta, duration: 300 });
  };

  const toggleTilt = () => {
    const map = mapRef.current;
    if (!map) return;
    const next = !tiltedRef.current;
    tiltedRef.current = next;
    setTilted(next);
    map.easeTo({
      pitch: next ? (shownPosRef.current ? TILT_PITCH : OVERVIEW_PITCH) : 0,
      bearing: next ? map.getBearing() : 0,
      padding: {
        top: next && followRef.current && shownPosRef.current ? followPadding() : 0,
      },
      duration: 500,
    });
  };

  // Sinyal ya da kırık direksiyon: o yana bakılır; direksiyon ±LOOK_STEER_DEG içine dönünce bakış biter.
  const lookSide: "left" | "right" | null =
    steer <= -LOOK_STEER_DEG || shownSignal === "left"
      ? "left"
      : steer >= LOOK_STEER_DEG || shownSignal === "right"
        ? "right"
        : null;
  return (
    <div className={`relative h-full w-full ${className}`}>
      {/* MapLibre kendi stiliyle kabı "relative" yapar; ölçüyü dış sarmalayıcı verir. */}
      <div className="absolute inset-0">
        <div ref={containerRef} className="h-full w-full" />
      </div>
      {cockpit && (
        <div className="pointer-events-none absolute inset-0 z-[400]" aria-hidden="true">
          <div className="cockpit-stage absolute inset-0 overflow-hidden">
            <div className="cockpit-headliner" />
            <div
              className={`cockpit-frame ${glance === "right" ? "is-glance-right" : glance === "left" ? "is-glance-left" : ""}`}
            >
              <img
                src={cockpitUrl}
                alt=""
                className="absolute inset-0 h-full w-full"
                draggable={false}
              />
              {/* Direksiyon: resmin direksiyon dairesi kesilip yol kıvrımına göre döndürülür. */}
              <div className="cockpit-wheel" style={{ transform: `rotate(${steer}deg)` }}>
                <img src={cockpitUrl} alt="" draggable={false} />
              </div>
              <CockpitGauges speedKmh={busSpeedKmh} signal={shownSignal} reversing={reversing} />
            </div>
            {/* Şoför o tarafa bakınca dış ayna belirir; direksiyon toparlanınca çekilir. */}
            <div className={`cockpit-mirror is-left ${lookSide === "left" ? "is-shown" : ""}`}>
              <span
                className={`cockpit-mirror-signal ${shownSignal === "left" || shownSignal === "hazard" ? "is-on" : ""}`}
              />
            </div>
            <div className={`cockpit-mirror is-right ${lookSide === "right" ? "is-shown" : ""}`}>
              <span
                className={`cockpit-mirror-signal ${shownSignal === "right" || shownSignal === "hazard" ? "is-on" : ""}`}
              />
            </div>
          </div>
        </div>
      )}
      <div
        className={`absolute right-3 top-5 z-[500] flex-col overflow-hidden ${cockpit ? "hidden" : "flex"} rounded-full border border-border bg-card/95 shadow-lg backdrop-blur`}
      >
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => changeZoom(1)}
          className="h-11 w-11 rounded-none border-b border-border"
          aria-label="Yakınlaştır"
          title="Yakınlaştır"
        >
          <Plus className="h-5 w-5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => changeZoom(-1)}
          className="h-11 w-11 rounded-none border-b border-border"
          aria-label="Uzaklaştır"
          title="Uzaklaştır"
        >
          <Minus className="h-5 w-5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={toggleTilt}
          aria-pressed={tilted}
          className={`h-11 w-11 rounded-none text-xs font-black ${tilted ? "text-primary" : "text-foreground"}`}
          aria-label={tilted ? "Düz haritaya geç" : "3D görünüme geç"}
          title={tilted ? "Düz haritaya geç" : "3D görünüme geç"}
        >
          {tilted ? "3D" : "2D"}
        </Button>
      </div>
      {busPosition && !flat && (
        <Button
          type="button"
          variant="secondary"
          onClick={toggleCockpit}
          aria-pressed={cockpit}
          className={`absolute bottom-3 right-3 z-[500] h-10 gap-2 rounded-full border border-border bg-card/95 px-3 shadow-lg backdrop-blur ${cockpit ? "text-primary" : "text-foreground"}`}
          aria-label={cockpit ? "Sürücü gözünden çık" : "Sürücü gözü"}
          title={cockpit ? "Sürücü gözünden çık" : "Sürücü gözü"}
        >
          <Eye className="h-4 w-4" />
          <span className="text-xs font-bold">{cockpit ? "Haritaya dön" : "Sürücü gözü"}</span>
        </Button>
      )}
      {busPosition && (
        <Button
          type="button"
          variant="secondary"
          onClick={() => followBus()}
          className={`absolute bottom-3 left-3 z-[500] h-10 gap-2 rounded-full border border-border bg-card/95 px-3 shadow-lg backdrop-blur ${following ? "text-primary" : "text-foreground"}`}
          aria-label="Aracı haritada ortala"
          title="Aracı haritada ortala"
        >
          <LocateFixed className="h-4 w-4" />
          <span className="text-xs font-bold">Ortala</span>
        </Button>
      )}
    </div>
  );
}

/** Kadran yuvalarına oturan net dijital göstergeler (resim koordinatları 1008×1681). */
function CockpitGauges({
  speedKmh,
  signal,
  reversing,
}: {
  speedKmh: number | null;
  signal: Signal;
  reversing: boolean;
}) {
  const speed = isNum(speedKmh) ? Math.max(0, Math.round(speedKmh)) : 0;
  const rpm = rpmFor(isNum(speedKmh) ? speedKmh : 0, reversing);
  const gear = gearFor(isNum(speedKmh) ? speedKmh : 0, reversing);
  const left = signal === "left" || signal === "hazard";
  const right = signal === "right" || signal === "hazard";
  return (
    <>
      <div className="cockpit-gauge is-rpm">
        <AnalogDial value={rpm / 1000} max={8} major={1} minor={0.5} redFrom={6} unit="x1000/dk" />
      </div>
      <div className="cockpit-gauge is-speed">
        <AnalogDial
          value={speed}
          max={180}
          major={20}
          minor={10}
          unit="km/s"
          readout={String(speed)}
        />
      </div>
      <div className="cockpit-gauge is-center">
        <svg viewBox="0 0 86 120" className="h-full w-full">
          <rect
            x="1"
            y="1"
            width="84"
            height="118"
            rx="8"
            fill="#06080c"
            stroke="#1f2733"
            strokeWidth="2"
          />
          <path
            d="M4 26 L26 8 L26 44 Z"
            fill={left ? "#3dff7a" : "#1d2a22"}
            className={left ? "cockpit-arrow-on" : ""}
          />
          <path
            d="M82 26 L60 8 L60 44 Z"
            fill={right ? "#3dff7a" : "#1d2a22"}
            className={right ? "cockpit-arrow-on" : ""}
          />
          <path
            d="M43 12 L54 36 L32 36 Z"
            fill="none"
            stroke={signal === "hazard" ? "#ff3b30" : "#3a2a2a"}
            strokeWidth="3"
            strokeLinejoin="round"
            className={signal === "hazard" ? "cockpit-arrow-on" : ""}
          />
          <text
            x="43"
            y="92"
            textAnchor="middle"
            fill="#fff"
            fontSize="44"
            fontWeight="900"
            fontFamily="ui-sans-serif, system-ui"
          >
            {gear}
          </text>
          <text
            x="43"
            y="108"
            textAnchor="middle"
            fill="#9fb0c4"
            fontSize="10"
            fontWeight="700"
            fontFamily="ui-sans-serif, system-ui"
          >
            VİTES
          </text>
        </svg>
      </div>
    </>
  );
}

/** Analog kadran: 270° yay, beyaz çizgi ve rakamlar, kırmızı ibre gerçek değere göre döner. */
function AnalogDial({
  value,
  max,
  major,
  minor,
  unit,
  redFrom,
  readout,
}: {
  value: number;
  max: number;
  major: number;
  minor: number;
  unit: string;
  redFrom?: number;
  readout?: string;
}) {
  const START = -135;
  const SWEEP = 270;
  const angleOf = (v: number) => START + (Math.min(max, Math.max(0, v)) / max) * SWEEP;
  const ticks: ReactNode[] = [];
  for (let v = 0; v <= max + 1e-6; v += minor) {
    const isMajor = Math.abs(v / major - Math.round(v / major)) < 1e-6;
    const rad = ((angleOf(v) - 90) * Math.PI) / 180;
    const r1 = isMajor ? 37 : 40;
    const red = redFrom !== undefined && v >= redFrom;
    ticks.push(
      <line
        key={`t${v}`}
        x1={50 + Math.cos(rad) * r1}
        y1={50 + Math.sin(rad) * r1}
        x2={50 + Math.cos(rad) * 44}
        y2={50 + Math.sin(rad) * 44}
        stroke={red ? "#ff3b30" : "#e8edf3"}
        strokeWidth={isMajor ? 2 : 1}
      />,
    );
    if (isMajor && v > 0) {
      ticks.push(
        <text
          key={`n${v}`}
          x={50 + Math.cos(rad) * 29}
          y={50 + Math.sin(rad) * 29 + 3.5}
          textAnchor="middle"
          fill={red ? "#ff3b30" : "#e8edf3"}
          fontSize={max > 100 ? 8 : 10}
          fontWeight="700"
          fontFamily="ui-sans-serif, system-ui"
        >
          {Math.round(v)}
        </text>,
      );
    }
  }
  return (
    <svg viewBox="0 0 100 100" className="h-full w-full">
      <circle cx="50" cy="50" r="49" fill="#06080c" stroke="#2a313b" strokeWidth="1.5" />
      {ticks}
      <text
        x="50"
        y="74"
        textAnchor="middle"
        fill="#9fb0c4"
        fontSize="7"
        fontWeight="700"
        fontFamily="ui-sans-serif, system-ui"
      >
        {unit}
      </text>
      {readout !== undefined && (
        <text
          x="50"
          y="86"
          textAnchor="middle"
          fill="#fff"
          fontSize="10"
          fontWeight="900"
          fontFamily="ui-sans-serif, system-ui"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {readout}
        </text>
      )}
      <g
        style={{
          transform: `rotate(${angleOf(value)}deg)`,
          transformOrigin: "50px 50px",
          transition: "transform 0.6s ease-out",
        }}
      >
        <line
          x1="50"
          y1="56"
          x2="50"
          y2="12"
          stroke="#ff2a1a"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </g>
      <circle cx="50" cy="50" r="4.5" fill="#1a1f26" stroke="#ff2a1a" strokeWidth="1" />
    </svg>
  );
}
