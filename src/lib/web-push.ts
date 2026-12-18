export { approachEligible } from "../../deployment/servistakip-push/rules";
export const PROJECT_URL = "https://ubhmmzonjbwvgwgojldj.supabase.co";
export const PUBLIC_KEY = "sb_publishable_kDFs8jcv2q_Fx8RYzPoQaw_PFszCuVn";
const API = `${PROJECT_URL}/functions/v1/servistakip-push`;
const TOKEN_KEY = "servistakip-push-owner";
const ENROLLED_KEY = "servistakip-push-stop";

/** Bu cihazda bildirim kaydı hangi durak için açık; kapalıysa null. */
export function enrolledStopId(): string | null {
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return null;
    return localStorage.getItem(ENROLLED_KEY);
  } catch {
    return null;
  }
}

export function rememberEnrolledStop(stopId: string | null) {
  try {
    if (stopId) localStorage.setItem(ENROLLED_KEY, stopId);
    else localStorage.removeItem(ENROLLED_KEY);
  } catch {
    /* ignore */
  }
}
/** Bildirim hizmetinin reddettiği istek; `status` nedenini ayırt etmek içindir. */
export class PushError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
export async function pushRequest(
  action: string,
  data: Record<string, unknown> = {},
  accessToken?: string,
) {
  const response = await fetch(API, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: PUBLIC_KEY,
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    body: JSON.stringify({ action, ...data }),
  });
  const result = (await response.json().catch(() => ({}))) as {
    error?: string;
    publicKey?: string;
    sent?: number;
    skipped?: string;
    attendance?: {
      stop_name: string;
      status: string;
      stop_id?: string | null;
      ride_date?: string;
      period?: string;
    }[];
    stats?: {
      from_stop: string;
      to_stop: string;
      seconds: number;
      distance_m: number;
      avg_kmh: number;
      days: number;
    }[];
  };
  if (!response.ok)
    throw new PushError(result.error ?? "Bildirim hizmeti henüz hazır değil.", response.status);
  return result;
}
/** Bildirimdeki "Servisteyim / Gelmeyeceğim" butonları için cihaz anahtarını servis çalışanına bırakır. */
export async function rememberPushOwner() {
  try {
    if (typeof caches === "undefined") return;
    const cache = await caches.open("acrob-push-meta");
    await cache.put(
      `${import.meta.env.BASE_URL}__push-owner`,
      new Response(JSON.stringify({ api: API, apikey: PUBLIC_KEY, token: ownerToken() }), {
        headers: { "Content-Type": "application/json" },
      }),
    );
  } catch {
    /* butonlar çalışmazsa bildirim yine uygulamayı açar */
  }
}
export function ownerToken(): string {
  let token = localStorage.getItem(TOKEN_KEY);
  if (!token) {
    token = crypto.randomUUID() + crypto.randomUUID();
    localStorage.setItem(TOKEN_KEY, token);
  }
  return token;
}
export async function enableWebPush(stop: { id: string; name: string }, riderName: string) {
  if (
    !window.isSecureContext ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  )
    throw new Error(
      "Bu tarayıcı Web Push desteklemiyor. iPhone’da siteyi ana ekrana ekleyip oradan açın.",
    );
  const permittedHost = [
    "ankaratecno.github.io",
    "tanerbaysal.liveblog365.com",
    "servistakip.liveblog365.com",
  ].includes(location.hostname);
  if (!permittedHost)
    throw new Error(
      "Bildirimler yalnızca yayındaki sitenizde açılır; bu önizlemede kayıt yapılmaz.",
    );
  const permission = await Notification.requestPermission();
  if (permission !== "granted")
    throw new Error("Bildirim izni verilmedi. Tarayıcının site izinlerini kontrol edin.");
  const config = await pushRequest("config");
  if (!config.publicKey) throw new Error("Supabase’de VAPID anahtar kurulumu gerekiyor.");
  const bytes = Uint8Array.from(
    atob(
      config.publicKey.replace(/-/g, "+").replace(/_/g, "/") +
        "=".repeat((4 - (config.publicKey.length % 4)) % 4),
    ),
    (c) => c.charCodeAt(0),
  );
  const registration = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
  await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: bytes,
    }));
  await pushRequest("subscribe", {
    token: ownerToken(),
    subscription: subscription.toJSON(),
    stopId: stop.id,
    stopName: stop.name,
    riderName,
    siteUrl: new URL(import.meta.env.BASE_URL, location.origin).href,
  });
  await rememberPushOwner();
}
export async function driverPushLogin(email: string, password: string): Promise<string> {
  const response = await fetch(`${PROJECT_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: PUBLIC_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const result = (await response.json()) as { access_token?: string };
  if (!response.ok || !result.access_token)
    throw new Error("Supabase bildirim hesabına giriş yapılamadı.");
  await pushRequest("authorize", {}, result.access_token);
  return result.access_token;
}
