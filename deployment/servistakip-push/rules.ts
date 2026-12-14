export const APPROACH_SECONDS = 300;
export function turkeyDate(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function tomorrowTurkey(now: Date): string {
  return turkeyDate(new Date(now.getTime() + 86400000));
}
export type RidePeriod = "morning" | "evening";
/** Türkiye saatiyle saat ve haftanın günü (0 = pazar). */
function turkeyClock(now: Date) {
  const local = new Date(now.getTime() + 3 * 3600000);
  return { hour: local.getUTCHours(), day: local.getUTCDay() };
}
/**
 * Hatırlatma saatleri: sabah servisi için pazar–perşembe gecesi 22:00,
 * akşam servisi için pazartesi–cuma 17:00.
 */
export function reminderAllowed(now: Date, period: RidePeriod): boolean {
  const { hour, day } = turkeyClock(now);
  return period === "evening"
    ? hour === 17 && day >= 1 && day <= 5
    : hour === 22 && ![5, 6].includes(day);
}
export function nightlyAllowed(now: Date): boolean {
  return reminderAllowed(now, "morning");
}
/**
 * Yoklama cevabı hangi servise sayılır: hafta içi öğlene kadar o sabahın,
 * 12:00–19:00 arası o akşamın, sonrası ve hafta sonu sıradaki iş gününün sabah servisine.
 */
export function attendanceTarget(now: Date): { rideDate: string; period: RidePeriod } {
  const { hour, day } = turkeyClock(now);
  const weekday = day >= 1 && day <= 5;
  if (weekday && hour < 12) return { rideDate: turkeyDate(now), period: "morning" };
  if (weekday && hour < 19) return { rideDate: turkeyDate(now), period: "evening" };
  // Cuma akşamı ve cumartesi pazartesiye, diğer günler ertesi sabaha gider.
  const ahead = day === 5 ? 3 : day === 6 ? 2 : 1;
  return { rideDate: turkeyDate(new Date(now.getTime() + ahead * 86400000)), period: "morning" };
}
export function approachEligible(seconds: number): boolean {
  return Number.isFinite(seconds) && seconds > 0 && seconds <= APPROACH_SECONDS;
}
export function safePushUrl(value: string, scope: string): string {
  try {
    const base = new URL(scope);
    const url = new URL(value, base);
    return url.origin === base.origin && url.pathname.startsWith(base.pathname)
      ? url.href
      : base.href;
  } catch {
    return scope;
  }
}

export function departureBody(stopName: string, seconds: number): string {
  return `Servis hareket etti. ${stopName} durağınıza yaklaşık ${Math.max(1, Math.ceil(seconds / 60))} dakika kaldı.`;
}

/** Durak arası ortalama hız (km/s), bir ondalık. */
export function travelAvgKmh(seconds: number, distanceM: number): number {
  if (!(seconds > 0)) return 0;
  return Math.round((distanceM / seconds) * 3.6 * 10) / 10;
}
/**
 * Öğrenmeye alınacak durak geçişi: 20 sn – 2 saat, en az 50 m ve 130 km/s altı.
 * GPS sıçraması ya da saatlerce park gibi kayıtlar ortalamayı bozmasın.
 */
export function travelPlausible(seconds: number, distanceM: number): boolean {
  return (
    Number.isFinite(seconds) &&
    Number.isFinite(distanceM) &&
    seconds >= 20 &&
    seconds <= 7200 &&
    distanceM >= 50 &&
    distanceM <= 200000 &&
    travelAvgKmh(seconds, distanceM) <= 130
  );
}
