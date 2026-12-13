// Durak yönetimi - localStorage tabanlı (admin panelinden düzenlenir)
export type StopKind = "stop" | "waypoint";

export interface Stop {
  id: string;
  name: string;
  lat: number;
  lng: number;
  order: number;
  // "stop" = yolcunun seçebileceği gerçek durak
  // "waypoint" = sadece rotayı şekillendiren ara nokta (yolcuya gösterilmez)
  kind: StopKind;
  // false = güzergâhta kullanılmaz (admin panelinde tiki kaldırılmış)
  active: boolean;
  // ROTA noktası için: bu durakların hepsi atlanırsa nokta da otomatik düşer
  linkedTo?: string[];
}

const KEY = "acrob-stops-v22";
const LEGACY_KEY = "acrob-stops-v21";

// Sabit güzergâh — duraklar + ELOKTROLAND fabrika, aradaki ROTA noktaları OSRM'in
// yol takibi için ipucu görevi görür. `linkedTo` olan ROTA noktaları, bağlı
// oldukları durakların HEPSİ o gün atlanınca güzergâhtan otomatik düşer.
type Seed = Omit<Stop, "order" | "active"> & { active?: boolean };
const SEED: Seed[] = [
  { id: "baslangic", name: "30 Ağustos", lat: 39.941902, lng: 32.65765, kind: "stop" },
  { id: "r-30-agustos", name: "ROTA", lat: 39.943943, lng: 32.658713, kind: "waypoint" },
  { id: "r-baslangic", name: "ROTA", lat: 39.944461, lng: 32.662062, kind: "waypoint" },
  { id: "r1", name: "ROTA", lat: 39.9485, lng: 32.6681, kind: "waypoint" },
  { id: "r2", name: "ROTA", lat: 39.9643, lng: 32.6355, kind: "waypoint", active: false },
  { id: "r3", name: "ROTA", lat: 39.96957, lng: 32.61275, kind: "waypoint", active: false },
  { id: "r4", name: "ROTA", lat: 39.981263, lng: 32.571191, kind: "waypoint", active: false },
  { id: "r5", name: "ROTA", lat: 39.958, lng: 32.6214, kind: "waypoint", linkedTo: ["pazar-sokak"] },
  { id: "r6", name: "ROTA", lat: 39.9611, lng: 32.6035, kind: "waypoint", linkedTo: ["pazar-sokak"] },
  { id: "pazar-sokak", name: "Pazar Sokak", lat: 39.9651, lng: 32.5972, kind: "stop" },
  { id: "r8", name: "ROTA", lat: 39.9729, lng: 32.5968, kind: "waypoint", linkedTo: ["pazar-sokak"] },
  { id: "r-pazar-exit", name: "ROTA", lat: 39.9733, lng: 32.5936, kind: "waypoint", linkedTo: ["pazar-sokak"] },
  { id: "414-cadde", name: "414. Cadde", lat: 39.99583, lng: 32.57631, kind: "stop" },
  {
    id: "r10",
    name: "ROTA",
    lat: 39.9955,
    lng: 32.5803,
    kind: "waypoint",
    linkedTo: ["414-cadde"],
  },
  {
    id: "r11",
    name: "ROTA",
    lat: 39.996389,
    lng: 32.585908,
    kind: "waypoint",
    linkedTo: ["414-cadde"],
  },
  {
    id: "r12",
    name: "ROTA",
    lat: 39.9946,
    lng: 32.5881,
    kind: "waypoint",
    linkedTo: ["414-cadde"],
  },
  {
    id: "r13",
    name: "ROTA",
    lat: 39.9969,
    lng: 32.6024,
    kind: "waypoint",
    linkedTo: ["414-cadde"],
  },
  { id: "lozan", name: "Lozan Barışı Caddesi", lat: 39.9887, lng: 32.6046, kind: "stop" },
  { id: "bozhoyuk", name: "Bozhöyük Caddesi", lat: 39.9982, lng: 32.6217, kind: "stop" },
  {
    id: "r16",
    name: "ROTA",
    lat: 39.992864,
    lng: 32.622163,
    kind: "waypoint",
    linkedTo: ["bozhoyuk"],
  },
  { id: "tbmm", name: "1. TBMM Caddesi", lat: 39.9907, lng: 32.6395, kind: "stop" },
  {
    id: "r18",
    name: "ROTA",
    lat: 39.985991,
    lng: 32.645096,
    kind: "waypoint",
    linkedTo: ["tbmm", "selcuklular"],
  },
  { id: "selcuklular", name: "Selçuklular Caddesi", lat: 39.981285, lng: 32.64852, kind: "stop" },
  { id: "ahi-mesud", name: "Ahi Mesud Bulvarı", lat: 39.9396, lng: 32.624, kind: "stop" },
  {
    id: "dumlupinar-1",
    name: "Dumlupınar Bulvarı-1",
    lat: 39.867778,
    lng: 32.640146,
    kind: "stop",
  },
  {
    id: "dumlupinar-2",
    name: "Dumlupınar Bulvarı-2",
    lat: 39.870005,
    lng: 32.642608,
    kind: "stop",
  },
  { id: "tulumtas", name: "Tulumtaş Petrol", lat: 39.775938, lng: 32.672799, kind: "stop" },
  { id: "25-saat-firin", name: "25 SAAT FIRIN", lat: 39.801592, lng: 32.804863, kind: "stop" },
  { id: "eloktroland", name: "ELOKTROLAND", lat: 39.741392, lng: 32.809128, kind: "stop" },
];

const DEFAULT_STOPS: Stop[] = SEED.map((s, i) => ({
  ...s,
  order: i + 1,
  active: s.active ?? true,
}));

/**
 * Bugünkü güzergâh: başlangıçtan itibaren, atlanan duraklar ve bağlı oldukları
 * durakların hepsi atlanmış ROTA noktaları çıkarılır.
 */
export function resolveRoute(all: Stop[], startId: string, skipped: Set<string>): Stop[] {
  const startIdx = all.findIndex((s) => s.id === startId);
  const from = startIdx >= 0 ? all.slice(startIdx) : all;
  const present = new Set(from.map((s) => s.id));
  const off = (id: string) => skipped.has(id) || !present.has(id);
  // 5–7 numaralı pasif noktalar yalnız Pazar deturu atlanıp 414'e gidilirken kullanılır.
  const bypass = off("pazar-sokak") && !off("414-cadde");
  const bypassIds = new Set(["r2", "r3", "r4"]);
  return from
    .filter((s) => bypass && bypassIds.has(s.id) ? true : !skipped.has(s.id))
    .filter((s) => !(s.linkedTo && s.linkedTo.length > 0 && s.linkedTo.every(off)))
    .map((s, i) => ({ ...s, order: i + 1 }));
}

export function getStops(): Stop[] {
  if (typeof window === "undefined") return DEFAULT_STOPS;
  try {
    const current = localStorage.getItem(KEY);
    const raw = current ?? localStorage.getItem(LEGACY_KEY);
    if (!raw) return DEFAULT_STOPS;
    const parsed = (JSON.parse(raw) as Stop[]).sort((a, b) => a.order - b.order);
    // Eski kayıtlarda kind/active yoksa varsayılanları uygula
    const updated = parsed.map((s) => {
      if (!current && ["r5", "r6", "r8", "r-pazar-exit"].includes(s.id)) {
        const seed = DEFAULT_STOPS.find((point) => point.id === s.id);
        return {
          ...s,
          linkedTo: ["pazar-sokak"],
          ...(s.id === "r8" && seed ? { lat: seed.lat, lng: seed.lng } : {}),
        };
      }
      return s;
    });
    // Mevcut durak düzenlemelerini kaybetmeden yeni noktayı Pazar çıkışına ekle.
    if (!current && !updated.some((s) => s.id === "r-pazar-exit")) {
      const idx = updated.findIndex((s) => s.id === "r8");
      const exit = DEFAULT_STOPS.find((s) => s.id === "r-pazar-exit");
      if (idx >= 0 && exit) updated.splice(idx + 1, 0, exit);
    }
    const result = updated
      .map((s) => ({
        ...s,
        kind: (s.kind ?? "stop") as StopKind,
        active: s.active !== false,
      }))
      .map((s, i) => ({ ...s, order: i + 1 }));
    if (!current) localStorage.setItem(KEY, JSON.stringify(result));
    return result;
  } catch {
    return DEFAULT_STOPS;
  }
}

/** Güzergâhta gerçekten kullanılan (tikli) noktalar. */
export function getActiveStops(): Stop[] {
  return getStops().filter((s) => s.active);
}

export function saveStops(stops: Stop[]) {
  localStorage.setItem(KEY, JSON.stringify(stops));
}

export function addStop(
  stop: Omit<Stop, "id" | "order" | "kind" | "active"> & { kind?: StopKind },
): Stop[] {
  const stops = getStops();
  const newStop: Stop = {
    ...stop,
    id: `s${Date.now()}`,
    order: stops.length + 1,
    kind: stop.kind ?? "stop",
    active: true,
  };
  const updated = [...stops, newStop];
  saveStops(updated);
  return updated;
}

export function deleteStop(id: string): Stop[] {
  const stops = getStops().filter((s) => s.id !== id);
  const reordered = stops.map((s, i) => ({ ...s, order: i + 1 }));
  saveStops(reordered);
  return reordered;
}

export function moveStop(id: string, direction: "up" | "down"): Stop[] {
  const stops = getStops();
  const idx = stops.findIndex((s) => s.id === id);
  if (idx === -1) return stops;
  const swap = direction === "up" ? idx - 1 : idx + 1;
  if (swap < 0 || swap >= stops.length) return stops;
  const a = stops[idx];
  const b = stops[swap];
  if (!a || !b) return stops;
  stops[idx] = b;
  stops[swap] = a;
  const reordered = stops.map((s, i) => ({ ...s, order: i + 1 }));
  saveStops(reordered);
  return reordered;
}

export function toggleStopKind(id: string): Stop[] {
  const stops: Stop[] = getStops().map((s) =>
    s.id === id ? { ...s, kind: (s.kind === "stop" ? "waypoint" : "stop") as StopKind } : s,
  );
  saveStops(stops);
  return stops;
}

/** Noktayı güzergâha dahil et / güzergâhtan çıkar (admin panelindeki kare kutu). */
export function toggleStopActive(id: string): Stop[] {
  const stops: Stop[] = getStops().map((s) => (s.id === id ? { ...s, active: !s.active } : s));
  saveStops(stops);
  return stops;
}

/** Durak adını ve/veya konumunu güncelle (admin panelindeki düzenleme). */
export function updateStop(
  id: string,
  patch: { name?: string; lat?: number; lng?: number },
): Stop[] {
  const stops: Stop[] = getStops().map((s) =>
    s.id === id
      ? {
          ...s,
          name: patch.name !== undefined ? patch.name : s.name,
          lat: patch.lat !== undefined ? patch.lat : s.lat,
          lng: patch.lng !== undefined ? patch.lng : s.lng,
        }
      : s,
  );
  saveStops(stops);
  return stops;
}
