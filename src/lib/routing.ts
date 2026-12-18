import { OSRM_BASE } from "./service-config";
import { combineLegSeconds, type TravelStats } from "./travel-stats";

/** #39: OSRM public demo yavaş/kapalı olabilir — her istek zaman aşımlı. */
export const OSRM_TIMEOUT_MS = 7000;

async function fetchWithTimeout(url: string, ms = OSRM_TIMEOUT_MS): Promise<Response | null> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    const res = await fetch(url, { signal: ctrl.signal });
    clearTimeout(t);
    return res;
  } catch {
    return null;
  }
}

export interface RouteResult {
  path: [number, number][]; // [lat, lng]
  distanceM: number;
  durationS: number;
  /** Ardışık noktalar arası süreler (saniye); OSRM vermezse boş. */
  legsS: number[];
}

// OSRM üzerinden çoklu-nokta rota hesapla
export async function getRoute(
  points: { lat: number; lng: number }[],
): Promise<RouteResult | null> {
  if (points.length < 2) return null;
  const coords = points.map((p) => `${p.lng},${p.lat}`).join(";");
  const url = `${OSRM_BASE}/route/v1/driving/${coords}?overview=full&geometries=geojson`;
  try {
    const res = await fetchWithTimeout(url);
    if (!res || !res.ok) return null;
    const data = await res.json();
    const r = data.routes?.[0];
    if (!r) return null;
    const path: [number, number][] = r.geometry.coordinates.map(([lng, lat]: [number, number]) => [
      lat,
      lng,
    ]);
    const legsS: number[] = Array.isArray(r.legs)
      ? r.legs.map((leg: { duration?: number }) => Number(leg.duration) || 0)
      : [];
    return { path, distanceM: r.distance, durationS: r.duration, legsS };
  } catch {
    return null;
  }
}

// Servis konumundan hedef durağa ETA (saniye)
export async function getEta(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
): Promise<{ durationS: number; distanceM: number } | null> {
  const url = `${OSRM_BASE}/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=false`;
  try {
    const res = await fetchWithTimeout(url);
    if (!res || !res.ok) return null;
    const data = await res.json();
    const r = data.routes?.[0];
    if (!r) return null;
    return { durationS: r.duration, distanceM: r.distance };
  } catch {
    return null;
  }
}

export function formatEta(seconds: number): { minutes: number; secs: number; text: string } {
  const total = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  const text = minutes > 0 ? `${minutes} dakika ${secs} saniye` : `${secs} saniye`;
  return { minutes, secs, text };
}

// İki nokta arası kuş uçuşu mesafe (metre)
export function haversineM(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const la1 = (a.lat * Math.PI) / 180;
  const la2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Her gerçek durakta yolcu alma/indirme için ortalama bekleme (saniye)
export const DWELL_SECONDS_PER_STOP = 45;

export interface RouteEtaResult {
  durationS: number;
  distanceM: number;
  viaStops: number; // hedeften önce uğranacak durak sayısı
  dwellS: number;
  /** Öğrenilmiş gerçek süreyle hesaplanan durak arası sayısı. */
  learnedLegs?: number;
}

type EtaPoint = { lat: number; lng: number; kind?: string; id?: string };

/**
 * Süre hesabında kullanılacak nokta dizisi: araç + hedefe kadar SIRADAKİ noktalar.
 * `pending` yalnızca henüz geçilmemiş noktaları içerir; geride kalan hiçbir nokta
 * hesaba girmez (tek yönlü ilerleme). Hedef geçilmişse null döner.
 */
export function etaWaypoints(
  from: { lat: number; lng: number },
  pending: EtaPoint[],
  targetId: string,
): EtaPoint[] | null {
  const targetIdx = pending.findIndex((p) => p.id === targetId);
  if (targetIdx === -1) return null;
  return [from, ...pending.slice(0, targetIdx + 1)];
}

/** Tahmini varış saati, "07:08" biçiminde (cihazın yerel saati). */
export function arrivalClock(durationS: number, now: Date = new Date()): string {
  const at = new Date(now.getTime() + Math.max(0, durationS) * 1000);
  return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
}

/**
 * Güzergâha sadık ETA: servis konumundan hedefe kadar SIRADAKİ tüm
 * durak/rota noktalarından geçerek hesaplar ve ara duraklardaki
 * bekleme sürelerini ekler. Kuş uçuşu / doğrudan rota kullanılmaz.
 * `pending`: henüz geçilmemiş noktalar, sırasıyla — geçilenler verilmez, böylece
 * süre hiçbir zaman geride kalan duraklara geri dönmez.
 * stats verilirse durak araları için OSRM'nin teorik süresi yerine öğrenilmiş
 * gerçek ortalama kullanılır (o süre önceki duraktaki beklemeyi zaten içerir).
 */
export async function getRouteEta(
  from: { lat: number; lng: number },
  pending: EtaPoint[],
  targetId: string,
  stats?: TravelStats | null,
): Promise<RouteEtaResult | null> {
  const waypoints = etaWaypoints(from, pending, targetId);
  if (!waypoints) return null;
  const between = waypoints.slice(1, -1);

  const r = await getRoute(waypoints);
  if (!r) return null;

  const viaStops = between.filter((p) => (p.kind ?? "stop") === "stop").length;
  if (stats && r.legsS.length === waypoints.length - 1) {
    const learned = combineLegSeconds(waypoints, r.legsS, stats, DWELL_SECONDS_PER_STOP);
    return { distanceM: r.distanceM, viaStops, ...learned };
  }
  const dwellS = viaStops * DWELL_SECONDS_PER_STOP;
  return {
    durationS: r.durationS + dwellS,
    distanceM: r.distanceM,
    viaStops,
    dwellS,
  };
}
