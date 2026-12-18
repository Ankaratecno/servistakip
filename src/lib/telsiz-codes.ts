// Telsiz çağrı kodları: 0600 genel servis, 0601 kaptanla özel hat, 0602–0650 yolcular.
export const DRIVER_CODE = "0600";
/** Yolcunun yalnız şoföre konuştuğu hat; hiçbir yolcuya verilmez. */
export const DRIVER_PRIVATE_CODE = "0601";
export const DRIVER_CALL_NAME = "Kaptan";
export const CODE_MIN = 602;
export const CODE_MAX = 650;

export type Attendance = "coming" | "skip";

/** Şoförün yayınladığı canlı kadro satırı. */
export interface RosterEntry {
  peerId: string;
  code: string;
  name: string | null;
  stopName: string | null;
  attendance: Attendance | null;
}

export interface RosterPayload {
  type: "roster";
  /** Bu paketi alan yolcuya verilen kod. */
  you: string | null;
  entries: RosterEntry[];
  /** Şoförün sürümü 0601 kaptan özel hattını tanıyor; yoksa yolcuda bu hat kapalı kalır. */
  privateLine?: boolean;
  ts: number;
}

/** Hatta şu an kim konuşuyor; kimse konuşmuyorsa speaker null. */
export interface TelsizStatePayload {
  type: "telsiz-state";
  speaker: { code: string; label: string } | null;
  ts: number;
}

/** İki yolcu arası özel aramanın işaretleşmesi şoför üzerinden aktarılır. */
export interface TelsizRelayPayload {
  type: "telsiz-relay";
  to: string;
  status: "ready" | "busy" | "end";
}

export const ALL_CODES: string[] = Array.from({ length: CODE_MAX - CODE_MIN + 1 }, (_, i) =>
  String(CODE_MIN + i).padStart(4, "0"),
);

/** Yalnızca 0602–0650 arası geçerli yolcu kodunu döndürür. */
export function normalizeCode(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}$/.test(value)) return null;
  const n = Number(value);
  return n >= CODE_MIN && n <= CODE_MAX ? value : null;
}

/** İstenen kod boşsa onu, doluysa ya da istenmediyse en küçük boş kodu verir. */
export function assignCode(requested: unknown, taken: Iterable<string>): string | null {
  const used = new Set(taken);
  const wanted = normalizeCode(requested);
  if (wanted && !used.has(wanted)) return wanted;
  return ALL_CODES.find((code) => !used.has(code)) ?? null;
}

/** "0658 · Yaren Azra" — ad yoksa durak adı, o da yoksa yalnızca kod. */
export function callLabel(entry: {
  code: string;
  name?: string | null;
  stopName?: string | null;
}): string {
  const who = entry.name?.trim() || entry.stopName?.trim();
  return who ? `${entry.code} · ${who}` : entry.code;
}
