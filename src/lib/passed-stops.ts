// 14. madde: Geçilen durak / rota temizliği.
// "Tam ulaşınca" mantığı: GPS'te matematiksel 0 metre mümkün değildir (en iyi
// cihazda bile 5-15 m sapma var). Bunun yerine iki aşamalı, çok daha stabil bir
// yöntem kullanılır:
//   1) VARIŞ  : araç durağın hassas yarıçapına (GPS doğruluğuna göre 15-35 m)
//               girer -> durak "ulaşıldı" sayılır.
//   2) GEÇİLDİ: araç o yarıçaptan çıkıp uzaklaşmaya başlar -> durak ve ona ait
//               rota parçası haritadan silinir.
// Böylece 100 m'lik erken silme de, hiç tetiklenmeyen 0 m şartı da yaşanmaz.

import { useEffect, useRef, useState } from "react";
import type { Stop } from "@/lib/stops";

export interface LatLng {
  lat: number;
  lng: number;
}

/** Hassas varış yarıçapı — GPS doğruluğuna göre 15-35 m arası. */
export function arriveRadiusM(accuracyM?: number | null): number {
  const acc = accuracyM != null && isFinite(accuracyM) ? accuracyM : 20;
  return Math.min(35, Math.max(15, acc));
}

/** Varış yarıçapından bu kadar uzaklaşınca "geçildi" kesinleşir. */
export const DEPART_MARGIN_M = 25;

export function distanceM(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const la1 = (a.lat * Math.PI) / 180;
  const la2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface PassState {
  /** Yarıçapa girilmiş (tam ulaşılmış) durak id'leri */
  arrived: Set<string>;
  /** Ulaşılıp uzaklaşılmış = geçilmiş durak id'leri */
  passed: Set<string>;
  /** ROTA noktalarına bugüne kadarki en yakın geçiş mesafesi (m). */
  closest: Map<string, number>;
  /** Sıradaki durağa uğramadan uzaklaşma takibi. */
  away: { key: string; minM: number; nextAtMinM: number } | null;
}

export const initialPassState = (): PassState => ({
  arrived: new Set<string>(),
  passed: new Set<string>(),
  closest: new Map<string, number>(),
  away: null,
});

/**
 * Bir durak için mesafeyi işler. Durak yeni "geçildi" olduysa true döner.
 */
export function ingestStopPass(
  state: PassState,
  stopId: string,
  distance: number,
  accuracyM?: number | null,
): boolean {
  if (state.passed.has(stopId)) return false;
  const radius = arriveRadiusM(accuracyM);
  if (distance <= radius) {
    state.arrived.add(stopId);
    return false;
  }
  if (state.arrived.has(stopId) && distance > radius + DEPART_MARGIN_M) {
    state.arrived.delete(stopId);
    state.passed.add(stopId);
    return true;
  }
  return false;
}

// ---------- Tek yönlü ilerleme ----------
// Araç ilerledikçe geride kalan durak ve ROTA noktaları "geçildi" sayılır ve bir
// daha rota ya da süre hesabına girmez. Şoför listeden çıkarmayı unuttuğu bir
// durağa uğramadan devam ederse o durak da butona basılmadan kendiliğinden düşer.

/** ROTA noktası bu mesafeden geçilince görevini tamamlamış sayılır. */
export const WAYPOINT_REACH_M = 60;
const WAYPOINT_TOUCH_M = 35;
const WAYPOINT_LEAVE_M = 10;
/** İlk durakta kalkış: bu hızın üstü ya da 2. noktaya doğru bu kadar ilerleme gerekir. */
export const FIRST_STOP_SPEED_KMH = 10;
export const FIRST_STOP_ADVANCE_M = 50;
/** Git-gel yapılan sokaklarda: bekleyen durak bu kadar yakındayken ROTA noktası onu düşüremez. */
export const NEAR_STOP_GUARD_M = 400;
/** Uğranmayan durak: en yakın geçişten bu kadar uzaklaşıp sonraki durağa bu kadar yaklaşınca düşer. */
export const BYPASS_AWAY_M = 500;
export const BYPASS_MIN_M = 600;
/** Tek seferde kendiliğinden atlanabilecek en fazla durak (sefer başlamadan önce 1). */
export const MAX_AUTO_SKIP_STOPS = 2;

export interface ProgressInput {
  pos: LatLng;
  accuracyM?: number | null | undefined;
  speedKmh?: number | null | undefined;
}

const isRealStop = (p: Stop) => (p.kind ?? "stop") === "stop";

/**
 * Aracın yeni konumunu işler ve geçilen noktaları günceller. Bir şey değiştiyse true döner.
 * `points`: bugünkü güzergâh, sırasıyla (duraklar + ROTA noktaları).
 */
export function advanceProgress(state: PassState, points: Stop[], input: ProgressInput): boolean {
  const before = state.passed.size;
  const radius = arriveRadiusM(input.accuracyM);
  const dist = points.map((p) => distanceM(input.pos, { lat: p.lat, lng: p.lng }));
  const pending = (i: number) => !state.passed.has(points[i]!.id);
  const begun = before > 0;

  // 1) Duraklar: yarıçapa gir + uzaklaş. İlk durakta ayrıca gerçek kalkış aranır.
  points.forEach((p, i) => {
    if (!isRealStop(p) || !pending(i)) return;
    const d = dist[i]!;
    if (d <= radius) {
      state.arrived.add(p.id);
      return;
    }
    if (!state.arrived.has(p.id) || d <= radius + DEPART_MARGIN_M) return;
    if (i === 0 && points.length > 1) {
      const next = points[1]!;
      const fast = (input.speedKmh ?? 0) > FIRST_STOP_SPEED_KMH;
      const advanced =
        distanceM({ lat: p.lat, lng: p.lng }, { lat: next.lat, lng: next.lng }) - dist[1]! >=
        FIRST_STOP_ADVANCE_M;
      if (!fast && !advanced) return;
    }
    state.arrived.delete(p.id);
    state.passed.add(p.id);
  });

  // 2) Sıradaki duraktan önceki ROTA noktaları: yanından geçilince düşer.
  for (let i = 0; i < points.length; i++) {
    if (!pending(i)) continue;
    const p = points[i]!;
    if (isRealStop(p)) break;
    const d = dist[i]!;
    const min = Math.min(state.closest.get(p.id) ?? Infinity, d);
    state.closest.set(p.id, min);
    if (min <= WAYPOINT_REACH_M && (d <= WAYPOINT_TOUCH_M || d > min + WAYPOINT_LEAVE_M)) {
      state.passed.add(p.id);
      continue;
    }
    break;
  }

  // Bir noktadan önce bekleyen gerçek durakların indeksleri
  const pendingStopsBefore = (j: number) => {
    const out: number[] = [];
    for (let i = 0; i < j; i++) if (pending(i) && isRealStop(points[i]!)) out.push(i);
    return out;
  };
  const skipCap = begun ? MAX_AUTO_SKIP_STOPS : 1;
  const closeBefore = (j: number) => {
    for (let i = 0; i < j; i++) state.passed.add(points[i]!.id);
  };

  // 3) Daha ilerideki bir noktaya varıldıysa (ya da o nokta geçildiyse) öncekiler geride kalmıştır.
  for (let j = points.length - 1; j > 0; j--) {
    const p = points[j]!;
    const stop = isRealStop(p);
    const here = !pending(j) || (stop ? state.arrived.has(p.id) : dist[j]! <= WAYPOINT_REACH_M);
    if (!here) continue;
    const waiting = pendingStopsBefore(j);
    if (waiting.length > skipCap) continue;
    if (pending(j) && !stop) {
      // Git-gel sokak koruması: durağa giderken dönüş yolundaki nokta durağı düşüremez.
      const linked = p.linkedTo ?? [];
      const blocked = waiting.some(
        (i) => linked.includes(points[i]!.id) || dist[i]! <= NEAR_STOP_GUARD_M,
      );
      if (blocked) continue;
    }
    closeBefore(j);
    break;
  }

  // 4) Sıradaki durağa uğranmadan yola devam edildiyse (listeden çıkarılması unutulmuş durak).
  const first = points.findIndex((p, i) => pending(i) && isRealStop(p));
  const second =
    first < 0 ? -1 : points.findIndex((p, i) => i > first && pending(i) && isRealStop(p));
  if (first >= 0 && second >= 0 && state.passed.size > 0 && !state.arrived.has(points[first]!.id)) {
    const key = `${points[first]!.id}>${points[second]!.id}`;
    const d = dist[first]!;
    const dNext = dist[second]!;
    if (!state.away || state.away.key !== key || d < state.away.minM) {
      state.away = { key, minM: d, nextAtMinM: dNext };
    } else if (
      d >= Math.max(BYPASS_MIN_M, state.away.minM + BYPASS_AWAY_M) &&
      dNext <= state.away.nextAtMinM - BYPASS_AWAY_M
    ) {
      closeBefore(first + 1);
      state.away = null;
    }
  } else {
    state.away = null;
  }

  return state.passed.size !== before;
}

// ---------- Rota çizgisini yol aksına oturtma ----------

/** Noktanın a–b doğru parçası üzerindeki izdüşümü ve ona uzaklığı (m). */
function projectOnSegment(
  pos: LatLng,
  a: [number, number],
  b: [number, number],
): { point: [number, number]; d: number } {
  const kx = 111320 * Math.cos((pos.lat * Math.PI) / 180);
  const ky = 110540;
  const ax = (a[1] - pos.lng) * kx;
  const ay = (a[0] - pos.lat) * ky;
  const bx = (b[1] - pos.lng) * kx;
  const by = (b[0] - pos.lat) * ky;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len2)) : 0;
  const px = ax + t * dx;
  const py = ay + t * dy;
  return {
    point: [pos.lat + py / ky, pos.lng + (kx !== 0 ? px / kx : 0)],
    d: Math.hypot(px, py),
  };
}

/**
 * Kırpılmış çizgiyi ham GPS noktasından değil, araca en yakın yol parçasının
 * üzerindeki izdüşümden başlatır. `idx`: araca en yakın rota noktası.
 */
function snapStart(path: [number, number][], pos: LatLng, idx: number): [number, number][] {
  const here = path[idx]!;
  const prev = idx > 0 ? projectOnSegment(pos, path[idx - 1]!, here) : null;
  const next = idx < path.length - 1 ? projectOnSegment(pos, here, path[idx + 1]!) : null;
  if (next && (!prev || next.d <= prev.d)) return [next.point, ...path.slice(idx + 1)];
  if (prev) return [prev.point, ...path.slice(idx)];
  return path;
}

/**
 * Rota çizgisinin geçilen kısmını kırpar: araca en yakın rota noktası bulunur,
 * öncesi atılır ve çizgi yolun üzerindeki izdüşümden başlar. Araç rotadan
 * 80 m'den fazla uzaktaysa (yoldan sapma / hatalı fix) kırpma yapılmaz.
 */
export function trimRoutePath(
  path: [number, number][] | null | undefined,
  pos: LatLng | null | undefined,
): [number, number][] | null {
  return trimRoutePathFrom(path, pos, 0, path?.length ?? 0).path;
}

/**
 * Rota kırpmanın artımlı (incremental) hâli: her tick'te tüm diziyi taramak
 * yerine son bilinen indeksten ileri doğru dar bir pencerede arar.
 * Pencere içinde eşleşme bulunmazsa (sapma / yeni rota) kalan kısmın tamamı taranır;
 * arama hep ileriye doğrudur (tek yönlü ilerleme).
 */
export function trimRoutePathFrom(
  path: [number, number][] | null | undefined,
  pos: LatLng | null | undefined,
  hintIdx: number,
  window = 80,
): { path: [number, number][] | null; idx: number } {
  if (!path || path.length < 2) return { path: path ?? null, idx: 0 };
  if (!pos) return { path, idx: hintIdx };

  const search = (from: number, to: number) => {
    let bi = from;
    let bd = Infinity;
    for (let i = from; i <= to; i++) {
      const p = path[i]!;
      const d = distanceM(pos, { lat: p[0], lng: p[1] });
      if (d < bd) {
        bd = d;
        bi = i;
      }
    }
    return { bi, bd };
  };

  const start = Math.max(0, Math.min(hintIdx, path.length - 1));
  let { bi, bd } = search(start, Math.min(path.length - 1, start + window));
  if (bd > 80) {
    // Yalnızca ileriye bakılır: çizgi hiçbir zaman geride kalan kısma geri dönmez.
    const ahead = search(start, path.length - 1);
    bi = ahead.bi;
    bd = ahead.bd;
  }
  // Yoldan sapma: son kırpılan yer korunur, geçilen kısım geri gelmez.
  if (bd > 80) return { path: start > 0 ? path.slice(start) : path, idx: start };
  return { path: snapStart(path, pos, bi), idx: bi };
}

/**
 * Kırpılmış rotayı throttle'lı üretir (varsayılan 1.2 sn) — haritayı
 * her GPS fix'inde yeniden hesaplamaz.
 */
export function useTrimmedRoutePath(
  path: [number, number][] | null | undefined,
  pos: LatLng | null | undefined,
  throttleMs = 1200,
  /** Son geçilen noktanın konumu: sayfa yenilenince kırpma oradan devam eder. */
  anchor?: LatLng | null,
): [number, number][] | null {
  const idxRef = useRef(0);
  const lastRef = useRef(0);
  const anchorRef = useRef<LatLng | null>(anchor ?? null);
  anchorRef.current = anchor ?? null;
  const [out, setOut] = useState<[number, number][] | null>(path ?? null);

  useEffect(() => {
    idxRef.current = path ? anchorIndex(path, anchorRef.current) : 0;
    lastRef.current = 0;
  }, [path]);

  useEffect(() => {
    if (!path || path.length < 2) {
      setOut(path ?? null);
      return;
    }
    const now = Date.now();
    if (now - lastRef.current < throttleMs) return;
    lastRef.current = now;
    const res = trimRoutePathFrom(path, pos, idxRef.current);
    idxRef.current = res.idx;
    setOut(res.path);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, pos?.lat, pos?.lng, throttleMs]);

  return out;
}

/** Çizgide verilen noktaya 40 m'den yakın ilk yer; yoksa 0 (çizginin başı). */
export function anchorIndex(path: [number, number][], anchor: LatLng | null): number {
  if (!anchor) return 0;
  for (let i = 0; i < path.length; i++) {
    const p = path[i]!;
    if (distanceM(anchor, { lat: p[0], lng: p[1] }) <= 40) return i;
  }
  return 0;
}

/**
 * Duraklar + araç konumundan "geçilmiş" durak kümesini üretir.
 * Şoför ve yolcu panellerinde aynı şekilde kullanılır.
 */
const PASSED_KEY = "acrob-passed-v1";
/** Son geçilen duraktan bu kadar sonra yeni sefer sayılır; liste baştan başlar. */
export const PASSED_TTL_MS = 4 * 60 * 60 * 1000;

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

export function serializePassed(ids: string[], sig: string, now: Date): string {
  return JSON.stringify({ day: dayKey(now), at: now.getTime(), sig, ids });
}

/** Saklanan geçilmiş durakları geri yükler: aynı gün, aynı güzergâh ve aynı sefer ise. */
export function restorePassed(raw: string | null, sig: string, now: Date): string[] {
  if (!raw) return [];
  try {
    const saved: unknown = JSON.parse(raw);
    if (typeof saved !== "object" || saved === null) return [];
    const record = saved as Record<string, unknown>;
    const at = record["at"];
    const ids = record["ids"];
    if (record["day"] !== dayKey(now) || record["sig"] !== sig) return [];
    if (typeof at !== "number" || now.getTime() - at > PASSED_TTL_MS) return [];
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Şoför ekranı: geçilen noktalar sefer boyunca korunur. Güzergâh değişse (durak atlama)
 * ya da saatler geçse de silinmez; yalnızca gün değişince ya da sefer bitirilince sıfırlanır.
 */
export function restoreTripPassed(
  raw: string | null,
  known: readonly string[],
  now: Date,
): string[] {
  if (!raw) return [];
  try {
    const saved: unknown = JSON.parse(raw);
    if (typeof saved !== "object" || saved === null) return [];
    const record = saved as Record<string, unknown>;
    const ids = record["ids"];
    if (record["day"] !== dayKey(now) || !Array.isArray(ids)) return [];
    const valid = new Set(known);
    return ids.filter((id): id is string => typeof id === "string" && valid.has(id));
  } catch {
    return [];
  }
}

/** Şoför seferi bitirdi: saklanan geçilen noktalar silinir. */
export function clearStoredPassed() {
  try {
    localStorage.removeItem(PASSED_KEY);
  } catch {
    /* ignore */
  }
}

function readStoredPassed(sig: string, known: readonly string[] | null): string[] {
  try {
    const raw = localStorage.getItem(PASSED_KEY);
    return known ? restoreTripPassed(raw, known, new Date()) : restorePassed(raw, sig, new Date());
  } catch {
    return [];
  }
}

export function usePassedStops(
  stops: Stop[],
  pos: LatLng | null | undefined,
  accuracyM?: number | null,
  options?: {
    speedKmh?: number | null | undefined;
    /** Şoförün yayınladığı geçilen noktalar (yolcu ekranı sefere sonradan katılırsa). */
    external?: readonly string[] | null | undefined;
    /** Şoför ekranı: geçilenler sefer bitene ya da gün değişene kadar korunur. */
    trip?: boolean;
    /** Değişince (sefer bitirilince) ilerleme baştan başlar. */
    resetKey?: number;
  },
): Set<string> {
  const stateRef = useRef<PassState>(initialPassState());
  const [passed, setPassed] = useState<Set<string>>(new Set());
  const speedRef = useRef<number | null>(null);
  speedRef.current = options?.speedKmh ?? null;
  const external = options?.external ?? null;
  const trip = options?.trip ?? false;
  const resetKey = options?.resetKey ?? 0;
  const dayRef = useRef("");

  // Durak listesi değişirse (yeni güzergâh) sıfırla
  const sig = stops.map((s) => s.id).join(",");
  const load = () => {
    const state = initialPassState();
    // Sayfa yenilense de bugünkü seferde geçilen duraklar geri gelmez.
    if (sig)
      readStoredPassed(sig, trip ? stops.map((s) => s.id) : null).forEach((id) =>
        state.passed.add(id),
      );
    stateRef.current = state;
    dayRef.current = dayKey(new Date());
    setPassed(new Set(state.passed));
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, trip, resetKey]);

  useEffect(() => {
    // Sayfa gece boyu açık kaldıysa yeni günde ilerleme baştan başlar.
    if (dayRef.current && dayRef.current !== dayKey(new Date())) load();
    const state = stateRef.current;
    const before = state.passed.size;
    if (external) {
      const known = new Set(stops.map((s) => s.id));
      external.forEach((id) => {
        if (known.has(id)) state.passed.add(id);
      });
    }
    if (pos) {
      advanceProgress(state, stops, {
        pos,
        accuracyM,
        speedKmh: speedRef.current,
      });
    }
    if (state.passed.size === before) return;
    setPassed(new Set(state.passed));
    try {
      localStorage.setItem(PASSED_KEY, serializePassed([...state.passed], sig, new Date()));
    } catch {
      // Depolama kapalıysa geçilen duraklar yalnızca bu oturumda tutulur.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stops, pos?.lat, pos?.lng, accuracyM, external]);

  return passed;
}
