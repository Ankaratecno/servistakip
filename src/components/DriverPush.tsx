import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { approachEligible, driverPushLogin, pushRequest } from "@/lib/web-push";
export default function DriverPush({
  running,
  etas,
  getToken,
  onSignOut,
  tripId,
}: {
  /** Sefer kimliği: bağlantı kopup yeniden kurulunca değişmez, bildirimler yinelenmez. */
  tripId?: string;
  running: boolean;
  etas: Record<string, { durationS: number }>;
  /** Şoför oturumundan güncel erişim anahtarı; verilirse ayrı giriş formu gösterilmez. */
  getToken?: () => Promise<string>;
  onSignOut?: () => void;
}) {
  const [token, setToken] = useState(getToken ? "session" : "");
  const access = async () => (getToken ? await getToken() : token);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState(
    getToken
      ? "Şoför hesabıyla bağlısınız. Yayın açıkken bildirimler otomatik gider."
      : "Bildirim göndermek için Supabase’de yetkilendirilmiş hesabınızla giriş yapın.",
  );
  const [attendance, setAttendance] = useState<{ stop_name: string; status: string }[]>([]);
  const trip = useRef("");
  const previous = useRef(false);
  const sent = useRef(new Set<string>());
  const inFlight = useRef(new Set<string>());
  useEffect(() => {
    if (tripId) {
      if (trip.current !== tripId) {
        trip.current = tripId;
        sent.current.clear();
      }
    } else if (running && !previous.current) {
      trip.current = crypto.randomUUID();
      sent.current.clear();
    }
    previous.current = running;
    if (!running || !token || !trip.current) return;
    const send = async (key: string, data: Record<string, unknown>) => {
      if (sent.current.has(key) || inFlight.current.has(key)) return;
      inFlight.current.add(key);
      try {
        const result = await pushRequest("send", { tripId: trip.current, ...data }, await access());
        sent.current.add(key);
        setMessage(
          result.skipped === "weekend"
            ? "Hafta sonu: yolculara kalkış bildirimi gönderilmez."
            : `Bildirim gönderildi: ${result.sent ?? 0} cihaz.`,
        );
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Bildirim gönderilemedi.");
      } finally {
        inFlight.current.delete(key);
      }
    };
    for (const [stopId, eta] of Object.entries(etas)) {
      if (!Number.isFinite(eta.durationS) || eta.durationS < 0 || eta.durationS > 86400) continue;
      void send(`${trip.current}:departure:${stopId}`, {
        kind: "departure",
        stopId,
        seconds: eta.durationS,
      });
      if (approachEligible(eta.durationS))
        void send(`${trip.current}:${stopId}`, {
          kind: "approach",
          stopId,
          seconds: eta.durationS,
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, token, etas, tripId]);
  return (
    <section className="panel p-5" aria-label="Bildirim yönetimi">
      <h2 className="hud-label mb-3">Yolcu yoklaması</h2>
      {!token ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              setToken(await driverPushLogin(email, password));
              setPassword("");
              setMessage(
                "Bildirim yetkisi doğrulandı. Yayın açıkken otomatik bildirim gönderilir.",
              );
            } catch (error) {
              setMessage(error instanceof Error ? error.message : "Giriş yapılamadı.");
            }
          }}
        >
          <label>
            Bildirim hesabı e-posta
            <input
              className="w-full bg-input border border-border rounded-md p-2"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            Bildirim hesabı şifre
            <input
              className="w-full bg-input border border-border rounded-md p-2"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <Button type="submit">Bildirim Hesabına Giriş</Button>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={async () => {
              try {
                const result = await pushRequest("attendance-list", {}, await access());
                setAttendance(result.attendance ?? []);
              } catch (error) {
                setMessage(error instanceof Error ? error.message : "Yoklama alınamadı.");
              }
            }}
          >
            Sabah Yoklamasını Yenile
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setToken("");
              setAttendance([]);
              setMessage("Bildirim hesabından çıkıldı.");
              onSignOut?.();
            }}
          >
            {onSignOut ? "Şoför Hesabından Çık" : "Bildirim Hesabından Çık"}
          </Button>
        </div>
      )}
      <p className="text-sm text-muted-foreground mt-3" role="status">
        {message}
      </p>
      {attendance.map((row, i) => (
        <p key={i} className="text-sm mt-2">
          {row.stop_name} — {row.status === "coming" ? "Serviste" : "Gelmeyecek"}
        </p>
      ))}
    </section>
  );
}
