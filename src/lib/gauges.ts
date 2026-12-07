/** Sürücü gözü göstergeleri: hızdan tahmini vites ve motor devri (manuel 6 ileri + geri). */
/** Crafter vites geçiş hızları (şoförün alışkanlığı): 1→18, 2→38, 3→58, 4→90, 5→105 km/s. */
const GEAR_TOP_KMH = [0, 18, 38, 58, 90, 105, Infinity] as const;
/** Vites başında / sonunda devir: düz yolda 2000–2500 arasında vites atılır. */
const SHIFT_LOW_RPM = 1300;
const SHIFT_HIGH_RPM = 2400;
export const IDLE_RPM = 800;
export const MAX_RPM = 4500;
/** Geri vites yalnızca bu hızın altında ve hareket yönü burnun tersine dönmüşse sayılır. */
export const REVERSE_MAX_KMH = 15;
export const REVERSE_ANGLE_DEG = 150;

export function gearFor(speedKmh: number | null | undefined, reversing = false): string {
  if (speedKmh == null || !Number.isFinite(speedKmh) || speedKmh < 2) return "N";
  if (reversing) return "R";
  for (let g = 1; g <= 6; g++) if (speedKmh < (GEAR_TOP_KMH[g] ?? Infinity)) return String(g);
  return "6";
}

/** Hareket yönü aracın burnunun (son ileri gidiş yönü) tersiyse ve yavaşsa geri gidiyordur. */
export function isReversing(
  noseHeading: number | null,
  moveHeading: number | null,
  speedKmh: number | null | undefined,
): boolean {
  if (noseHeading == null || moveHeading == null || speedKmh == null) return false;
  if (speedKmh < 2 || speedKmh > REVERSE_MAX_KMH) return false;
  const d = Math.abs(((((moveHeading - noseHeading) % 360) + 540) % 360) - 180);
  return d >= REVERSE_ANGLE_DEG;
}

export function rpmFor(speedKmh: number | null | undefined, reversing = false): number {
  const gear = gearFor(speedKmh, reversing);
  if (gear === "N" || speedKmh == null) return IDLE_RPM;
  if (gear === "R") return Math.round(1200 + Math.min(1, speedKmh / REVERSE_MAX_KMH) * 1400);
  const g = Number(gear);
  const low = GEAR_TOP_KMH[g - 1] ?? 0;
  const high = g === 6 ? 160 : (GEAR_TOP_KMH[g] ?? 160);
  const t = Math.min(1, Math.max(0, (speedKmh - low) / (high - low)));
  const top = g === 6 ? MAX_RPM - 500 : SHIFT_HIGH_RPM;
  return Math.round(SHIFT_LOW_RPM + t * (top - SHIFT_LOW_RPM));
}
