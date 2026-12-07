// Jiroskop destekli direksiyon: telefonun dönüş hızından gerçek direksiyon açısı.
// Telefon konsolda nasıl durursa dursun, dönüş hızı yerçekimi yönüne izdüşürülür.

/** Servis aracı (Crafter/Sprinter) aks mesafesi, metre. */
export const WHEELBASE_M = 3.66;
/** Direksiyon simidi / tekerlek açı oranı. */
export const STEERING_RATIO = 17;
/** Tam kilit: 1,5 tur her iki yöne. */
export const MAX_WHEEL_DEG = 540;
/** Bu hızın altında açı hesaplanmaz, son açı korunur (m/s). */
export const MIN_SPEED_MS = 1;

/** Dikey eksen etrafındaki dönüş hızı (deg/s, + sola/saat yönü tersi). */
export function yawRate(
  rot: { alpha: number; beta: number; gamma: number },
  gravity: { x: number; y: number; z: number },
): number {
  const g = Math.hypot(gravity.x, gravity.y, gravity.z);
  if (g < 5) return 0;
  // rotationRate: beta=x, gamma=y, alpha=z ekseni.
  return (rot.beta * gravity.x + rot.gamma * gravity.y + rot.alpha * gravity.z) / g;
}

/** Dönüş hızı + araç hızı → direksiyon simidi açısı (+ sağa). */
export function wheelAngleFromYaw(yawDegPerS: number, speedMs: number): number | null {
  if (!Number.isFinite(speedMs) || speedMs < MIN_SPEED_MS) return null;
  const curvature = (-yawDegPerS * Math.PI) / 180 / speedMs; // 1/m, + sağa
  const roadWheel = (Math.atan(WHEELBASE_M * curvature) * 180) / Math.PI;
  const wheel = roadWheel * STEERING_RATIO;
  return Math.max(-MAX_WHEEL_DEG, Math.min(MAX_WHEEL_DEG, wheel)) + 0;
}

/** iOS izin ister; düğmeye basınca çağrılmalı. */
export async function requestMotionPermission(): Promise<boolean> {
  const DM = (globalThis as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } })
    .DeviceMotionEvent;
  if (!DM) return false;
  if (typeof DM.requestPermission !== "function") return true;
  try {
    return (await DM.requestPermission()) === "granted";
  } catch {
    return false;
  }
}
