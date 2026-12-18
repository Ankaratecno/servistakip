// Şoför seferde duraklara vardıkça önceki duraktan geçen gerçek süreyi ve mesafeyi çıkarır.
import { haversineM } from "@/lib/routing";
import { SessionExpiredError } from "@/lib/driver-auth";
import { PushError, pushRequest } from "@/lib/web-push";
import { travelAvgKmh, travelPlausible } from "../../deployment/servistakip-push/rules";

/** Durağa bu kadar yaklaşınca varış sayılır. */
export const LEARN_RADIUS_M = 50;
/** GPS doğruluğu bundan iyi olmalı (metre). */
export const LEARN_ACCURACY_M = 35;
/** Art arda bu kadar iyi konum gerekir. */
export const LEARN_GOOD_FIXES = 2;
/** GPS titremesini mesafeye katmamak için en küçük adım. */
const MIN_STEP_M = 10;

export interface TravelRecord {
  fromStopId: string;
  toStopId: string;
  /** Önceki durağa varıştan bu durağa varışa kadar (bekleme dahil). */
  seconds: number;
  distanceM: number;
  avgKmh: number;
}

export interface TravelState {
  lastStopId: string | null;
  lastArrivalTs: number;
  meters: number;
  lastPoint: { lat: number; lng: number } | null;
  candidate: string | null;
  goodFixes: number;
}

export const initialTravelState = (): TravelState => ({
  lastStopId: null,
  lastArrivalTs: 0,
  meters: 0,
  lastPoint: null,
  candidate: null,
  goodFixes: 0,
});

/**
 * Bir GPS konumunu işler. Araç yeni bir durağa vardıysa (50 m içinde, doğruluk 35 m'den iyi,
 * art arda 2 iyi konum) ve önceki durak biliniyorsa aradaki geçiş kaydını döndürür.
 */
export function ingestTravelFix(
  state: TravelState,
  fix: { lat: number; lng: number; accuracyM: number | null | undefined; ts: number },
  stops: { id: string; lat: number; lng: number; kind?: string }[],
): TravelRecord | null {
  const good =
    fix.accuracyM != null && Number.isFinite(fix.accuracyM) && fix.accuracyM < LEARN_ACCURACY_M;
  if (!good) {
    state.candidate = null;
    state.goodFixes = 0;
    return null;
  }
  if (state.lastPoint) {
    const step = haversineM(state.lastPoint, fix);
    if (step >= MIN_STEP_M) {
      state.meters += step;
      state.lastPoint = { lat: fix.lat, lng: fix.lng };
    }
  } else state.lastPoint = { lat: fix.lat, lng: fix.lng };

  let near: { id: string; d: number } | null = null;
  for (const stop of stops) {
    if ((stop.kind ?? "stop") !== "stop") continue;
    const d = haversineM(fix, stop);
    if (d <= LEARN_RADIUS_M && (!near || d < near.d)) near = { id: stop.id, d };
  }
  if (!near || near.id === state.lastStopId) {
    state.candidate = null;
    state.goodFixes = 0;
    return null;
  }
  if (state.candidate !== near.id) {
    state.candidate = near.id;
    state.goodFixes = 1;
  } else state.goodFixes += 1;
  if (state.goodFixes < LEARN_GOOD_FIXES) return null;

  const fromStopId = state.lastStopId;
  const seconds = Math.round((fix.ts - state.lastArrivalTs) / 1000);
  const distanceM = Math.round(state.meters);
  state.lastStopId = near.id;
  state.lastArrivalTs = fix.ts;
  state.meters = 0;
  state.candidate = null;
  state.goodFixes = 0;
  if (!fromStopId || !travelPlausible(seconds, distanceM)) return null;
  return {
    fromStopId,
    toStopId: near.id,
    seconds,
    distanceM,
    avgKmh: travelAvgKmh(seconds, distanceM),
  };
}

const QUEUE_KEY = "servistakip-travel-queue";
type Queued = TravelRecord & { tripId: string };

function readQueue(): Queued[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]") as unknown;
    return Array.isArray(parsed) ? (parsed as Queued[]) : [];
  } catch {
    return [];
  }
}
function writeQueue(items: Queued[]) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(items.slice(-50)));
  } catch {
    /* ignore */
  }
}

/** Kuyruğun durumu: hepsi gitti, internet bekleniyor ya da şoför oturumu düştü. */
export type QueueResult = "sent" | "offline" | "session";

/** Telefonda gönderilmeyi bekleyen geçiş kaydı sayısı. */
export function queuedTravelCount(): number {
  return readQueue().length;
}

/**
 * Bekleyen kayıtları sırayla yollar. İnternet ya da şoför oturumu yoksa kayıtlar
 * silinmez, kuyrukta bekler; yalnızca sunucunun geçersiz bulduğu kayıt düşer.
 */
export async function flushTravelQueue(getToken: () => Promise<string>): Promise<QueueResult> {
  const pending = readQueue();
  if (pending.length === 0) return "sent";
  let token: string;
  try {
    token = await getToken();
  } catch (error) {
    return error instanceof SessionExpiredError ? "session" : "offline";
  }
  for (const item of pending) {
    try {
      await pushRequest(
        "travel-record",
        {
          tripId: item.tripId,
          fromStopId: item.fromStopId,
          toStopId: item.toStopId,
          seconds: item.seconds,
          distanceM: item.distanceM,
        },
        token,
      );
    } catch (error) {
      const status = error instanceof PushError ? error.status : 0;
      if (status === 401 || status === 403) return "session";
      // 400: kayıt öğrenmeye uygun değil, bir daha gönderilmez. Diğer her hata geçicidir.
      if (status !== 400) return "offline";
    }
    const sent = JSON.stringify(item);
    writeQueue(readQueue().filter((q) => JSON.stringify(q) !== sent));
  }
  return "sent";
}

/** Geçiş kaydını kuyruğa ekler ve bekleyenlerle birlikte sessizce sunucuya yollar. */
export async function sendTravelRecord(
  tripId: string,
  record: TravelRecord,
  getToken: () => Promise<string>,
): Promise<QueueResult> {
  writeQueue([...readQueue(), { ...record, tripId }]);
  return flushTravelQueue(getToken);
}
