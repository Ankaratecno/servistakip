import { useEffect, useRef, useState } from "react";
import { Mic, Music, Play, Pause } from "lucide-react";
import PassengerRadio from "@/components/PassengerRadio";
import { RequestDisplay } from "@/components/RequestDisplay";
import { bindTelsizHardware, setTelsizMicrophoneActive } from "@/lib/telsiz-hardware";
import type Peer from "peerjs";
import type { DataConnection, MediaConnection } from "peerjs";
import {
  canReceiveTelsiz,
  ingestMicLevel,
  initialSilenceState,
  openTelsizMicrophone,
  telsizCue,
  TELSIZ_CLOSE_MS,
  TELSIZ_MAX_MS,
  type TelsizSpeakerPayload,
} from "@/lib/telsiz";
import type { RadioStatePayload } from "@/lib/radio";
import type { Rider } from "@/lib/riders";
import {
  channelLine,
  channelList,
  currentChannel,
  telsizScreen,
  riderSpeechIsPublic,
  stepChannel,
} from "@/lib/telsiz-channel";
import { loadBuffer, playJingle } from "@/lib/jingle";
import { hourAnnouncementUrl, stationJingleUrl, requestAnnouncementUrl } from "@/lib/voice-assets";
import { shouldPlayStationJingle } from "@/lib/station-jingle";
import {
  onRadioAnnouncement,
  queueRadioAnnouncement,
  type RadioAnnouncement,
} from "@/lib/radio-announce";
import { callPeer, ensureCall } from "@/lib/radio-calls";
import {
  holdPositionAtStart,
  setMediaHandlers,
  setNowPlaying,
  setPlaybackState,
  setTelsizDisplay,
} from "@/lib/media-session";
import {
  onSongRequest,
  riderLabel,
  type SongAckPayload,
  type SongRequest,
} from "@/lib/song-request";
import {
  clearProgress,
  deleteSong,
  listPlayedIds,
  listSongs,
  loadProgress,
  markPlayed,
  RESUME_REWIND_SEC,
  saveProgress,
  type SongProgress,
} from "@/lib/song-store";
import {
  clearTracks,
  deleteTrack,
  LIBRARY_REWIND_SEC,
  listTracks,
  loadLibraryState,
  reorderTracks,
  saveLibraryState,
  saveTracks,
  type LibraryState,
} from "@/lib/driver-library";
import { OPENING_STATION, STATIONS, stationBadge, stationOf, type StationId } from "@/lib/stations";

export { RequestDisplay } from "@/components/RequestDisplay";

interface Track {
  id: string;
  name: string;
  url: string;
}

const NO_RIDERS: Rider[] = [];

export default function DriverRadio({
  peerRef,
  connectionsRef,
  radioStreamRef,
  broadcast,
  listeningCount = 0,
  receivingCount = 0,
  active = true,
  onSpeaker,
  riders = NO_RIDERS,
}: {
  peerRef: React.MutableRefObject<Peer | null>;
  connectionsRef: React.MutableRefObject<Set<DataConnection>>;
  radioStreamRef: React.MutableRefObject<MediaStream | null>;
  broadcast: (p: RadioStatePayload) => void;
  listeningCount?: number;
  receivingCount?: number;
  active?: boolean;
  /** Telsizde konuşan değişince çağrılır; şoför bunu bütün yolculara duyurur. */
  /** toPeerId verilirse yalnız o yolcuya (özel konuşma), verilmezse herkese duyurulur. */
  onSpeaker?: (payload: TelsizSpeakerPayload, toPeerId?: string) => void;
  /** Bağlı yolcular; telsiz kanalları (0602…) bu listeden çıkar. */
  riders?: Rider[];
}) {
  // Telsiz kanalı: null genel servis, peer kimliği o yolcuyla özel konuşma.
  const [targetPeer, setTargetPeer] = useState<string | null>(null);
  const channels = channelList(riders);
  const channel = currentChannel(channels, targetPeer);
  const targetRef = useRef<string | null>(null);
  targetRef.current = channel.peerId;
  const channelsRef = useRef(channels);
  channelsRef.current = channels;
  const stepTelsizChannel = (step: 1 | -1 = 1) => {
    const picked = stepChannel(channelsRef.current, targetRef.current, step);
    setTargetPeer(picked.peerId);
    return picked;
  };
  /** Direksiyondan kanal değişince teyp ekranında kısa süre yeni kanal görünür. */
  const [channelFlash, setChannelFlash] = useState<string | null>(null);
  const channelFlashTimerRef = useRef<number | null>(null);
  const privateOutRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  /** Ses çubuklarının girişi: yayın, özel kanal ve gelen yolcu sesi buraya da bağlanır. */
  const meterInRef = useRef<GainNode | null>(null);
  const privateCallRef = useRef<MediaConnection | null>(null);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [hardwareSignal, setHardwareSignal] = useState<string | null>(null);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [monitor, setMonitor] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  /** Şu an yayında olan istasyon (Elektro / Enterasan / Telsiz). */
  const [station, setStation] = useState<StationId>(OPENING_STATION);
  const stationRef = useRef<StationId>(OPENING_STATION);
  stationRef.current = station;
  const jingleOn = true;
  const jingleEvery = 3;
  const hourlyOn = true;
  const [onAir, setOnAir] = useState<string | null>(null);
  // Yolcu istek şarkıları (P2P ile gelen dosyalar)
  const [queue, setQueue] = useState<SongRequest[]>([]);
  const [nowRequest, setNowRequest] = useState<SongRequest | null>(null);
  const [autoRequests, setAutoRequests] = useState(true);
  /** Yarıda kalan isteğin kimliği (listede "kaldığı yerden" etiketi için). */
  const [resumeId, setResumeId] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const monitorGainRef = useRef<GainNode | null>(null);
  const destRef = useRef<MediaStreamAudioDestinationNode | null>(null);

  const tracksRef = useRef<Track[]>([]);
  tracksRef.current = tracks;
  const indexRef = useRef(0);
  indexRef.current = index;
  const playedCountRef = useRef(0);
  const busyRef = useRef(false);
  const lastHourRef = useRef<number>(new Date().getHours());
  const jingleOnRef = useRef(true);
  jingleOnRef.current = jingleOn;
  const jingleEveryRef = useRef(3);
  jingleEveryRef.current = jingleEvery;
  const queueRef = useRef<SongRequest[]>([]);
  queueRef.current = queue;
  const nowRequestRef = useRef<SongRequest | null>(null);
  nowRequestRef.current = nowRequest;
  const autoRequestsRef = useRef(true);
  autoRequestsRef.current = autoRequests;
  /** Yarıda kalan istek parçasının kayıtlı anı (kopma sonrası devam). */
  const resumeRef = useRef<SongProgress | null>(null);
  /** Çalınıp bitmiş/atılmış istekler: aynı parça bir daha sıraya girmesin. */
  const playedRef = useRef<Set<string>>(new Set());
  /** Şoför listesinde yarıda kalan parçanın kayıtlı anı (kopma sonrası devam). */
  const libResumeRef = useRef<LibraryState | null>(null);
  /**
   * #5/#6: Ses "çalıyor olmalı" niyeti. Bağlantı kopması, sekme tazelenmesi ya
   * da tarayıcının otomatik duraklatması durumunda ses öğesi sıfırlanmadan
   * kaldığı yerden sürdürülür (Bluetooth çıkışı kesilmez).
   */
  const wantPlayRef = useRef(false);

  /**
   * Bir isteği tamamen tüketir: kalıcı işaret koyar, kaydı ve devam notunu
   * siler, sırada duruyorsa çıkarır. Böylece parça tekrar dönmez.
   */
  const consumeRequest = (req: SongRequest | { id: string; url?: string }) => {
    playedRef.current.add(req.id);
    void markPlayed(req.id);
    void deleteSong(req.id);
    if (req.url) {
      try {
        URL.revokeObjectURL(req.url);
      } catch {
        /* ignore */
      }
    }
    if (resumeRef.current?.id === req.id) {
      resumeRef.current = null;
      setResumeId(null);
      void clearProgress();
    }
    queueRef.current = queueRef.current.filter((r) => r.id !== req.id);
    setQueue((prev) => prev.filter((r) => r.id !== req.id));
  };
  const consumeRequestRef = useRef(consumeRequest);
  consumeRequestRef.current = consumeRequest;

  // Audio grafiği: <audio> -> gain -> (yayın hedefi + hoparlör)
  const ensureGraph = () => {
    if (!audioRef.current) {
      const el = new Audio();
      el.crossOrigin = "anonymous";
      el.preload = "auto";
      el.addEventListener("ended", () => void afterTrackRef.current());
      audioRef.current = el;
    }
    if (!ctxRef.current) {
      const Ctx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const src = ctx.createMediaElementSource(audioRef.current);
      const gain = ctx.createGain();
      const monitorGain = ctx.createGain();
      const dest = ctx.createMediaStreamDestination();
      src.connect(gain);
      gain.connect(dest);
      gain.connect(monitorGain);
      monitorGain.connect(ctx.destination);
      gain.gain.value = volume;
      monitorGain.gain.value = monitor ? 1 : 0;
      ctxRef.current = ctx;
      gainRef.current = gain;
      monitorGainRef.current = monitorGain;
      destRef.current = dest;
      radioStreamRef.current = dest.stream;
      // Ses çubukları yayına giden gerçek sesi (müzik, şoför ve yolcu konuşması) çizer.
      try {
        const meter = ctx.createAnalyser();
        meter.fftSize = 128;
        meter.smoothingTimeConstant = 0.7;
        const meterIn = ctx.createGain();
        meterIn.connect(meter);
        meterInRef.current = meterIn;
        ctx.createMediaStreamSource(dest.stream).connect(meterIn);
        setAnalyser(meter);
      } catch {
        /* ölçüm yoksa hazır animasyon oynar */
      }
      // #23: yayın kaynağı yeni oluştu → mevcut tüm yolculara hemen çağrı at.
      window.setTimeout(() => callEveryone(true), 0);
    }
    void ctxRef.current.resume();
  };

  // #21: her play/jingle'da yeniden peer.call yapmak yolcuya çift ses veriyordu.
  // Peer başına tek aktif çağrı tutulur; force=true yalnızca yayın kaynağı
  // değiştiğinde (yeni MediaStream) kullanılır.
  const callEveryone = (force = false) => {
    const peer = peerRef.current;
    const stream = radioStreamRef.current;
    if (!peer || !stream) return;
    connectionsRef.current.forEach((c) => {
      if (!c.open) return;
      if (force) callPeer(peer, c.peer, stream);
      else ensureCall(peer, c.peer, stream);
    });
  };

  const requestTitle = (r: SongRequest) => `${r.title} · ${riderLabel(r).toUpperCase()} İSTEĞİ`;

  const requestRiderLine = (r: SongRequest) => `· ${riderLabel(r).toUpperCase()} İSTEĞİ`;

  const sendState = (isPlaying: boolean, idx: number) => {
    const req = nowRequestRef.current;
    broadcast({
      type: "radio",
      playing: isPlaying,
      title: req ? req.title : (tracksRef.current[idx]?.name ?? null),
      rider: req ? `${riderLabel(req).toUpperCase()} İSTEĞİ` : null,
      index: idx,
      total: tracksRef.current.length,
      station: stationRef.current,
      ts: Date.now(),
    });
  };

  const playIndex = async (idx: number) => {
    const list = tracksRef.current;
    if (list.length === 0) return;
    const safe = ((idx % list.length) + list.length) % list.length;
    ensureGraph();
    // Çalan bir istek varken normal listeye geçildiyse o istek tüketilmiş sayılır.
    if (nowRequestRef.current) consumeRequestRef.current(nowRequestRef.current);
    nowRequestRef.current = null;
    setNowRequest(null);
    const el = audioRef.current!;
    const track = list[safe]!;
    if (el.src !== track.url) el.src = track.url;
    // Kopma/yenileme sonrası: aynı parça yarıda kalmışsa kaldığı saniyeden başlar.
    const resume =
      libResumeRef.current && libResumeRef.current.trackId === track.id
        ? libResumeRef.current
        : null;
    libResumeRef.current = null;
    if (resume && resume.position > LIBRARY_REWIND_SEC) {
      const at = Math.max(0, resume.position - LIBRARY_REWIND_SEC);
      const seek = () => {
        try {
          el.currentTime = at;
        } catch {
          /* ignore */
        }
      };
      if (el.readyState >= 1) seek();
      else el.addEventListener("loadedmetadata", seek, { once: true });
    }
    try {
      wantPlayRef.current = true;
      await el.play();
      setIndex(safe);

      setPlaying(true);
      setNowPlaying(track.name);
      setPlaybackState(true);
      callEveryone();
      sendState(true, safe);
      setErr(null);
      void saveLibraryState(stationRef.current, {
        trackId: track.id,
        index: safe,
        position: resume ? Math.max(0, resume.position - LIBRARY_REWIND_SEC) : 0,
        ts: Date.now(),
      });
    } catch {
      setErr("Çalma başlatılamadı. Ekrana bir kez dokunup tekrar deneyin.");
    }
  };
  const playIndexRef = useRef(playIndex);
  playIndexRef.current = playIndex;

  const next = () => void playIndex(indexRef.current + 1);
  const prev = () => void playIndex(indexRef.current - 1);

  /** Anons/jingle çalarken müziği kıs, bitince geri aç. */
  const duck = (on: boolean) => {
    const el = audioRef.current;
    if (el) el.volume = on ? 0.12 : 1;
  };

  // Two directions use separate media calls: passenger speech never enters the public broadcast.
  const talkAbortRef = useRef<AbortController | null>(null);
  const talkingRef = useRef(false);
  const talkTimerRef = useRef<number | null>(null);
  const duckTimerRef = useRef<number | null>(null);
  const incomingRef = useRef<MediaConnection | null>(null);
  const incomingStopRef = useRef<(() => void) | null>(null);
  // Chrome/iOS give silence for a remote WebRTC stream played only through Web Audio,
  // so passenger speech plays through a real audio element.
  const incomingAudioRef = useRef<HTMLAudioElement | null>(null);
  const [talking, setTalking] = useState(false);
  const [openingTalk, setOpeningTalk] = useState(false);
  const [receiving, setReceiving] = useState<string | null>(null);
  const [receiveBlocked, setReceiveBlocked] = useState(false);
  const [listenReady, setListenReady] = useState(false);
  const [micErr, setMicErr] = useState<string | null>(null);

  const enableTelsizListening = async () => {
    try {
      ensureGraph();
      await ctxRef.current!.resume();
      const el = incomingAudioRef.current;
      if (el?.srcObject) await el.play();
      const ready = ctxRef.current!.state === "running";
      setListenReady(ready);
      setReceiveBlocked(!ready);
      if (ready) setMicErr(null);
      else setMicErr("Telsiz sesi açılamadı. Ekrana bir kez dokunun.");
      return ready;
    } catch {
      setMicErr("Telsiz sesi açılamadı. Ekrana bir kez dokunun.");
      return false;
    }
  };

  /** Kapanış sesi bittikten sonra müzik eski seviyesine döner (hat hâlâ boşsa). */
  const releaseDuck = (delayMs: number) => {
    if (duckTimerRef.current) clearTimeout(duckTimerRef.current);
    duckTimerRef.current = window.setTimeout(() => {
      duckTimerRef.current = null;
      if (!incomingRef.current && !talkAbortRef.current) duck(false);
    }, delayMs);
  };

  const stopTalk = () => {
    talkAbortRef.current?.abort();
    talkAbortRef.current = null;
    if (talkTimerRef.current) clearTimeout(talkTimerRef.current);
    talkTimerRef.current = null;
    setOpeningTalk(false);
    setTalking(false);
    setTelsizMicrophoneActive(false);
    const wasPrivate = privateOutRef.current !== null;
    privateCallRef.current?.close();
    privateCallRef.current = null;
    privateOutRef.current?.disconnect();
    privateOutRef.current = null;
    if (!talkingRef.current) return;
    talkingRef.current = false;
    onSpeaker?.({ type: "telsiz-speaker", who: null, ts: Date.now() });
    const ctx = ctxRef.current;
    if (ctx && gainRef.current) {
      // Özel kanalda kapanış bipini yolcu kendi cihazında çalar; şoför de kendi hoparlöründe duyar.
      if (wasPrivate) telsizCue(ctx, ctx.destination, true);
      else telsizCue(ctx, gainRef.current, true);
    }
    releaseDuck(TELSIZ_CLOSE_MS);
  };

  const startTalk = async () => {
    if (!active || talkAbortRef.current || incomingRef.current) return;
    const controller = new AbortController();
    talkAbortRef.current = controller;
    setOpeningTalk(true);
    setMicErr(null);
    try {
      ensureGraph();
      const ctx = ctxRef.current!;
      const target = targetRef.current;
      // Kapatmayı unutursa: konuşmadan sonra 4 sn sessizlikte mandal kendiliğinden kapanır.
      const silence = initialSilenceState();
      const onLevel = (rms: number) => {
        if (!talkingRef.current || talkAbortRef.current !== controller) return;
        if (!ingestMicLevel(silence, rms, performance.now())) return;
        stopTalk();
        setMicErr("Sessizlik algılandı, telsiz kendiliğinden kapandı.");
      };
      if (target) {
        // Özel kanal: şoförün sesi yayına karışmaz, yalnız seçili yolcuya ayrı bir çağrıyla gider.
        const peer = peerRef.current;
        if (!peer) throw new Error("Bağlantı yok");
        const out = ctx.createMediaStreamDestination();
        privateOutRef.current = out;
        await openTelsizMicrophone(ctx, out, controller.signal, onLevel);
        if (controller.signal.aborted) return;
        // Özel konuşmada da çubuklar şoförün gerçek sesiyle dalgalanır.
        if (meterInRef.current) ctx.createMediaStreamSource(out.stream).connect(meterInRef.current);
        privateCallRef.current =
          peer.call(target, out.stream, { metadata: { type: "telsiz-private" } }) ?? null;
        telsizCue(ctx, out);
      } else {
        await openTelsizMicrophone(ctx, destRef.current!, controller.signal, onLevel);
        if (controller.signal.aborted) return;
        duck(true);
        callEveryone();
        telsizCue(ctx, gainRef.current!);
      }
      talkingRef.current = true;
      onSpeaker?.({ type: "telsiz-speaker", who: "driver", ts: Date.now() }, target ?? undefined);
      setTalking(true);
      setTelsizMicrophoneActive(true);
      setOpeningTalk(false);
      talkTimerRef.current = window.setTimeout(() => {
        stopTalk();
        setMicErr("30 saniye doldu. Yeniden basarak konuşabilirsin.");
      }, TELSIZ_MAX_MS);
    } catch {
      if (controller.signal.aborted) return;
      stopTalk();
      setMicErr("Mikrofon açılamadı. Tarayıcının mikrofon iznini kontrol et.");
    }
  };

  const telsizPeer = peerRef.current;
  useEffect(() => {
    if (!telsizPeer) return;
    const receiveCall = (call: MediaConnection) => {
      const conn = Array.from(connectionsRef.current).find((c) => c.open && c.peer === call.peer);
      if (call.metadata?.type !== "telsiz" || !conn) {
        call.close();
        return;
      }
      if (!canReceiveTelsiz(true, !!talkAbortRef.current, !!incomingRef.current)) {
        conn.send({ type: "telsiz", status: "busy" });
        call.close();
        return;
      }
      incomingRef.current = call;
      // Yolcu sesi bütün servise duyurulur; yolcu kaptanla özel hattı seçtiyse ya da
      // şoför o yolcuyu özel kanala aldıysa yalnız şoför duyar.
      const askedPrivate = call.metadata?.private === true;
      const isPublic = riderSpeechIsPublic(targetRef.current, call.peer, askedPrivate);
      // Özel arayan yolcuya cevap da özel gitsin: şoförün kanalı o yolcuya geçer.
      if (askedPrivate) setTargetPeer(call.peer);
      let mix: MediaStreamAudioSourceNode | null = null;
      let meterTap: MediaStreamAudioSourceNode | null = null;
      let player: HTMLAudioElement | null = null;
      let heard = false;
      let done = false;
      let audioContext: AudioContext | null = null;
      const audioStateChanged = () => {
        if (done || !audioContext) return;
        const ready = audioContext.state === "running";
        setListenReady(ready);
        setReceiveBlocked(!ready);
      };
      const end = () => {
        if (done) return;
        done = true;
        clearTimeout(timeout);
        incomingRef.current = null;
        incomingStopRef.current = null;
        if (player) {
          player.pause();
          player.srcObject = null;
          if (incomingAudioRef.current === player) incomingAudioRef.current = null;
        }
        audioContext?.removeEventListener("statechange", audioStateChanged);
        mix?.disconnect();
        mix = null;
        meterTap?.disconnect();
        meterTap = null;
        call.close();
        setReceiving(null);
        if (heard) onSpeaker?.({ type: "telsiz-speaker", who: null, ts: Date.now() });
        setReceiveBlocked(false);
        const ctx = ctxRef.current;
        if (heard && ctx?.state === "running") {
          telsizCue(ctx, ctx.destination, true);
          // Genel kanalda diğer yolcular da kapanış "dı-lı-lı" sesini duyar.
          if (isPublic && destRef.current) telsizCue(ctx, destRef.current, true);
        }
        releaseDuck(heard ? TELSIZ_CLOSE_MS : 0);
      };
      const timeout = window.setTimeout(end, TELSIZ_MAX_MS + 8000);
      incomingStopRef.current = end;
      call.on("stream", (stream) => {
        if (done) return;
        try {
          ensureGraph();
          const ctx = ctxRef.current!;
          audioContext = ctx;
          ctx.addEventListener("statechange", audioStateChanged);
          player = new Audio();
          player.autoplay = true;
          player.setAttribute("playsinline", "");
          player.srcObject = stream;
          player.volume = 1;
          incomingAudioRef.current = player;
          void player.play().catch(() => {
            if (!done) setReceiveBlocked(true);
          });
          heard = true;
          telsizCue(ctx, ctx.destination);
          duck(true);
          // Çubuklar konuşan yolcunun gerçek sesiyle dalgalanır (özel kanalda da).
          if (meterInRef.current && !isPublic) {
            meterTap = ctx.createMediaStreamSource(stream);
            meterTap.connect(meterInRef.current);
          }
          if (isPublic && destRef.current) {
            // Diğer yolculara açılış mandalı ve cızırtısı da gider.
            telsizCue(ctx, destRef.current);
            // Ses yukarıdaki oynatıcıya da bağlı olduğu için Web Audio'da sessiz kalmaz.
            mix = ctx.createMediaStreamSource(stream);
            mix.connect(destRef.current);
            callEveryone();
          }
          const callerLabel =
            typeof call.metadata?.label === "string" ? call.metadata.label.slice(0, 60) : "Yolcu";
          setReceiving(askedPrivate ? `${callerLabel} · ÖZEL` : callerLabel);
          onSpeaker?.(
            {
              type: "telsiz-speaker",
              who: "rider",
              name: typeof call.metadata?.name === "string" ? call.metadata.name.slice(0, 40) : "",
              stop: typeof call.metadata?.stop === "string" ? call.metadata.stop.slice(0, 60) : "",
              ts: Date.now(),
            },
            isPublic ? undefined : call.peer,
          );
          audioStateChanged();
          void ctx
            .resume()
            .then(audioStateChanged)
            .catch(() => setReceiveBlocked(true));
          if (conn.open) conn.send({ type: "telsiz", status: "ready" });
          stream
            .getTracks()
            .forEach((track) => track.addEventListener("ended", end, { once: true }));
        } catch {
          end();
        }
      });
      call.on("close", end);
      call.on("error", end);
      conn.on("close", end);
      call.on("close", () => conn.off("close", end));
      try {
        call.answer();
      } catch {
        end();
      }
    };
    telsizPeer.on("call", receiveCall);
    return () => {
      telsizPeer.off("call", receiveCall);
      incomingStopRef.current?.();
    };
  }, [telsizPeer]);

  useEffect(() => {
    const hidden = () => {
      if (document.hidden) stopTalk();
    };
    window.addEventListener("blur", stopTalk);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("blur", stopTalk);
      document.removeEventListener("visibilitychange", hidden);
      talkAbortRef.current?.abort();
      if (talkTimerRef.current) clearTimeout(talkTimerRef.current);
      if (duckTimerRef.current) clearTimeout(duckTimerRef.current);
      incomingStopRef.current?.();
    };
  }, []);

  /**
   * #5: Anons/jingle sesleri internetten gelir. Bağlantı yoksa ya da yavaşsa
   * beklemeden vazgeçilir; müzik yerel dosyadan kesintisiz devam eder.
   */
  const loadVoice = async (ctx: AudioContext, url: string) => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      throw new Error("offline");
    }
    return await Promise.race([
      loadBuffer(ctx, url),
      new Promise<never>((_, reject) =>
        window.setTimeout(() => reject(new Error("timeout")), 4000),
      ),
    ]);
  };

  const runJingle = async (url: string, soft: boolean, label: string) => {
    if (busyRef.current) return;
    ensureGraph();
    const ctx = ctxRef.current!;
    const out = gainRef.current!;
    busyRef.current = true;
    setOnAir(label);
    // Teypte jingle/anons adı görünmez; çalan müziğin adı ekranda kalır.
    duck(true);
    callEveryone();
    broadcast({
      type: "radio",
      playing: true,
      // Teypte/kilit ekranında müzik adı kalsın; jingle etiketi gönderilmez.
      title: tracksRef.current[indexRef.current]?.name ?? null,
      rider: null,
      index: indexRef.current,
      total: tracksRef.current.length,
      station: stationRef.current,
      ts: Date.now(),
    });
    try {
      const buf = await loadVoice(ctx, url);
      await playJingle(ctx, out, { voice: buf, soft });
      setErr(null);
    } catch {
      // Ses indirilemediyse (internet yok) en azından müzikal jingle çalsın.
      await playJingle(ctx, out, { voice: null, soft, bedDuration: 3.2 });
      setErr("Anons sesi indirilemedi; sadece jingle çalındı.");
    }
    duck(false);
    setOnAir(null);
    busyRef.current = false;
    const stillPlaying = !audioRef.current?.paused;
    setNowPlaying(tracksRef.current[indexRef.current]?.name ?? null);
    setPlaybackState(stillPlaying);
    sendState(stillPlaying, indexRef.current);
  };

  /** Tek bir ses tamponunu yayın hattından çalar (jingle dokusu olmadan). */
  const playVoiceBuffer = (ctx: AudioContext, out: AudioNode, buf: AudioBuffer) =>
    new Promise<void>((resolve) => {
      const g = ctx.createGain();
      g.gain.value = 1.25;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(g).connect(out);
      src.onended = () => resolve();
      src.start();
      // Bazı tarayıcılarda onended gelmezse emniyet zamanlayıcısı.
      window.setTimeout(() => resolve(), (buf.duration + 1) * 1000);
    });

  /**
   * Durak anonsu: ilk ses jingle dokusuyla girer, arkasından gelen sesler
   * (ör. esprili kapanış) araya jingle koymadan peş peşe çalar.
   */
  const runAnnouncement = async (a: RadioAnnouncement) => {
    if (busyRef.current) return false;
    ensureGraph();
    const ctx = ctxRef.current!;
    const out = gainRef.current!;
    busyRef.current = true;
    setOnAir(a.label);
    duck(true);
    callEveryone();
    broadcast({
      type: "radio",
      playing: true,
      title: tracksRef.current[indexRef.current]?.name ?? null,
      rider: null,
      index: indexRef.current,
      total: tracksRef.current.length,
      station: stationRef.current,
      ts: Date.now(),
    });
    try {
      const [first, ...rest] = a.urls;
      const buf = first ? await loadVoice(ctx, first) : null;
      await playJingle(ctx, out, { voice: buf, soft: a.soft ?? false, bedDuration: 2.6 });
      for (const url of rest) {
        const extra = await loadVoice(ctx, url);
        await playVoiceBuffer(ctx, out, extra);
      }
      setErr(null);
    } catch {
      setErr("Durak anonsu sesi çalınamadı.");
    }
    duck(false);
    setOnAir(null);
    busyRef.current = false;
    const stillPlaying = !audioRef.current?.paused;
    setNowPlaying(tracksRef.current[indexRef.current]?.name ?? null);
    setPlaybackState(stillPlaying);
    sendState(stillPlaying, indexRef.current);
    return true;
  };
  const runAnnouncementRef = useRef(runAnnouncement);
  runAnnouncementRef.current = runAnnouncement;

  /** Sırada bekleyen durak anonsları (şarkı aralarında yayına girer). */
  const announceQueueRef = useRef<RadioAnnouncement[]>([]);

  /** Sıradaki anonsu çalar; sıra boşsa false döner. */
  const drainAnnouncements = async () => {
    let played = false;
    while (announceQueueRef.current.length > 0) {
      const a = announceQueueRef.current.shift()!;
      const ok = await runAnnouncementRef.current(a);
      played = played || ok;
    }
    return played;
  };
  const drainAnnouncementsRef = useRef(drainAnnouncements);
  drainAnnouncementsRef.current = drainAnnouncements;

  // Dışarıdan (durak mantığı veya test düğmeleri) gelen anonsları sıraya alır.
  useEffect(
    () =>
      onRadioAnnouncement((a) => {
        if (announceQueueRef.current.some((q) => q.id === a.id)) return;
        announceQueueRef.current.push(a);
        const el = audioRef.current;
        // Yayın boşsa ya da "hemen" işaretliyse şarkı bitişini bekleme.
        if (!busyRef.current && (a.immediate || !el || el.paused)) {
          void drainAnnouncementsRef.current();
        }
      }),
    [],
  );

  /** İstek şarkısı anonsu: hazır mp3 ("Elektro Radyo, istek üzerine çalıyor"). */
  const announceRequest = async (req: SongRequest) => {
    ensureGraph();
    const ctx = ctxRef.current!;
    const out = gainRef.current!;
    busyRef.current = true;
    setOnAir(`🎧 İSTEK · ${riderLabel(req)}`);
    duck(true);
    callEveryone();
    try {
      const buf = await loadVoice(ctx, requestAnnouncementUrl());
      await playJingle(ctx, out, { voice: buf, soft: false });
    } catch {
      // Anons sesi indirilemezse en azından jingle çalsın.
      await playJingle(ctx, out, { voice: null, soft: false, bedDuration: 2.6 });
    }
    duck(false);
    busyRef.current = false;
  };

  /** Yolcu isteğini anonsla birlikte yayına alır. */
  const playRequest = async (req: SongRequest) => {
    // Bu parça daha önce çalınıp bitmişse bir daha yayına alınmaz.
    if (playedRef.current.has(req.id)) {
      consumeRequestRef.current(req);
      return;
    }
    setQueue((prev) => prev.filter((r) => r.id !== req.id));
    queueRef.current = queueRef.current.filter((r) => r.id !== req.id);
    // Kopma sonrası devam: aynı parça yarıda kalmışsa anonsu tekrarlamayız,
    // birkaç saniye geri sarıp kaldığı yerden başlatırız.
    const resume = resumeRef.current?.id === req.id ? resumeRef.current : null;
    resumeRef.current = null;
    setResumeId(null);
    if (!resume) await announceRequest(req);
    ensureGraph();
    const el = audioRef.current!;
    el.src = req.url;
    if (resume) {
      const at = Math.max(0, resume.position - RESUME_REWIND_SEC);
      const seek = () => {
        try {
          el.currentTime = at;
        } catch {
          /* ignore */
        }
      };
      if (el.readyState >= 1) seek();
      else el.addEventListener("loadedmetadata", seek, { once: true });
    }
    try {
      wantPlayRef.current = true;
      await el.play();
      nowRequestRef.current = req;

      setNowRequest(req);
      setPlaying(true);
      setNowPlaying(requestTitle(req));
      setPlaybackState(true);
      callEveryone();
      sendState(true, indexRef.current);
      setOnAir(null);
      setErr(null);
    } catch {
      setOnAir(null);
      setErr("İstek şarkısı çalınamadı.");
    }
  };
  const playRequestRef = useRef(playRequest);
  playRequestRef.current = playRequest;

  /**
   * Kopma/yenileme sonrası elle basmadan devam: parçayı hemen başlatmayı dener.
   * Tarayıcı otomatik çalmayı engellerse ilk dokunuşta kendiliğinden başlar.
   */
  const autoResume = async (req: SongRequest) => {
    const el = audioRef.current;
    if (busyRef.current || (el && !el.paused)) return;
    // Otomatik çalma engellenirse aynı andan devam edebilmek için notu saklarız.
    const snapshot = resumeRef.current;
    await playRequestRef.current(req);
    if (audioRef.current && !audioRef.current.paused) return;
    setErr("Devam için ekrana bir kez dokunun.");
    const retry = () => {
      window.removeEventListener("pointerdown", retry);
      window.removeEventListener("keydown", retry);
      const cur = audioRef.current;
      if (busyRef.current || (cur && !cur.paused)) return;
      if (snapshot?.id === req.id) {
        resumeRef.current = snapshot;
        setResumeId(req.id);
      }
      void playRequestRef.current(req);
    };
    window.addEventListener("pointerdown", retry, { once: true });
    window.addEventListener("keydown", retry, { once: true });
  };

  /** Şarkı bittiğinde: istek sırası → jingle → sıradaki parça. */
  const afterTrack = async () => {
    if (nowRequestRef.current) {
      // Sonuna kadar çaldı → kalıcı işaret koy, kaydı ve devam notunu temizle.
      consumeRequestRef.current(nowRequestRef.current);
      void clearProgress();
      nowRequestRef.current = null;
      setNowRequest(null);
    } else {
      playedCountRef.current += 1;
    }
    if (stationRef.current === "enterasan") {
      await drainAnnouncementsRef.current();
      await runJingle(stationJingleUrl("enterasan"), false, stationOf("enterasan").jingleLabel);
    }
    const pending = queueRef.current[0];
    if (autoRequestsRef.current && pending) {
      await playRequest(pending);
      return;
    }
    // Durak anonsları jingle'dan önceliklidir; ikisi üst üste binmez.
    const announced = await drainAnnouncementsRef.current();
    const every = Math.max(1, jingleEveryRef.current);
    if (
      stationRef.current !== "enterasan" &&
      shouldPlayStationJingle(
        stationRef.current,
        playedCountRef.current,
        every,
        announced,
        jingleOnRef.current,
      )
    ) {
      await runJingle(
        stationJingleUrl(stationRef.current),
        false,
        stationOf(stationRef.current).jingleLabel,
      );
    }
    next();
  };
  const afterTrackRef = useRef(afterTrack);
  afterTrackRef.current = afterTrack;

  // Kopma/yenileme sonrası: kalıcı depodaki istekleri sıraya geri koy,
  // yarıda kalan parçayı listenin başına al.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [songs, progress, playedIds] = await Promise.all([
        listSongs(),
        loadProgress(),
        listPlayedIds(),
      ]);
      if (cancelled) return;
      playedIds.forEach((id) => playedRef.current.add(id));
      // Daha önce çalınmış parçalar geri yüklenmez, kalıntı kayıtları silinir.
      const pending = songs.filter((s) => {
        if (!playedRef.current.has(s.id)) return true;
        void deleteSong(s.id);
        return false;
      });
      if (pending.length === 0) {
        if (progress && playedRef.current.has(progress.id)) void clearProgress();
        return;
      }
      const restored: SongRequest[] = pending.map((s) => ({
        id: s.id,
        title: s.title,
        rider: s.rider,
        stopName: s.stopName,
        url: URL.createObjectURL(s.blob),
        peerId: s.peerId,
        ts: s.ts,
      }));
      const half =
        progress && progress.position > RESUME_REWIND_SEC
          ? restored.find((r) => r.id === progress.id)
          : undefined;
      if (half && progress) {
        resumeRef.current = progress;
        setResumeId(half.id);
      } else {
        void clearProgress();
      }
      const ordered = half ? [half, ...restored.filter((r) => r.id !== half.id)] : restored;
      setQueue((prev) => {
        const have = new Set(prev.map((r) => r.id));
        const merged = [...prev, ...ordered.filter((r) => !have.has(r.id))];
        queueRef.current = merged;
        return merged;
      });
      // Şoför elle basmasın: yayın boştaysa yarıda kalan parça hemen devam etsin.
      const target = ordered[0];
      if (target && autoRequestsRef.current) void autoResume(target);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Çalan istek parçasının anını birkaç saniyede bir not et.
  useEffect(() => {
    const id = window.setInterval(() => {
      const req = nowRequestRef.current;
      const el = audioRef.current;
      if (!el || el.paused || busyRef.current) return;
      if (req) {
        void saveProgress({ id: req.id, position: el.currentTime, ts: Date.now() });
        return;
      }
      // Şoför listesi: o an çalan parça ve kaldığı saniye de kalıcı olarak not edilir.
      const track = tracksRef.current[indexRef.current];
      if (!track) return;
      void saveLibraryState(stationRef.current, {
        trackId: track.id,
        index: indexRef.current,
        position: el.currentTime,
        ts: Date.now(),
      });
    }, 3000);
    return () => window.clearInterval(id);
  }, []);

  /**
   * Bir istasyonun çalma listesini depodan yükler: eski listenin nesne
   * adreslerini bırakır, o istasyonun parçalarını ve kaldığı yeri geri koyar.
   */
  const loadStationTracks = async (id: StationId) => {
    const [stored, state] = await Promise.all([listTracks(id), loadLibraryState(id)]);
    tracksRef.current.forEach((t) => {
      try {
        URL.revokeObjectURL(t.url);
      } catch {
        /* ignore */
      }
    });
    const restored: Track[] = stored.map((s) => ({
      id: s.id,
      name: s.name,
      url: URL.createObjectURL(s.blob),
    }));
    tracksRef.current = restored;
    setTracks(restored);
    const at = state ? restored.findIndex((t) => t.id === state.trackId) : -1;
    const startIndex = at >= 0 ? at : 0;
    indexRef.current = startIndex;
    setIndex(startIndex);
    libResumeRef.current = state && at >= 0 ? state : null;
    return { state, at, startIndex };
  };
  const loadStationTracksRef = useRef(loadStationTracks);
  loadStationTracksRef.current = loadStationTracks;

  /**
   * İstasyon değişimi: müzik durur, yeni istasyonun listesi ve kaldığı yer
   * yüklenir. Telsiz seçilirse müzik çalmaz, yalnızca anons hattı açık kalır.
   */
  const switchStation = async (id: StationId) => {
    if (id === stationRef.current || busyRef.current) return;
    const el = audioRef.current;
    if (el && !el.paused) el.pause();
    wantPlayRef.current = false;
    setPlaying(false);
    setPlaybackState(false);
    stationRef.current = id;
    setStation(id);
    await loadStationTracksRef.current(id);
    sendState(false, indexRef.current);
    setErr(null);
    if (id === "enterasan") {
      await runJingle(stationJingleUrl(id), false, stationOf(id).jingleLabel);
    }
  };

  // Açılışta: cihazda saklı çalma listesini geri yükle, kaldığı yerden devam et.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { state, at, startIndex } = await loadStationTracksRef.current(stationRef.current);
      if (cancelled) return;
      // Yolcu isteği yayına girdiyse ya da bir şey çalıyorsa araya girilmez.
      const el = audioRef.current;
      if (nowRequestRef.current || busyRef.current || (el && !el.paused)) return;
      if (!state || at < 0 || state.position <= 0) return;
      await playIndexRef.current(startIndex);
      const cur = audioRef.current;
      if (cur && !cur.paused) return;
      // Tarayıcı otomatik çalmayı engellerse ilk dokunuşta devam eder.
      setErr("Devam için ekrana bir kez dokunun.");
      const snapshot = state;
      const retry = () => {
        window.removeEventListener("pointerdown", retry);
        window.removeEventListener("keydown", retry);
        const now = audioRef.current;
        if (nowRequestRef.current || busyRef.current || (now && !now.paused)) return;
        libResumeRef.current = snapshot;
        void playIndexRef.current(startIndex);
      };
      window.addEventListener("pointerdown", retry, { once: true });
      window.addEventListener("keydown", retry, { once: true });
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Yolculardan P2P ile gelen istek şarkıları
  useEffect(
    () =>
      onSongRequest((req) => {
        // Aynı istek daha önce çalınmışsa (veya sırada duruyorsa) tekrar eklenmez.
        if (playedRef.current.has(req.id)) {
          void deleteSong(req.id);
          return;
        }
        if (queueRef.current.some((r) => r.id === req.id) || nowRequestRef.current?.id === req.id)
          return;
        setQueue((prev) => [...prev, req]);
        queueRef.current = [...queueRef.current, req];
        const conn = Array.from(connectionsRef.current).find((c) => c.peer === req.peerId);
        try {
          conn?.send({
            type: "song-ack",
            id: req.id,
            ok: true,
            queue: queueRef.current.length,
            ts: Date.now(),
          } as SongAckPayload);
        } catch {
          /* ignore */
        }
        const el = audioRef.current;
        // Yayın boştaysa isteği hemen yayına al
        if (autoRequestsRef.current && !busyRef.current && (!el || el.paused)) {
          void playRequestRef.current(req);
        }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const playHourAnnouncement = async () => {
    await runJingle(hourAnnouncementUrl(), true, "🕐 SAAT ANONSU");
  };

  // Saat başı anonsu (yayın açıkken)
  useEffect(() => {
    const id = window.setInterval(() => {
      const h = new Date().getHours();
      if (h === lastHourRef.current) return;
      lastHourRef.current = h;
      if (hourlyOn && !busyRef.current) void playHourAnnouncement();
    }, 20000);
    return () => window.clearInterval(id);
  }, [hourlyOn]);

  const toggle = () => {
    const el = audioRef.current;
    if (!el || !el.src) {
      void playIndex(indexRef.current);
      return;
    }
    if (el.paused) {
      wantPlayRef.current = true;
      void el.play();
      setPlaying(true);
      setPlaybackState(true);
      callEveryone();
      sendState(true, indexRef.current);
    } else {
      wantPlayRef.current = false;
      el.pause();
      setPlaying(false);
      setPlaybackState(false);
      sendState(false, indexRef.current);
    }
  };

  /**
   * #5/#6 Kesintisiz yerel çalma bekçisi.
   * Ses öğesi ve AudioContext hiç sıfırlanmaz; sadece askıya alınmışsa
   * uyandırılır. Bağlantı kopması/yeniden bağlanma ses akışına dokunmaz.
   */
  useEffect(() => {
    const revive = () => {
      if (!wantPlayRef.current || busyRef.current) return;
      const ctx = ctxRef.current;
      if (ctx && ctx.state !== "running") void ctx.resume();
      const el = audioRef.current;
      if (el && el.src && el.paused) {
        const p = el.play();
        if (p) p.catch(() => undefined);
      }
    };
    const onPause = () => window.setTimeout(revive, 60);
    const events = ["pause", "stalled", "suspend", "waiting"] as const;
    let bound: HTMLAudioElement | null = null;
    const bind = () => {
      const el = audioRef.current;
      if (!el || bound === el) return;
      bound = el;
      events.forEach((e) => el.addEventListener(e, onPause));
    };
    bind();
    const id = window.setInterval(() => {
      bind();
      revive();
    }, 1000);

    window.addEventListener("online", revive);
    window.addEventListener("offline", revive);
    window.addEventListener("pageshow", revive);
    document.addEventListener("visibilitychange", revive);
    return () => {
      window.clearInterval(id);
      if (bound) events.forEach((e) => bound!.removeEventListener(e, onPause));
      window.removeEventListener("online", revive);
      window.removeEventListener("offline", revive);
      window.removeEventListener("pageshow", revive);
      document.removeEventListener("visibilitychange", revive);
    };
  }, []);

  const hardwareActions = useRef({
    toggle: () => {},
    stop: () => {},
    next: () => {},
    prev: () => {},
    channelNext: () => {},
  });
  hardwareActions.current = {
    toggle: () => {
      if (talkAbortRef.current) stopTalk();
      else void startTalk();
    },
    stop: stopTalk,
    // Servis dışında ileri/geri ok müziği değiştirir.
    next,
    prev,
    // Servis sürerken ileri ok müziği atlamaz; telsiz kanalını sıradaki yolcuya devreder.
    channelNext: () => {
      const picked = stepTelsizChannel(1);
      setChannelFlash(channelLine(picked));
      if (channelFlashTimerRef.current) clearTimeout(channelFlashTimerRef.current);
      channelFlashTimerRef.current = window.setTimeout(() => {
        channelFlashTimerRef.current = null;
        setChannelFlash(null);
      }, 2500);
    },
  };
  // Mandal açıkken (şoför ya da yolcu) teyp ekranı ve bildirim kartı şarkı adı yerine hattı gösterir;
  // kapanış sesi bitince çalan şarkının adına döner.
  const screen =
    telsizScreen({ talking, receiving, channel }) ??
    (channelFlash ? { title: channelFlash, artist: "Telsiz kanalı" } : null);
  const screenKey = screen ? `${screen.title}|${screen.artist}` : "";
  useEffect(() => {
    if (screen) {
      setTelsizDisplay(screen);
      return;
    }
    const id = window.setTimeout(() => setTelsizDisplay(null), TELSIZ_CLOSE_MS);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screenKey]);
  useEffect(
    () => () => {
      if (channelFlashTimerRef.current) clearTimeout(channelFlashTimerRef.current);
      setTelsizDisplay(null);
    },
    [],
  );
  // Yayın başlar başlamaz araç tuşları bağlanır: geri ok telsiz mandalı, ileri ok sıradaki kanal.
  useEffect(() => {
    if (!active) {
      setMediaHandlers({
        next: () => hardwareActions.current.next(),
        prev: () => hardwareActions.current.prev(),
      });
      return () => setMediaHandlers({});
    }
    // Konum 0. saniyede tutulur ki teyp geri tuşunda şarkıyı başa sarmasın, sinyal telefona ulaşsın.
    const release = holdPositionAtStart(() => {
      const el = audioRef.current;
      return el ? { duration: el.duration, position: el.currentTime } : null;
    });
    const unbind = bindTelsizHardware({
      toggle: () => hardwareActions.current.toggle(),
      stop: () => hardwareActions.current.stop(),
      next: () => hardwareActions.current.channelNext(),
      onSignal: setHardwareSignal,
    });
    return () => {
      unbind();
      release();
    };
  }, [active]);
  // Telsiz dinleme de yayınla birlikte kendiliğinden açılır. Tarayıcı sesi
  // engellerse (ör. otomatik başlatmada dokunuş yokken) ilk dokunuşta yeniden denenir.
  const enableListeningRef = useRef(enableTelsizListening);
  enableListeningRef.current = enableTelsizListening;
  useEffect(() => {
    if (!active) return;
    let done = false;
    const attempt = () => {
      if (done) return;
      void enableListeningRef.current().then((ready) => {
        if (!ready || done) return;
        done = true;
        window.removeEventListener("pointerdown", attempt);
      });
    };
    window.addEventListener("pointerdown", attempt);
    attempt();
    return () => {
      done = true;
      window.removeEventListener("pointerdown", attempt);
    };
  }, [active]);
  useEffect(() => {
    if (!active) stopTalk();
  }, [active]);

  // Durumu düzenli yayınla: sonradan bağlanan yolcu da doğru parçayı görsün
  useEffect(() => {
    const id = window.setInterval(() => {
      const el = audioRef.current;
      if (!el || !el.src) return;
      if (busyRef.current) return;
      sendState(!el.paused, indexRef.current);
    }, 5000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (gainRef.current) gainRef.current.gain.value = volume;
  }, [volume]);

  useEffect(() => {
    if (monitorGainRef.current) monitorGainRef.current.gain.value = monitor ? 1 : 0;
  }, [monitor]);

  useEffect(
    () => () => {
      audioRef.current?.pause();
      tracksRef.current.forEach((t) => URL.revokeObjectURL(t.url));
      radioStreamRef.current = null;
      void ctxRef.current?.close();
    },
    [],
  );

  const onFiles = (files: FileList | null) => {
    if (!files || files.length === 0) {
      setErr("Dosya seçilmedi. Telefonda 'Dosyalar' veya 'Ses' uygulamasından seçmeyi deneyin.");
      return;
    }
    // Mobilde f.type çoğu zaman boş gelir; sadece açıkça ses olmayanları eleriz.
    const list = Array.from(files);
    const rejected = list.filter(
      (f) =>
        (f.type &&
          !f.type.startsWith("audio/") &&
          !f.type.startsWith("application/octet-stream")) ||
        /\.(jpg|jpeg|png|gif|heic|webp|mp4|mov|pdf|txt|doc|docx|zip)$/i.test(f.name),
    );
    const accepted = list.filter((f) => !rejected.includes(f));
    const base = tracksRef.current.length;
    const added = accepted.map((f, i) => ({
      id: `${Date.now().toString(36)}-${i}-${Math.random().toString(36).slice(2, 8)}`,
      name: f.name.replace(/\.[^.]+$/, "") || "Parça",
      url: URL.createObjectURL(f),
      file: f,
      order: base + i,
    }));
    if (added.length === 0) {
      setErr(
        `Müzik bulunamadı (${list.length} dosya elendi). Telefonda MP3'leri "Dosyalar" uygulamasından seçin.`,
      );
      return;
    }
    setErr(rejected.length > 0 ? `${rejected.length} dosya ses olmadığı için atlandı.` : null);
    // Dosyalar cihazda saklanır: her açılışta yeniden seçmeye gerek kalmaz.
    void saveTracks(
      added.map((t) => ({
        id: t.id,
        name: t.name,
        order: t.order,
        mime: t.file.type || "audio/mpeg",
        ts: Date.now(),
        blob: t.file,
        station: stationRef.current,
      })),
    );
    const plain = added.map((t) => ({ id: t.id, name: t.name, url: t.url }));
    tracksRef.current = [...tracksRef.current, ...plain];
    setTracks((prev) => [...prev, ...plain]);
  };

  /** Listeden bir parçayı kalıcı olarak kaldırır. */
  const removeTrack = (id: string) => {
    const list = tracksRef.current;
    const gone = list.find((t) => t.id === id);
    const rest = list.filter((t) => t.id !== id);
    tracksRef.current = rest;
    setTracks(rest);
    void deleteTrack(id);
    void reorderTracks(rest.map((t) => t.id));
    if (gone) {
      try {
        URL.revokeObjectURL(gone.url);
      } catch {
        /* ignore */
      }
    }
    setIndex((i) => Math.max(0, Math.min(i, rest.length - 1)));
  };

  /** Kayıtlı tüm dosyaları ve devam notunu siler. */
  const clearLibrary = () => {
    audioRef.current?.pause();
    setPlaying(false);
    tracksRef.current.forEach((t) => {
      try {
        URL.revokeObjectURL(t.url);
      } catch {
        /* ignore */
      }
    });
    tracksRef.current = [];
    setTracks([]);
    setIndex(0);
    libResumeRef.current = null;
    void clearTracks(stationRef.current);
  };

  const current = tracks[index] ?? null;
  const talkOnly = stationOf(station).talkOnly;

  const radioState: RadioStatePayload = {
    type: "radio",
    playing,
    title: nowRequest?.title ?? current?.name ?? null,
    rider: nowRequest ? riderLabel(nowRequest) : null,
    index,
    total: tracks.length,
    station,
    ts: Date.now(),
  };
  const stationButtons = STATIONS.map((item) => (
    <button
      type="button"
      key={item.id}
      aria-pressed={item.id === station}
      onClick={() => void switchStation(item.id)}
      className={`min-h-8 min-w-0 flex-1 truncate rounded-full border px-2 text-[10px] font-bold ${item.id === station ? "border-primary text-primary" : "border-border text-muted-foreground"}`}
    >
      {item.short}
    </button>
  ));
  const stationChips = (
    <div className="mt-2 flex justify-center gap-2" aria-label="Radyo istasyonu">
      {stationButtons}
    </div>
  );
  return (
    <div className="relative h-full min-h-0">
      <PassengerRadio
        channelLabel={`CH ${channel.code} · ${channel.label}`}
        analyser={analyser}
        barsOn={playing || !!onAir || talking || receiving !== null}
        talkControls={
          <div>
            <div
              className="flex items-center justify-between gap-2"
              aria-label="Telsiz kanalı"
              onTouchStart={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => stepTelsizChannel(-1)}
                disabled={talking || channels.length < 2}
                aria-label="Önceki kanal"
                className="h-10 w-10 shrink-0 rounded-full border border-border text-lg font-black disabled:opacity-40"
              >
                ‹
              </button>
              <div className="min-w-0 text-center leading-tight">
                <div className="truncate text-sm font-black">
                  {channel.code} · {channel.label}
                </div>
                <div className="text-[10px] text-muted-foreground">
                  {channel.peerId ? "Özel konuşma: yalnız bu yolcu duyar" : "Herkes duyar"}
                </div>
              </div>
              <button
                type="button"
                onClick={() => stepTelsizChannel(1)}
                disabled={talking || channels.length < 2}
                aria-label="Sonraki kanal"
                className="h-10 w-10 shrink-0 rounded-full border border-border text-lg font-black disabled:opacity-40"
              >
                ›
              </button>
            </div>
            {stationChips}
            <p className="mt-2 text-center text-[11px] text-muted-foreground">
              {listeningCount} dinliyor
            </p>
          </div>
        }
        radio={radioState}
        live={playing || !!onAir}
        on={playing}
        streamOk={true}
        touched={true}
        volume={volume}
        onToggle={toggle}
        onVolume={setVolume}
        onSong={() => {}}
        songPct={null}
        songMsg={err}
        driver
        sideControl={
          <button
            type="button"
            onClick={() => setLibraryOpen(true)}
            aria-label="Müzik ve istek listesini aç"
            className="flex flex-col items-center gap-1 justify-self-start text-[11px] text-muted-foreground"
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-full border border-border bg-secondary/70 text-foreground">
              <Music className="h-5 w-5" />
            </span>
            Müzikler{queue.length > 0 ? ` · ${queue.length}` : ""}
          </button>
        }

        playNote={`${listeningCount} dinliyor`}
        playbackControls={
          // İstasyon kutuları müzik çalarken de ekranda kalır; ayrı satır açmadan parça oklarının arasında durur.
          <div
            className="mt-1 flex items-center gap-2 text-muted-foreground"
            onTouchStart={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={prev}
              disabled={!tracks.length}
              aria-label="Önceki parça"
              className="min-h-8 shrink-0 px-1 text-sm disabled:opacity-40"
            >
              ⏮
            </button>
            <div className="flex min-w-0 flex-1 gap-2" aria-label="Radyo istasyonu">
              {stationButtons}
            </div>
            <button
              type="button"
              onClick={next}
              disabled={!tracks.length}
              aria-label="Sonraki parça"
              className="min-h-8 shrink-0 px-1 text-sm disabled:opacity-40"
            >
              ⏭
            </button>
          </div>
        }
      >
        <div className="telsiz-body flex flex-col items-center px-5 pb-4 pt-3 text-center">
          <div
            role="status"
            className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
          >
            Telsiz ·{" "}
            {receiving
              ? `${receiving} konuşuyor`
              : talking
                ? "Yolcular sizi dinliyor"
                : openingTalk
                  ? "Mikrofon açılıyor…"
                  : "Hat hazır"}
          </div>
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
              disabled={!active || receiving !== null}
              aria-pressed={talking}
              aria-label="Basılı tut, yolculara seslen"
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
                void startTalk();
              }}
              onPointerUp={stopTalk}
              onPointerCancel={stopTalk}
              onLostPointerCapture={stopTalk}
              onContextMenu={(e) => e.preventDefault()}
              onKeyDown={(e) => {
                if ((e.key === " " || e.key === "Enter") && !e.repeat) {
                  e.preventDefault();
                  void startTalk();
                }
              }}
              onKeyUp={(e) => {
                if (e.key === " " || e.key === "Enter") {
                  e.preventDefault();
                  stopTalk();
                }
              }}
              onBlur={stopTalk}
            >
              <Mic className="h-9 w-9" />
            </button>
          </div>
          <p className="mt-2 text-sm font-semibold">
            {talking
              ? "Konuşun, bırakınca kapanır"
              : channel.peerId
                ? `Basılı tut, ${channel.label} ile konuş`
                : "Basılı tut, yolculara seslen"}
          </p>
          <p className="text-[10px] text-muted-foreground">
            {hardwareSignal
              ? `Son sinyal: ${hardwareSignal}`
              : active
                ? talkOnly
                  ? "Direksiyon geri ok: bir bas aç, tekrar bas kapat · ileri ok: kişi seç"
                  : "Direksiyon geri ok: bir bas aç, tekrar bas kapat · ileri ok: sonraki parça"
                : "Telsiz ve direksiyon tuşları yayın başlayınca kendiliğinden açılır"}
          </p>
          {(micErr || receiveBlocked) && (
            <p role="alert" className="text-xs text-destructive">
              {micErr ?? "Yolcu sesini duymak için ekrana bir kez dokunun."}
            </p>
          )}
        </div>
      </PassengerRadio>
      {libraryOpen && (
        <section
          className="radio-sheet"
          aria-label="Müzik ve istekler"
          onTouchStart={(e) => e.stopPropagation()}
        >
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold">Müzik ve istekler</h2>
            <button
              type="button"
              aria-label="Müzik listesini kapat"
              onClick={() => setLibraryOpen(false)}
              className="min-h-10 px-3 text-primary"
            >
              Kapat
            </button>
          </div>
          <div className="radio-sheet-content">
            {!talkOnly && (
              <label className="block py-3 text-sm font-semibold">
                Müzik dosyaları seç
                <input
                  type="file"
                  accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.flac,.opus,.wma"
                  multiple
                  onChange={(e) => {
                    onFiles(e.target.files);
                    e.target.value = "";
                  }}
                  className="mt-2 w-full text-xs"
                />
              </label>
            )}
            <label className="flex items-center gap-2 py-3 text-sm">
              <input
                type="checkbox"
                checked={monitor}
                onChange={(e) => setMonitor(e.target.checked)}
              />
              Müziği telefonumdan da duy
            </label>
            <p className="text-xs text-muted-foreground">
              {receivingCount} yolcuya ses ulaşıyor · {listeningCount} dinliyor
            </p>
            <div className="mt-4 border-t border-border py-3">
              <div className="flex items-center justify-between mb-2">
                <div className="hud-label">Yolcu İstekleri</div>
                <span className="text-[11px] font-mono text-muted-foreground">
                  {queue.length} SIRADA
                </span>
              </div>
              <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoRequests}
                  onChange={(e) => setAutoRequests(e.target.checked)}
                  className="w-4 h-4 accent-primary"
                />
                İstekler sırası gelince otomatik çalsın (anonslu)
              </label>
              {queue.length === 0 ? (
                <div className="text-xs text-muted-foreground mt-2">
                  Yolcular radyo sekmesinden müzik gönderdiğinde burada sıraya girer.
                </div>
              ) : (
                <div className="mt-2 flex flex-col gap-1 ">
                  {queue.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-center gap-2 px-3 py-2 rounded-md border border-border text-sm"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="truncate font-semibold">{r.title}</div>
                        <div className="text-[11px] font-mono text-muted-foreground truncate">
                          {riderLabel(r)}
                          {resumeId === r.id && " · KALDIĞI YERDEN"}
                        </div>
                      </div>
                      <button
                        onClick={() => void playRequest(r)}
                        className="px-2 py-1 rounded border border-border text-xs hover:bg-muted/50"
                      >
                        ▶ Çal
                      </button>
                      <button
                        onClick={() => consumeRequest(r)}
                        className="px-2 py-1 rounded border border-border text-xs hover:bg-muted/50"
                        aria-label="İsteği sil"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {tracks.length > 0 && (
              <>
                <div className="mt-4 flex items-center justify-between">
                  <div className="hud-label">Çalma Listesi (cihazda kayıtlı)</div>
                  <button
                    onClick={clearLibrary}
                    className="text-[11px] px-2 py-1 rounded border border-border hover:bg-muted/50"
                  >
                    Listeyi temizle
                  </button>
                </div>
                <div className="mt-2 flex flex-col gap-1 ">
                  {tracks.map((t, i) => (
                    <div key={t.id} className="flex items-center gap-2">
                      <button
                        onClick={() => void playIndex(i)}
                        className={`flex-1 min-w-0 text-left px-3 py-2 rounded-md border text-sm truncate ${
                          i === index
                            ? "border-primary text-primary"
                            : "border-border hover:bg-muted/40"
                        }`}
                      >
                        {i + 1}. {t.name}
                      </button>
                      <button
                        onClick={() => removeTrack(t.id)}
                        className="px-2 py-2 rounded border border-border text-xs hover:bg-muted/50"
                        aria-label={`${t.name} parçasını listeden çıkar`}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
