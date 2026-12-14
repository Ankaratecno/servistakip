import { useEffect, useRef, useState } from "react";
import { Mic } from "lucide-react";
import type Peer from "peerjs";
import type { DataConnection, MediaConnection } from "peerjs";
import { sharedAudioContext } from "@/lib/audio-context";
import { DRIVER_PEER_ID } from "@/lib/service-config";
import { openTelsizMicrophone, telsizCue, TELSIZ_MAX_MS } from "@/lib/telsiz";
import { callLabel, DRIVER_CODE, type RosterPayload } from "@/lib/telsiz-codes";

export default function PassengerTelsiz({
  peerRef,
  connRef,
  connected,
  label,
  name = "",
  stopName = "",
  radioOn,
  onTalking,
  meterInput,
  roster = null,
  incomingFrom = null,
}: {
  peerRef: React.MutableRefObject<Peer | null>;
  connRef: React.MutableRefObject<DataConnection | null>;
  connected: boolean;
  label: string;
  /** Haritadaki rozet için: yolcunun adı ve durağı ayrı ayrı gider. */
  name?: string;
  stopName?: string;
  /** Şoförün cevabı radyo sesinden gelir; kapalıysa yolcuya hatırlatılır. */
  radioOn: boolean;
  /** Mandal açıkken true: yolcunun kendi radyosu yankı yapmasın diye susturulur. */
  onTalking?: (on: boolean) => void;
  /** Ses çubuklarının girişi: yolcu konuşurken kendi telsiz sesi de çizilir. */
  meterInput?: () => AudioNode | null;
  /** Şoförün yayınladığı kadro: diğer yolcuların telsiz kodları. */
  roster?: RosterPayload | null;
  /** Özel kanaldan şu an konuşan kişi (ör. "0602 · Ayşe"). */
  incomingFrom?: string | null;
}) {
  // null: genel kanal (şoför ve bütün servis); dolu: o yolcunun peer kimliği.
  const [target, setTarget] = useState<string | null>(null);
  const others = (roster?.entries ?? []).filter((e) => e.code !== roster?.you);
  const targetEntry = others.find((e) => e.peerId === target) ?? null;
  useEffect(() => {
    if (target && !targetEntry) setTarget(null);
  }, [target, targetEntry]);
  const myCallSign = roster?.you ? `${roster.you}${name ? ` · ${name}` : ""}` : label;
  const [state, setState] = useState<"idle" | "opening" | "talking">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);
  const callRef = useRef<MediaConnection | null>(null);
  const destinationRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wasTalking = useRef(false);

  const stop = () => {
    // Özel kanalda kapanış "dı-lı-lı" sesi karşı yolcuya da gider; çağrı biraz sonra kapanır.
    const dest = destinationRef.current;
    const pending = callRef.current;
    if (wasTalking.current && dest && pending?.metadata?.type === "telsiz-private") {
      const ctx = sharedAudioContext();
      if (ctx) telsizCue(ctx, dest, true);
      callRef.current = null;
      active.current?.abort();
      active.current = null;
      destinationRef.current = null;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
      if (ctx) telsizCue(ctx, ctx.destination, true);
      wasTalking.current = false;
      setState("idle");
      window.setTimeout(() => {
        pending.close();
        dest.stream.getTracks().forEach((track) => track.stop());
        dest.disconnect();
      }, 450);
      return;
    }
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
      const meter = meterInput?.();
      if (meter) {
        // Hoparlöre değil yalnız çubuklara gider; destination kapanınca bağlantı da düşer.
        const tap = ctx.createMediaStreamSource(destination.stream);
        tap.connect(meter);
        controller.signal.addEventListener("abort", () => tap.disconnect(), { once: true });
      }
      if (targetEntry) {
        // Yolcudan yolcuya özel kanal: doğrudan karşı yolcunun telefonuna gider.
        const priv = peer.call(targetEntry.peerId, destination.stream, {
          metadata: { type: "telsiz-private", from: myCallSign.slice(0, 60) },
        });
        if (!priv) throw new Error("Çağrı kurulamadı");
        callRef.current = priv;
        const fail = () => {
          if (callRef.current !== priv) return;
          stop();
          setMessage(`${targetEntry.code} ile bağlantı kesildi. Tekrar deneyebilirsin.`);
        };
        priv.on("close", fail);
        priv.on("error", fail);
        wasTalking.current = true;
        setState("talking");
        telsizCue(ctx, ctx.destination);
        // Karşı tarafa da açılış mandalı gider.
        telsizCue(ctx, destination);
        timerRef.current = setTimeout(() => {
          stop();
          setMessage("30 saniye doldu. Yeniden basarak konuşabilirsin.");
        }, TELSIZ_MAX_MS);
        return;
      }
      const call = peer.call(DRIVER_PEER_ID, destination.stream, {
        metadata: {
          type: "telsiz",
          label: label.slice(0, 60),
          name: name.slice(0, 40),
          stop: stopName.slice(0, 60),
        },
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

  const onTalkingRef = useRef(onTalking);
  onTalkingRef.current = onTalking;
  useEffect(() => {
    onTalkingRef.current?.(state !== "idle");
  }, [state]);

  const talking = state === "talking";
  const statusText = !connected
    ? "Şoför bağlı değil"
    : talking
      ? targetEntry
        ? `${targetEntry.code} sizi dinliyor`
        : "Şoför sizi dinliyor"
      : state === "opening"
        ? "Hat açılıyor…"
        : "Hat hazır";

  return (
    <div className="telsiz-body flex flex-col items-center px-5 pb-4 pt-3 text-center">
      <div
        role="status"
        className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground"
      >
        <span
          className={`h-2 w-2 rounded-full ${
            !connected ? "bg-muted-foreground/50" : talking ? "bg-live" : "bg-primary"
          }`}
        />
        Telsiz · {statusText}
      </div>

      {incomingFrom && (
        <p role="status" className="mt-2 rounded-md bg-live/15 px-2 py-1 text-xs font-semibold text-live">
          Özel kanal · {incomingFrom} konuşuyor
        </p>
      )}

      <label className="mt-3 flex w-full max-w-xs flex-col gap-1 text-left text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        Telsiz kanalı
        <select
          aria-label="Telsiz kanalı"
          value={target ?? ""}
          disabled={state !== "idle"}
          onChange={(e) => setTarget(e.target.value || null)}
          className="rounded-md border border-border bg-background px-2 py-2 text-sm font-medium normal-case tracking-normal text-foreground"
        >
          <option value="">{DRIVER_CODE} · Genel servis (şoför ve herkes)</option>
          {others.map((e) => (
            <option key={e.peerId} value={e.peerId}>
              {callLabel(e)} · özel
            </option>
          ))}
        </select>
        {roster?.you && (
          <span className="normal-case tracking-normal">Senin kodun: {roster.you}</span>
        )}
      </label>

      <div className="telsiz-ring relative mt-3 flex h-28 w-28 items-center justify-center">
        {talking && (
          <>
            <span className="ptt-ring absolute inset-0 rounded-full border-2 border-live" />
            <span
              className="ptt-ring absolute inset-0 rounded-full border-2 border-live"
              style={{ animationDelay: "0.75s" }}
            />
          </>
        )}
        <button
          type="button"
          disabled={!connected}
          aria-pressed={talking}
          aria-label={targetEntry ? `Basılı tut, ${targetEntry.code} ile konuş` : "Basılı tut, şoföre seslen"}
          className={`telsiz-button relative flex h-24 w-24 select-none items-center justify-center rounded-full border-4 shadow-[0_10px_30px_oklch(0_0_0/0.5)] transition-transform duration-100 disabled:opacity-40 ${
            talking
              ? "scale-95 border-live/40 bg-live text-live-foreground"
              : "border-primary/30 bg-primary text-primary-foreground active:scale-95"
          }`}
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
          onContextMenu={(e) => e.preventDefault()}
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
          <Mic className="h-9 w-9" strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>

      <p className="mt-2 text-sm font-semibold">
        {talking
          ? "Konuşun, bırakınca kapanır"
          : targetEntry
            ? `Basılı tut, ${callLabel(targetEntry)} ile konuş`
            : "Basılı tut, şoföre seslen"}
      </p>
      {message ? (
        <p role="alert" className="mt-0.5 text-xs text-destructive">
          {message}
        </p>
      ) : (
        <p className="mt-0.5 text-xs text-muted-foreground">
          {targetEntry
            ? "Özel konuşma: yalnız bu yolcu duyar · en fazla 30 saniye"
            : radioOn
            ? "Sesinizi bütün servis duyar · en fazla 30 saniye"
            : "Şoförün cevabını duymak için yukarıdan sesi açın"}
        </p>
      )}
    </div>
  );
}
