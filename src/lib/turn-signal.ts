// Haritadaki aracın sinyal lambaları: durakta dörtlü, dönüşten önce sağ/sol sinyal.

import { haversineM } from "@/lib/routing";
import { bearingDeg, type LatLng } from "@/lib/route-progress";

export type TurnSide = "left" | "right";
export type Signal = TurnSide | "hazard" | null;

/** Araç bir durağa bu kadar yaklaşınca dörtlüler yanar (metre). */
export const HAZARD_RADIUS_M = 30;
/** Güzergâh bu açıdan fazla kıvrılıyorsa dönüş sayılır (derece). */
export const TURN_ANGLE_DEG = 28;
/** Dönüş bu kadar ileride aranır (metre). */
export const TURN_LOOKAHEAD_M = 80;
/** Güzergâh yokken: iki konum arasındaki yön farkı bunu aşarsa sinyal yanar. */
export const HEADING_TURN_DEG = 15;

/** from yönünden to yönüne işaretli fark: + sağa, − sola (−180…180). */
export function signedAngle(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

const point = (p: [number, number]): LatLng => ({ lat: p[0], lng: p[1] });

/**
 * Araçtan başlayan (geçilen kısmı kırpılmış) güzergâhta yaklaşan dönüşün yönü.
 * Araç güzergâhın başından uzaktaysa (yoldan sapma) dönüş bildirilmez.
 */
export function upcomingTurn(
  path: [number, number][] | null | undefined,
  pos: LatLng,
): TurnSide | null {
  if (!path || path.length < 3) return null;
  const start = path[0];
  if (!start || haversineM(pos, point(start)) > 40) return null;

  let nowBearing: number | null = null;
  let travelled = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    if (!a || !b) return null;
    const length = haversineM(point(a), point(b));
    if (length < 3) {
      travelled += length;
      continue;
    }
    if (travelled > TURN_LOOKAHEAD_M) return null;
    const bearing = bearingDeg(point(a), point(b));
    if (nowBearing === null) nowBearing = bearing;
    const diff = signedAngle(nowBearing, bearing);
    if (Math.abs(diff) >= TURN_ANGLE_DEG) return diff > 0 ? "right" : "left";
    travelled += length;
  }
  return null;
}

export interface SignalInput {
  /** Araç bir durağın yakınında mı? */
  nearStop: boolean;
  moving: boolean;
  /** Güzergâha göre yaklaşan dönüş. */
  routeTurn: TurnSide | null;
  /** Son iki konum arasındaki yön değişimi (derece, + sağa); bilinmiyorsa null. */
  headingDelta: number | null;
}

/** Durakta dörtlü; yolda güzergâhtaki dönüşe, o yoksa direksiyon yönüne göre sinyal. */
export function pickSignal({ nearStop, moving, routeTurn, headingDelta }: SignalInput): Signal {
  if (nearStop) return "hazard";
  if (!moving) return null;
  if (routeTurn) return routeTurn;
  if (headingDelta !== null && Math.abs(headingDelta) >= HEADING_TURN_DEG) {
    return headingDelta > 0 ? "right" : "left";
  }
  return null;
}

/** Direksiyonun en fazla döndüğü açı (derece). */
export const MAX_STEER_DEG = 20;

/**
 * Kokpitteki direksiyon açısı: yoldaki kıvrılmaya göre (+ sağa, − sola).
 * Yön değişimi yoksa yaklaşan dönüşe doğru hafifçe hazırlanır; dururken düz.
 */
export function steerAngle(
  headingDelta: number | null,
  routeTurn: TurnSide | null,
  moving: boolean,
): number {
  if (!moving) return 0;
  const fromHeading = headingDelta === null ? 0 : headingDelta * 1.5;
  const lean = routeTurn === "right" ? 6 : routeTurn === "left" ? -6 : 0;
  const raw = Math.abs(fromHeading) >= 2 ? fromHeading : lean;
  return Math.max(-MAX_STEER_DEG, Math.min(MAX_STEER_DEG, Math.round(raw)));
}
