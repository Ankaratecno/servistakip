// Durak başına beklenen yolcu sayısı ve "Gelmeyeceğim" cevabına göre atlama önerisi.
import { turkeyDate } from "../../deployment/servistakip-push/rules";

/** Birden fazla yolcusu olan duraklar; listede olmayan her durak tek yolculudur. */
const FIXED_RIDERS: Record<string, number> = { selcuklular: 2, "dumlupinar-1": 2 };

/** Türkiye saatiyle haftanın günü (0 = pazar). */
function turkeyDay(now: Date): number {
  return new Date(now.getTime() + 3 * 3600000).getUTCDay();
}

/** O gün o durakta binmesi beklenen yolcu sayısı. */
export function expectedRiders(stopId: string, now: Date): number {
  if (stopId === "tulumtas") {
    const day = turkeyDay(now);
    return day === 1 || day === 3 ? 1 : 2;
  }
  return FIXED_RIDERS[stopId] ?? 1;
}

/** Sunucudaki yoklama satırı (yalnız bu dosyanın kullandığı alanlar). */
export interface AttendanceRow {
  status: string;
  stop_id?: string | null;
  ride_date?: string;
  period?: string;
}

/** Bugünün sabah servisi için "Gelmeyeceğim" diyenlerin durak başına sayısı. */
export function absentFromList(rows: AttendanceRow[], now: Date): Record<string, number> {
  const today = turkeyDate(now);
  const out: Record<string, number> = {};
  for (const row of rows) {
    if (row.status !== "skip" || !row.stop_id) continue;
    if (row.ride_date !== today || row.period !== "morning") continue;
    out[row.stop_id] = (out[row.stop_id] ?? 0) + 1;
  }
  return out;
}

/** Canlı bağlı yolculardan "Gelmeyeceğim" diyenlerin durak başına sayısı. */
export function absentFromRiders(
  riders: { stopId: string | null; attendance: string | null }[],
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const rider of riders) {
    if (rider.attendance !== "skip" || !rider.stopId) continue;
    out[rider.stopId] = (out[rider.stopId] ?? 0) + 1;
  }
  return out;
}

/**
 * Aynı yolcu hem canlı hattan hem yoklama listesinden görünebilir; iki kez
 * sayılmaması için durak başına büyük olan alınır.
 */
export function mergeAbsent(
  a: Record<string, number>,
  b: Record<string, number>,
): Record<string, number> {
  const out: Record<string, number> = { ...a };
  for (const [id, count] of Object.entries(b)) out[id] = Math.max(out[id] ?? 0, count);
  return out;
}

export interface SkipAdvice {
  stopId: string;
  expected: number;
  absent: number;
  /** Durakta hâlâ beklenen yolcu sayısı. */
  waiting: number;
  /** Yalnızca bekleyen kimse kalmadıysa durak atlanabilir. */
  canSkip: boolean;
}

export function skipAdvice(stopId: string, absent: number, now: Date): SkipAdvice {
  const expected = expectedRiders(stopId, now);
  const waiting = Math.max(0, expected - absent);
  return { stopId, expected, absent, waiting, canSkip: waiting === 0 };
}

/**
 * Şoföre gösterilecek sıradaki uyarı: güzergâh sırasıyla, daha önce
 * görülenden fazla "Gelmeyeceğim" cevabı olan ilk durak.
 */
export function nextAbsence(
  stopIds: string[],
  absent: Record<string, number>,
  handled: Record<string, number>,
  now: Date,
): SkipAdvice | null {
  for (const id of stopIds) {
    const count = absent[id] ?? 0;
    if (count > 0 && count > (handled[id] ?? 0)) return skipAdvice(id, count, now);
  }
  return null;
}

/** Uyarı kartındaki açıklama satırı. */
export function absenceText(advice: SkipAdvice): string {
  if (!advice.canSkip)
    return `${advice.absent} yolcu gelmiyor · ${advice.waiting} kişi daha bekliyor`;
  return advice.expected === 1
    ? "Bu durağın yolcusu bugün gelmiyor"
    : `Bu durağın ${advice.expected} yolcusu da gelmiyor`;
}
