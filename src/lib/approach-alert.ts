import { sharedAudioContext } from "@/lib/audio-context";

// 9. madde + YAPILACAKLAR3 D bölümü: "Servis Geliyor" uyarısı.
// Uyarılar artık ETA (süre) tabanlı: 5 dk / 2 dk / kapıda (#33). Mesafe yalnızca
// süre bilinmiyorsa yedek olarak kullanılır. Servis uzaklaşıyorsa uyarı çıkmaz (#34).

export const NEAR_M = 500;
export const ARRIVING_M = 200;
export const DOOR_M = 80;
export const RESET_M = 800;

/** ETA eşikleri (saniye) */
export const NEAR_S = 300;
export const ARRIVING_S = 120;
export const DOOR_S = 30;

const PREF_KEY = "acrob-approach-alert";

export function isApproachAlertOn(): boolean {
  if (typeof window === "undefined") return true;
  return localStorage.getItem(PREF_KEY) !== "0";
}

export function setApproachAlertOn(on: boolean) {
  try {
    localStorage.setItem(PREF_KEY, on ? "1" : "0");
  } catch {
    /* ignore */
  }
}

export function vibrate(pattern: number | number[]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* ignore */
  }
}

/** Yumuşak iki notalı kısa "di-dii" (paylaşılan AudioContext — #31). */
export function gentleChime() {
  try {
    const ctx = sharedAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [660, 880].forEach((frequency, index) => {
      const start = now + index * 0.18;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.12, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);
      gain.connect(ctx.destination);
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = frequency;
      osc.connect(gain);
      osc.start(start);
      osc.stop(start + 0.45);
      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          /* ignore */
        }
      };
    });
  } catch {
    /* ignore */
  }
}

export async function ensureNotificationPermission(): Promise<boolean> {
  try {
    if (typeof Notification === "undefined") return false;
    if (Notification.permission === "granted") return true;
    if (Notification.permission === "denied") return false;
    return (await Notification.requestPermission()) === "granted";
  } catch {
    return false;
  }
}

/** #38: iOS'ta Notification/vibrate yok — görsel flaş + ses yedeği gerekir. */
export function hasNotificationSupport(): boolean {
  return typeof window !== "undefined" && typeof Notification !== "undefined";
}

export function hasVibrationSupport(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.vibrate === "function";
}

export function needsVisualFallback(): boolean {
  return !hasNotificationSupport() || Notification.permission !== "granted";
}

export type ApproachStage = "far" | "near" | "arriving" | "door";

const STAGE_ORDER: Record<ApproachStage, number> = { far: 0, near: 1, arriving: 2, door: 3 };

export interface ApproachState {
  stage: ApproachStage;
}

export const initialApproachState = (): ApproachState => ({ stage: "far" });

export interface ApproachEvent {
  stage: ApproachStage;
  changed: boolean;
}

export interface ApproachInput {
  distanceM: number;
  /** Tahmini varış süresi (saniye); yoksa mesafe eşiklerine düşülür. */
  etaS?: number | null;
  /** Servis durağa yaklaşıyor mu (#34). false ise uyarı üretilmez. */
  approaching?: boolean;
}

export interface ApproachCue {
  /** Durak kartının kenarında amber nabız. */
  pulse: boolean;
  /** Tek seferlik yumuşak bip. */
  chime: boolean;
  /** Kısa titreşim (ms); yoksa null. */
  vibrateMs: number | null;
}

/**
 * Uygulama açıkken aşamaya göre verilen nazik işaret. 5 dakikada ekranda hiçbir
 * şey olmaz (bildirim zaten gelir); 2 dakikada kart nabız atar, bir kez bip ve
 * kısa titreşim verilir; kapıda yalnızca nabız sürer.
 */
export function approachCue(stage: ApproachStage): ApproachCue {
  if (stage === "arriving") return { pulse: true, chime: true, vibrateMs: 80 };
  if (stage === "door") return { pulse: true, chime: false, vibrateMs: null };
  return { pulse: false, chime: false, vibrateMs: null };
}

/**
 * ETA (varsa) ve mesafeye göre aşama belirler. Aşama yalnızca ileri yönde
 * (far → near → arriving → door) tetiklenir; geri düşüş uyarı üretmez.
 */
export function ingestApproach(state: ApproachState, input: ApproachInput): ApproachEvent {
  const prev = state.stage;
  const { distanceM, etaS, approaching = true } = input;

  if (distanceM > RESET_M && (etaS == null || etaS > NEAR_S)) {
    state.stage = "far";
    return { stage: "far", changed: false };
  }

  let stage: ApproachStage = "far";
  if (etaS != null && isFinite(etaS)) {
    if (etaS <= DOOR_S || distanceM <= DOOR_M) stage = "door";
    else if (etaS <= ARRIVING_S) stage = "arriving";
    else if (etaS <= NEAR_S) stage = "near";
  } else {
    if (distanceM <= DOOR_M) stage = "door";
    else if (distanceM <= ARRIVING_M) stage = "arriving";
    else if (distanceM <= NEAR_M) stage = "near";
  }

  if (STAGE_ORDER[stage] <= STAGE_ORDER[prev]) return { stage: prev, changed: false };
  if (!approaching) return { stage: prev, changed: false };
  state.stage = stage;
  return { stage, changed: true };
}

/**
 * Mesafeyi işleyip hangi eşiğin yeni geçildiğini söyler.
 * State mutasyonu ref içinde tutulmak üzere yerinde yapılır.
 */
export function ingestDistance(state: ApproachState, distanceM: number): ApproachEvent {
  return ingestApproach(state, { distanceM });
}
