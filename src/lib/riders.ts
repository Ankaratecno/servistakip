// Yolcu varlık bildirimi: hangi yolcu hangi duraktan takip ediyor.
// Şoför panelindeki "SERVİSTE" listesi ve telsiz kadrosu bu paketlerle beslenir.
import { assignCode, type Attendance, type RosterEntry } from "@/lib/telsiz-codes";

export interface PresencePayload {
  type: "presence";
  stopId: string | null;
  stopName: string | null;
  /** Yolcunun Durak & Bilgi ekranında yazdığı ad (isteğe bağlı). */
  name?: string | null;
  /** Yolcunun istediği telsiz kodu; yoksa şoför boş bir kod verir. */
  code?: string | null;
  /** Haritadaki "Servisteyim / Gelmeyeceğim" cevabı. */
  attendance?: Attendance | null;
  ts: number;
}

export interface Rider {
  peerId: string;
  stopId: string | null;
  stopName: string | null;
  name: string | null;
  code: string | null;
  attendance: Attendance | null;
  ts: number;
}

export interface RiderGroup {
  stopId: string;
  stopName: string;
  count: number;
}

const clean = (value: unknown, max: number): string | null => {
  if (typeof value !== "string") return null;
  const text = value.trim().slice(0, max);
  return text || null;
};

/**
 * Yolcunun bildirimini listeye işler. Yolcu kod istemediyse eski kodu korunur;
 * istediği kod başkasındaysa en küçük boş kod verilir.
 */
export function upsertRider(
  prev: Rider[],
  peerId: string,
  presence: PresencePayload,
  now: number,
): Rider[] {
  const old = prev.find((r) => r.peerId === peerId);
  const others = prev.filter((r) => r.peerId !== peerId);
  const taken = others.flatMap((r) => (r.code ? [r.code] : []));
  const attendance =
    presence.attendance === "coming" || presence.attendance === "skip" ? presence.attendance : null;
  return [
    ...others,
    {
      peerId,
      stopId: clean(presence.stopId, 80),
      stopName: clean(presence.stopName, 80),
      name: clean(presence.name, 24),
      code: assignCode(presence.code ?? old?.code ?? null, taken),
      attendance,
      ts: now,
    },
  ];
}

/** Yolculara yayınlanan kadro: yalnızca kodu olanlar, kod sırasıyla. */
export function toRoster(riders: Rider[]): RosterEntry[] {
  return riders
    .flatMap((r) =>
      r.code
        ? [
            {
              peerId: r.peerId,
              code: r.code,
              name: r.name,
              stopName: r.stopName,
              attendance: r.attendance,
            },
          ]
        : [],
    )
    .sort((a, b) => a.code.localeCompare(b.code));
}

/** Yoklama cevabı yeni değişen yolcular (şoföre anlık haber için). */
export function attendanceChanges(prev: Rider[], next: Rider[]): Rider[] {
  return next.filter((r) => {
    if (!r.attendance) return false;
    return prev.find((p) => p.peerId === r.peerId)?.attendance !== r.attendance;
  });
}

/** Durak sırasına göre gruplanmış takipçi listesi. */
export function groupRiders(riders: Rider[], order: string[]): RiderGroup[] {
  const map = new Map<string, RiderGroup>();
  for (const r of riders) {
    const key = r.stopId ?? "?";
    const name = r.stopName ?? "DURAK SEÇİLMEDİ";
    const g = map.get(key);
    if (g) g.count += 1;
    else map.set(key, { stopId: key, stopName: name, count: 1 });
  }
  const idx = (id: string) => {
    const i = order.indexOf(id);
    return i === -1 ? 9999 : i;
  };
  return Array.from(map.values()).sort((a, b) => idx(a.stopId) - idx(b.stopId));
}
