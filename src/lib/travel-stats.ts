// Öğrenilmiş durak arası süreler: şoförün gerçek seferlerinden çıkan son 5 günün ortalaması.
import { pushRequest } from "@/lib/web-push";

export interface TravelStat {
  /** Önceki durağa varıştan bu durağa varışa kadar geçen süre (bekleme dahil). */
  seconds: number;
  distanceM: number;
  days: number;
}
export type TravelStats = Record<string, TravelStat>;

export const pairKey = (fromStopId: string, toStopId: string) => `${fromStopId}>${toStopId}`;

/**
 * OSRM bacak sürelerini durak aralarına toplar. Öğrenilmiş süresi olan durak arası için
 * o süre kullanılır ve önceki duraktaki bekleme ayrıca eklenmez (öğrenilen süre onu içerir);
 * olmayanlarda OSRM süresi + sabit bekleme kalır. Araçtan ilk durağa kadar olan parça her
 * zaman OSRM'dir. waypoints: [araç, ...aradaki noktalar, hedef]; legsS bir eksik uzunluktadır.
 */
export function combineLegSeconds(
  waypoints: { id?: string; kind?: string }[],
  legsS: number[],
  stats: TravelStats,
  dwellPerStopS: number,
): { durationS: number; dwellS: number; learnedLegs: number } {
  let durationS = 0;
  let dwellS = 0;
  let learnedLegs = 0;
  let fromStopId: string | null = null;
  let osrmS = 0;
  const last = waypoints.length - 1;
  for (let i = 1; i <= last; i++) {
    osrmS += legsS[i - 1] ?? 0;
    const point = waypoints[i]!;
    const isStop = (point.kind ?? "stop") === "stop";
    if (!isStop && i !== last) continue;
    const learned = fromStopId && point.id ? stats[pairKey(fromStopId, point.id)] : undefined;
    if (learned && learned.seconds > 0) {
      durationS += learned.seconds;
      learnedLegs += 1;
    } else {
      const dwell = fromStopId ? dwellPerStopS : 0;
      durationS += osrmS + dwell;
      dwellS += dwell;
    }
    fromStopId = isStop ? (point.id ?? null) : null;
    osrmS = 0;
  }
  return { durationS, dwellS, learnedLegs };
}

const CACHE_KEY = "servistakip-travel-stats";
const CACHE_MS = 6 * 3600 * 1000;

function readCache(): { ts: number; stats: TravelStats } | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts?: number; stats?: TravelStats };
    return typeof parsed.ts === "number" && parsed.stats
      ? { ts: parsed.ts, stats: parsed.stats }
      : null;
  } catch {
    return null;
  }
}

/** Sunucudan öğrenilmiş süreleri alır; ulaşılamazsa son kaydedilen (ya da boş) döner. */
export async function loadTravelStats(now = Date.now()): Promise<TravelStats> {
  const cached = readCache();
  if (cached && now - cached.ts < CACHE_MS) return cached.stats;
  try {
    const result = await pushRequest("travel-stats");
    const stats: TravelStats = {};
    for (const row of result.stats ?? []) {
      if (!(row.seconds > 0)) continue;
      stats[pairKey(row.from_stop, row.to_stop)] = {
        seconds: Number(row.seconds),
        distanceM: Number(row.distance_m),
        days: Number(row.days),
      };
    }
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: now, stats }));
    } catch {
      /* ignore */
    }
    return stats;
  } catch {
    return cached?.stats ?? {};
  }
}
