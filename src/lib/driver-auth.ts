// Şoför girişi Supabase hesabıyla doğrulanır; koda gömülü şifre yoktur.
import { PROJECT_URL, PUBLIC_KEY, pushRequest } from "@/lib/web-push";

const SESSION_KEY = "servistakip-driver-session";
type Session = { access_token: string; refresh_token: string; expires_at: number };

async function tokenRequest(grant: string, body: Record<string, string>): Promise<Session> {
  const response = await fetch(`${PROJECT_URL}/auth/v1/token?grant_type=${grant}`, {
    method: "POST",
    headers: { apikey: PUBLIC_KEY, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const r = (await response.json()) as Partial<Session> & { expires_in?: number };
  if (!response.ok || !r.access_token || !r.refresh_token)
    throw new Error("E-posta veya şifre hatalı.");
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
  if (!raw) throw new Error("Şoför oturumu yok.");
  const session = JSON.parse(raw) as Session;
  if (session.expires_at - 60 > Date.now() / 1000) return session.access_token;
  try {
    return (await tokenRequest("refresh_token", { refresh_token: session.refresh_token }))
      .access_token;
  } catch (error) {
    driverSignOut();
    throw error;
  }
}

export function hasDriverSession(): boolean {
  return localStorage.getItem(SESSION_KEY) !== null;
}

export function driverSignOut(): void {
  localStorage.removeItem(SESSION_KEY);
}
