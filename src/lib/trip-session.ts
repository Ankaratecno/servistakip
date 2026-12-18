// Sefer kimliği ve şoförün o günkü planı (başlangıç durağı, atlanan duraklar).
// Sayfa yenilense ya da bağlantı kopup yeniden kurulsa da aynı sefer sürer;
// yalnızca şoför seferi bitirince ya da gün değişince yeni sefer başlar.
import { turkeyDate } from "../../deployment/servistakip-push/rules";

const TRIP_KEY = "servistakip-trip";

export interface TripSession {
  id: string;
  /** Türkiye saatiyle seferin günü (YYYY-MM-DD). */
  day: string;
  startStopId: string;
  skipped: string[];
}

/** Kayıtlı sefer bugüne aitse döner; dünkü ya da bozuk kayıt yok sayılır. */
export function parseTrip(raw: string | null, now: Date): TripSession | null {
  if (!raw) return null;
  try {
    const saved: unknown = JSON.parse(raw);
    if (typeof saved !== "object" || saved === null) return null;
    const record = saved as Record<string, unknown>;
    const id = record["id"];
    const start = record["startStopId"];
    const skipped = record["skipped"];
    if (typeof id !== "string" || !id || record["day"] !== turkeyDate(now)) return null;
    return {
      id,
      day: turkeyDate(now),
      startStopId: typeof start === "string" ? start : "",
      skipped: Array.isArray(skipped)
        ? skipped.filter((s): s is string => typeof s === "string")
        : [],
    };
  } catch {
    return null;
  }
}

/** Bugünün seferi varsa onu, yoksa verilen kimlikle yeni bir seferi döndürür. */
export function resumeOrCreateTrip(raw: string | null, now: Date, newId: string): TripSession {
  return parseTrip(raw, now) ?? { id: newId, day: turkeyDate(now), startStopId: "", skipped: [] };
}

function write(trip: TripSession) {
  try {
    localStorage.setItem(TRIP_KEY, JSON.stringify(trip));
  } catch {
    /* depolama kapalıysa sefer yalnızca bu oturumda tutulur */
  }
}

function readRaw(): string | null {
  try {
    return localStorage.getItem(TRIP_KEY);
  } catch {
    return null;
  }
}

/** Bitirilmemiş bugünkü sefer; yoksa null. */
export function readTrip(now: Date = new Date()): TripSession | null {
  return parseTrip(readRaw(), now);
}

/** Sefer başlarken çağrılır: bugünkü sefer sürüyorsa aynı kimlikle devam eder. */
export function beginTrip(
  plan: { startStopId: string; skipped: Iterable<string> },
  now: Date = new Date(),
): TripSession {
  const existing = parseTrip(readRaw(), now);
  if (existing) return existing;
  const trip: TripSession = {
    ...resumeOrCreateTrip(null, now, crypto.randomUUID()),
    startStopId: plan.startStopId,
    skipped: [...plan.skipped],
  };
  write(trip);
  return trip;
}

/** Şoförün seçtiği başlangıç ve atladığı duraklar seferle birlikte saklanır. */
export function saveTripPlan(
  startStopId: string,
  skipped: Iterable<string>,
  now: Date = new Date(),
) {
  const trip = readTrip(now);
  if (!trip) return;
  write({ ...trip, startStopId, skipped: [...skipped] });
}

/** Şoför seferi bitirdi: kimlik ve plan silinir. */
export function endTrip() {
  try {
    localStorage.removeItem(TRIP_KEY);
  } catch {
    /* ignore */
  }
}
