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
export function nightlyAllowed(now: Date): boolean {
  const local = new Date(now.getTime() + 3 * 3600000);
  return local.getUTCHours() === 22 && ![5, 6].includes(local.getUTCDay());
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
