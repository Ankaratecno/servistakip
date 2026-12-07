import { useEffect, useRef, useState } from "react";
import type Peer from "peerjs";
import type { DataConnection, MediaConnection } from "peerjs";
import { sharedAudioContext } from "@/lib/audio-context";
import { DRIVER_PEER_ID } from "@/lib/service-config";
import { openTelsizMicrophone, telsizCue, TELSIZ_MAX_MS } from "@/lib/telsiz";

export default function PassengerTelsiz({
  peerRef,
  connRef,
  connected,
  label,
}: {
  peerRef: React.MutableRefObject<Peer | null>;
  connRef: React.MutableRefObject<DataConnection | null>;
  connected: boolean;
  label: string;
}) {
  const [state, setState] = useState<"idle" | "opening" | "talking">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);
  const callRef = useRef<MediaConnection | null>(null);
  const destinationRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wasTalking = useRef(false);

  const stop = () => {
    active.current?.abort();
    active.current = null;
    const call = callRef.current;
    callRef.current = null;
    call?.close();
    destinationRef.current?.stream.getTracks().forEach((track) => track.stop());
    destinationRef.current?.disconnect();
    destinationRef.current = null;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    if (wasTalking.current) {
      const ctx = sharedAudioContext();
      if (ctx) telsizCue(ctx, ctx.destination, true);
    }
    wasTalking.current = false;
    setState("idle");
  };

  const conn = connRef.current;
  useEffect(() => {
    if (!connected) stop();
    if (!conn) return;
    const data = (value: unknown) => {
      const packet = value as { type?: string; status?: string };
      if (packet?.type !== "telsiz" || !active.current) return;
      if (packet.status === "busy") {
        stop();
        setMessage("Hat meşgul. Biraz sonra tekrar bas.");
      } else if (packet.status === "ready") {
        if (timerRef.current) clearTimeout(timerRef.current);
        wasTalking.current = true;
        setState("talking");
        const ctx = sharedAudioContext();
        if (ctx) telsizCue(ctx, ctx.destination);
        timerRef.current = setTimeout(() => {
          stop();
          setMessage("30 saniye doldu. Yeniden basarak konuşabilirsin.");
        }, TELSIZ_MAX_MS);
      }
    };
    conn.on("data", data);
    conn.on("close", stop);
    return () => {
      conn.off("data", data);
      conn.off("close", stop);
      stop();
    };
  }, [conn, connected]);

  useEffect(() => {
    const hidden = () => {
      if (document.hidden) stop();
    };
    window.addEventListener("blur", stop);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("blur", stop);
      document.removeEventListener("visibilitychange", hidden);
      stop();
    };
  }, []);

  const start = async () => {
    const peer = peerRef.current;
    if (active.current || !connected || !connRef.current?.open || !peer || peer.destroyed) return;
    const ctx = sharedAudioContext();
    if (!ctx) {
      setMessage("Bu tarayıcıda mikrofon sesi açılamıyor.");
      return;
    }
    setMessage(null);
    setState("opening");
    const controller = new AbortController();
    active.current = controller;
    try {
      const destination = ctx.createMediaStreamDestination();
      destinationRef.current = destination;
      await openTelsizMicrophone(ctx, destination, controller.signal);
      if (controller.signal.aborted) return;
      const call = peer.call(DRIVER_PEER_ID, destination.stream, {
        metadata: { type: "telsiz", label: label.slice(0, 60) },
      });
      if (!call) throw new Error("Çağrı kurulamadı");
      callRef.current = call;
      call.on("close", () => {
        if (callRef.current === call) stop();
      });
      call.on("error", () => {
        if (callRef.current !== call) return;
        stop();
        setMessage("Ses bağlantısı kesildi. Tekrar deneyebilirsin.");
      });
      timerRef.current = setTimeout(() => {
        stop();
        setMessage("Şoföre ses bağlantısı kurulamadı. Tekrar deneyebilirsin.");
      }, 8000);
    } catch {
      if (controller.signal.aborted) return;
      stop();
      setMessage("Mikrofon açılamadı. Tarayıcının mikrofon iznini kontrol et.");
    }
  };

  return (
    <div className="panel p-5">
      <div className="hud-label mb-3">Telsiz · Şoföre Seslen</div>
      <div role="status" className="text-xs font-mono mb-3 text-muted-foreground">
        {!connected
          ? "ŞOFÖR BAĞLI DEĞİL"
          : state === "talking"
            ? "TX · ŞOFÖRE CANLI SES"
            : state === "opening"
              ? "HAT AÇILIYOR…"
              : "HAT HAZIR"}
      </div>
      <button
        type="button"
        disabled={!connected}
        aria-pressed={state === "talking"}
        className={`w-full select-none rounded-md py-4 font-bold disabled:opacity-50 ${state === "talking" ? "bg-destructive text-destructive-foreground" : "bg-primary text-primary-foreground"}`}
        style={{ touchAction: "none" }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          void start();
        }}
        onPointerUp={stop}
        onPointerCancel={stop}
        onLostPointerCapture={stop}
        onKeyDown={(e) => {
          if ((e.key === " " || e.key === "Enter") && !e.repeat) {
            e.preventDefault();
            void start();
          }
        }}
        onKeyUp={(e) => {
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            stop();
          }
        }}
        onBlur={stop}
      >
        {state === "talking" ? "🎙 KONUŞ · ŞOFÖR DİNLİYOR" : "🎙 BASILI TUT · ŞOFÖRE SESLEN"}
      </button>
      <p className="text-xs text-muted-foreground mt-3">
        Sesin canlı olarak yalnızca şoföre gider, kaydedilmez. Bırakınca “dı-lı-lı” ve kapanış
        hışırtısı duyulur. Tek konuşma en fazla 30 saniye.
      </p>
      <p className="text-xs text-muted-foreground mt-2">
        Şoförün cevabını duymak için radyonun sesini aç.
      </p>
      {message && (
        <p role="alert" className="text-xs text-destructive mt-2">
          {message}
        </p>
      )}
    </div>
  );
}
