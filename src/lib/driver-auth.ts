// Şoför girişi Supabase hesabıyla doğrulanır; koda gömülü şifre yoktur.
import { PROJECT_URL, PUBLIC_KEY, pushRequest } from "@/lib/web-push";

const SESSION_KEY = "servistakip-driver-session";
const LOST_EVENT = "servistakip-session-lost";

/** Giriş sunucusu oturumu kesin olarak reddetti (ağ hatası değil). */
export class SessionExpiredError extends Error {}

function reportLost() {
  driverSignOut();
  if (typeof window !== "undefined") window.dispatchEvent(new Event(LOST_EVENT));
}

/** Oturum düştüğünde haber verir; dönen işlev dinlemeyi bırakır. */
export function onDriverSessionLost(listener: () => void): () => void {
  window.addEventListener(LOST_EVENT, listener);
  return () => window.removeEventListener(LOST_EVENT, listener);
}
type Session = { access_token: string; refresh_token: string; expires_at: number };

async function tokenRequest(grant: string, body: Record<string, string>): Promise<Session> {
  const response = await fetch(`${PROJECT_URL}/auth/v1/token?grant_type=${grant}`, {
    method: "POST",
    headers: { apikey: PUBLIC_KEY, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const r = (await response.json().catch(() => ({}))) as Partial<Session> & {
    expires_in?: number;
  };
  if (!response.ok || !r.access_token || !r.refresh_token) {
    // 5xx ve benzeri geçici hatalar oturumu düşürmez; yalnız kesin ret düşürür.
    if (response.status >= 500) throw new Error("Giriş hizmetine şu an ulaşılamıyor.");
    throw new SessionExpiredError(
      grant === "password" ? "E-posta veya şifre hatalı." : "Şoför oturumu sona erdi.",
    );
  }
  const session = {
    access_token: r.access_token,
    refresh_token: r.refresh_token,
    expires_at: r.expires_at ?? Math.floor(Date.now() / 1000) + (r.expires_in ?? 3600),
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

/** E-posta/şifreyle giriş; yalnız bildirim yetkisi olan hesaplar kabul edilir. */
export async function driverSignIn(email: string, password: string): Promise<void> {
  const session = await tokenRequest("password", { email: email.trim(), password });
  try {
    await pushRequest("authorize", {}, session.access_token);
  } catch (error) {
    driverSignOut();
    throw error;
  }
}

/** Geçerli erişim anahtarı; süresi dolmak üzereyse kayıtlı oturumla yeniler. */
export async function driverAccessToken(): Promise<string> {
  const raw = localStorage.getItem(SESSION_KEY);
  if (!raw) {
    reportLost();
    throw new SessionExpiredError("Şoför oturumu yok.");
  }
  const session = JSON.parse(raw) as Session;
  if (session.expires_at - 60 > Date.now() / 1000) return session.access_token;
  try {
    return (await tokenRequest("refresh_token", { refresh_token: session.refresh_token }))
      .access_token;
  } catch (error) {
    // İnternet kesikken yenileme başarısız olursa oturum silinmez; sonra yeniden denenir.
    if (error instanceof SessionExpiredError) reportLost();
    throw error;
  }
}

export function hasDriverSession(): boolean {
  return localStorage.getItem(SESSION_KEY) !== null;
}

export function driverSignOut(): void {
  localStorage.removeItem(SESSION_KEY);
}
