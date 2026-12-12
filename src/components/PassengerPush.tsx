import { useState } from "react";
import { Button } from "@/components/ui/button";
import { enableWebPush, ownerToken, pushRequest } from "@/lib/web-push";
import { tomorrowTurkey } from "../../deployment/servistakip-push/rules";
export default function PassengerPush({
  stop,
  riderName,
}: {
  stop: { id: string; name: string } | null;
  riderName: string;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(
    "Bildirimleri seçtiğiniz durak için açın. Durak değiştirince kaydı yenileyin.",
  );
  async function run(action: "enable" | "coming" | "skip" | "disable") {
    setBusy(true);
    try {
      if (action === "enable") {
        if (!stop) throw new Error("Önce durağınızı seçin.");
        await enableWebPush(stop, riderName);
        setMessage(`${stop.name} için bildirimler açık.`);
      } else if (action === "disable") {
        await pushRequest("disable", { token: ownerToken() });
        setMessage("Bildirimler kapatıldı.");
      } else {
        await pushRequest("attendance", {
          token: ownerToken(),
          status: action,
          rideDate: tomorrowTurkey(new Date()),
        });
        setMessage(
          action === "coming"
            ? "Yarın sabah serviste olacağınız kaydedildi."
            : "Yarın sabah gelmeyeceğiniz kaydedildi.",
        );
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "İşlem tamamlanamadı.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel p-5" aria-label="Web Push bildirimleri">
      <h2 className="hud-label mb-3">Servis Bildirimleri</h2>
      <p className="text-sm text-muted-foreground mb-3">
        Gece 22:00 yoklaması, servis hareketi ve durağa yaklaşma bildirimi.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !stop} onClick={() => void run("enable")}>
          Servis Bildirimlerini Aç / Yenile
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => void run("disable")}>
          Bildirimleri Kapat
        </Button>
      </div>
      <p className="text-sm mt-4 mb-2">Yarın sabah serviste misiniz?</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={busy} onClick={() => void run("coming")}>
          Servisteyim
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => void run("skip")}>
          Gelmeyeceğim
        </Button>
      </div>
      <p role="status" className="text-sm text-muted-foreground mt-3">
        {message}
      </p>
    </section>
  );
}
