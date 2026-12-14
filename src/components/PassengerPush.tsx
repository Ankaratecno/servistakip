import { useEffect, useRef, useState } from "react";
import {
  enableWebPush,
  enrolledStopId,
  ownerToken,
  pushRequest,
  rememberEnrolledStop,
  rememberPushOwner,
} from "@/lib/web-push";
import { attendanceTarget } from "../../deployment/servistakip-push/rules";

export type PushAction = "enable" | "coming" | "skip" | "disable";

export interface PassengerPushState {
  busy: boolean;
  /** Son işlemin sonucu; henüz işlem yapılmadıysa null. */
  notice: { text: string; error: boolean } | null;
  /** Bu cihazda bildirim kaydı açık mı? */
  enabled: boolean;
  /** Bu oturumda verilen yoklama cevabı. */
  attendance: "coming" | "skip" | null;
  hasStop: boolean;
  run: (action: PushAction) => Promise<void>;
}

/** Bildirim kaydı ve yoklama: yolcu sayfasında tek kez çağrılır. */
export function usePassengerPush(
  stop: { id: string; name: string } | null,
  riderName: string,
  /** Şoföre canlı bağlı mıyız? Yoklama cevabı önce bu hattan anında gider. */
  live: boolean,
): PassengerPushState {
  const [busy, setBusy] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [attendance, setAttendance] = useState<"coming" | "skip" | null>(null);
  const [notice, setNotice] = useState<PassengerPushState["notice"]>(null);
  const riderRef = useRef(riderName);
  riderRef.current = riderName;

  // Daha önce açılmış kayıt sayfa yenilenince de açık görünür.
  useEffect(() => {
    const on = enrolledStopId() !== null;
    setEnabled(on);
    // Önceden kayıt olmuş cihazlarda bildirim butonları da çalışsın.
    if (on) void rememberPushOwner();
  }, []);

  // Durak değişince kayıt yeni durağa taşınır; yolcunun yeniden zile basması gerekmez.
  const stopId = stop?.id ?? null;
  const stopName = stop?.name ?? null;
  useEffect(() => {
    const enrolled = enrolledStopId();
    if (!stopId || !stopName || enrolled === null || enrolled === stopId) return;
    let cancelled = false;
    void enableWebPush({ id: stopId, name: stopName }, riderRef.current)
      .then(() => {
        rememberEnrolledStop(stopId);
        if (!cancelled)
          setNotice({ text: `Bildirimler ${stopName} durağına taşındı.`, error: false });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setNotice({
          text: error instanceof Error ? error.message : "Bildirim kaydı yenilenemedi.",
          error: true,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [stopId, stopName]);

  async function run(action: PushAction) {
    setBusy(true);
    try {
      if (action === "enable") {
        if (!stop) throw new Error("Önce durağınızı seçin.");
        await enableWebPush(stop, riderName);
        rememberEnrolledStop(stop.id);
        setEnabled(true);
        setNotice({ text: `${stop.name} için bildirimler açık.`, error: false });
      } else if (action === "disable") {
        await pushRequest("disable", { token: ownerToken() });
        rememberEnrolledStop(null);
        setEnabled(false);
        setNotice({ text: "Bildirimler kapatıldı.", error: false });
      } else {
        // Cevap sayfadaki canlı hattan şoföre gider; bildirim kaydı bunu engelleyemez.
        setAttendance(action);
        let stored = true;
        if (enabled) {
          try {
            await pushRequest("attendance", {
              token: ownerToken(),
              status: action,
              rideDate: attendanceTarget(new Date()).rideDate,
            });
          } catch {
            stored = false;
          }
        }
        const answer = action === "coming" ? "servistesiniz" : "gelmeyeceksiniz";
        setNotice({
          text: live
            ? `Şoföre iletildi: ${answer}.${stored ? "" : " Yoklama listesine yazılamadı."}`
            : `Not edildi: ${answer}. Şoför yayına girince iletilecek.`,
          error: false,
        });
      }
    } catch (error) {
      setNotice({
        text: error instanceof Error ? error.message : "İşlem tamamlanamadı.",
        error: true,
      });
    } finally {
      setBusy(false);
    }
  }
  return { busy, notice, enabled, attendance, hasStop: stop !== null, run };
}
