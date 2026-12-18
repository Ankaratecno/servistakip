// Radyo istasyonları — servis radyosunun kimlikleri.
//
// Şimdilik üç yayına çıkış var: iki müzik istasyonu (Elektro Radyo ve
// Enterasan Radyo) ve şoförün anons için kullandığı telsiz. Her istasyonun
// kendi çalma listesi, kendi jingle etiketi ve kendi kalıcı devam notu vardır;
// listeler IndexedDB'de `station` alanıyla ayrılır (driver-library.ts).
//
// Yeni istasyon eklemek için tek yapılacak yer bu dosya: STATIONS dizisine
// bir girdi koymak, arayüz ve depolama otomatik olarak uyar.

export type StationId = "elektro" | "enterasan" | "telsiz";

export interface Station {
  id: StationId;
  /** Yayında ve şoför ekranında görünen ad. */
  name: string;
  /** Kısa etiket (sekmeler, dar alanlar). */
  short: string;
  /** Frekans/kısa çağrı gibi görünen sabit etiket. */
  callSign: string;
  /** Teker teker anonslarda kullanılan tanıtım cümlesi. */
  tagline: string;
  /** Jingle ve anonslarda görünen etiket. */
  jingleLabel: string;
  /** true ise müzik çalmaz: yalnızca bas-konuş anonsu. */
  talkOnly: boolean;
  /** Vurgu rengi (Tailwind sınıfı değil, CSS değişkeni değeri). */
  accent: string;
}

export const STATIONS: readonly Station[] = [
  {
    id: "elektro",
    name: "Elektro Radyo",
    short: "Elektro",
    callSign: "101.6",
    tagline: "Elektro Radyo, servisin en yüksek sesli istasyonu.",
    jingleLabel: "🎙 ELEKTRO RADYO",
    talkOnly: false,
    accent: "#38bdf8",
  },
  {
    id: "enterasan",
    name: "Enterasan Radyo",
    short: "Enterasan",
    callSign: "94.2",
    tagline: "Enterasan Radyo, garip ama güzel parçalar çalar.",
    jingleLabel: "🎙 ENTERASAN RADYO",
    talkOnly: false,
    accent: "#f59e0b",
  },
  {
    id: "telsiz",
    name: "Telsiz",
    short: "Telsiz",
    callSign: "PTT",
    tagline: "Telsiz hattı açıktır.",
    jingleLabel: "📻 TELSİZ",
    talkOnly: true,
    accent: "#4ade80",
  },
] as const;

/** Uygulama ilk açıldığında seçili gelen istasyon: şoförde ve yayın bilgisi gelmemiş yolcuda. */
export const OPENING_STATION: StationId = "telsiz";

/** Müzik çalan istasyonlar (telsiz hariç). */
export const MUSIC_STATIONS = STATIONS.filter((s) => !s.talkOnly);

/** Bilinen bir kimliği istasyona çevirir; tanınmazsa Elektro'ya düşer. */
export function stationOf(id: string | null | undefined): Station {
  return STATIONS.find((s) => s.id === id) ?? STATIONS[0]!;
}

/** Yayın kimliğinin kısa gösterimi: "ELEKTRO RADYO · 101.6". */
export function stationBadge(id: string | null | undefined): string {
  const s = stationOf(id);
  return `${s.name.toUpperCase()} · ${s.callSign}`;
}
