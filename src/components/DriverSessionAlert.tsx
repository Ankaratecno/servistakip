import { useState } from "react";
import { driverSignIn } from "@/lib/driver-auth";

/** Şoför oturumu düştüğünde yayını kesmeden yeniden giriş yaptıran uyarı. */
export default function DriverSessionAlert({
  queued,
  onSignedIn,
}: {
  /** Telefonda gönderilmeyi bekleyen kayıt sayısı. */
  queued: number;
  onSignedIn: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div
      role="alert"
      aria-label="Şoför oturumu düştü"
      className="absolute inset-x-2 top-2 z-[700] rounded-2xl border border-destructive bg-card p-4 shadow-lg"
      onTouchStart={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
    >
      <p className="text-sm font-bold">Şoför oturumu düştü</p>
      <p className="mt-1 text-xs text-muted-foreground">
        {queued > 0
          ? `${queued} kayıt silinmedi, telefonda bekliyor. Giriş yapınca gönderilir.`
          : "Kayıtlar silinmedi. Bildirim ve yoklama için yeniden giriş yapın."}
      </p>
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mt-3 min-h-11 w-full rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground"
        >
          Yeniden giriş yap
        </button>
      ) : (
        <form
          className="mt-3 flex flex-col gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await driverSignIn(email, password);
              setPassword("");
              onSignedIn();
            } catch (err) {
              setError(err instanceof Error ? err.message : "Giriş yapılamadı.");
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="text-xs font-semibold">
            E-posta
            <input
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-md border border-border bg-input px-3 py-2 text-sm"
            />
          </label>
          <label className="text-xs font-semibold">
            Şifre
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-md border border-border bg-input px-3 py-2 text-sm"
            />
          </label>
          {error && <p className="text-xs text-destructive">{error}</p>}
          <button
            type="submit"
            disabled={busy}
            className="min-h-11 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-60"
          >
            {busy ? "Kontrol ediliyor…" : "Giriş yap"}
          </button>
        </form>
      )}
    </div>
  );
}
