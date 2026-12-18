// Araç ekranı / Bluetooth (AVRCP) için parça bilgisi. Media Session API,
// tarayıcıdan işletim sistemine "şu an çalan" bilgisini geçirir; araç teybi
// bunu okuyup ekranda gösterir.

interface MediaSessionLike {
  metadata: unknown;
  playbackState?: "none" | "paused" | "playing";
  setActionHandler?: (action: string, handler: (() => void) | null) => void;
  setPositionState?: (state?: {
    duration?: number;
    playbackRate?: number;
    position?: number;
  }) => void;
}

function session(): MediaSessionLike | null {
  if (typeof navigator === "undefined") return null;
  const s = (navigator as unknown as { mediaSession?: MediaSessionLike }).mediaSession;
  return s ?? null;
}

/** Şarkı çalmazken kilit ekranı kartında görünen yazı. */
export const IDLE_SCREEN = { title: "Servis Takip", artist: "Canlı telsiz ve radyo" };
let carrier: HTMLAudioElement | null = null;
let carrierUsers = 0;
let songTitle: string | null = null;
let telsizScreen: { title: string; artist: string } | null = null;

function render() {
  const s = session();
  if (!s) return;
  const MM = (window as unknown as { MediaMetadata?: new (i: Record<string, unknown>) => unknown })
    .MediaMetadata;
  if (!MM) return;
  try {
    if (telsizScreen) s.metadata = new MM(telsizScreen);
    else if (songTitle) s.metadata = new MM({ title: songTitle });
    else s.metadata = carrier ? new MM(IDLE_SCREEN) : null;
  } catch {
    /* ignore */
  }
}

// Araç teybinde SADECE çalan parçanın adı görünsün: istasyon/uygulama adı
// (ör. "Acrob Servis Radyosu") artist/album alanlarına yazılmaz.
export function setNowPlaying(title: string | null) {
  songTitle = title;
  render();
}

/**
 * Telsiz konuşması sırasında teyp ekranı ve bildirim kartı şarkı adı yerine bunu gösterir;
 * null verilince o an çalan şarkının adına döner.
 */
export function setTelsizDisplay(screen: { title: string; artist: string } | null) {
  telsizScreen = screen;
  render();
}

/**
 * Parça konumunu sürekli 0. saniyede tutar: teyp geri tuşunda şarkıyı başa sarmak yerine
 * "önceki parça" sinyalini yollar. Dönen işlev bırakır ve gerçek konumu geri yazar.
 */
export function holdPositionAtStart(
  real?: () => { duration: number; position: number } | null,
): () => void {
  const s = session();
  if (!s?.setPositionState) return () => {};
  const pin = () => {
    try {
      s.setPositionState!({ duration: 3600, playbackRate: 1, position: 0 });
    } catch {
      /* ignore */
    }
  };
  pin();
  const id = setInterval(pin, 1000);
  return () => {
    clearInterval(id);
    try {
      const now = real?.();
      if (now && Number.isFinite(now.duration) && now.duration > 0)
        s.setPositionState!({
          duration: now.duration,
          playbackRate: 1,
          position: Math.min(Math.max(0, now.position), now.duration),
        });
      else s.setPositionState!();
    } catch {
      /* ignore */
    }
  };
}

export function setPlaybackState(playing: boolean) {
  const s = session();
  if (!s) return;
  try {
    // Taşıyıcı açıkken kart hep "çalıyor" kalır; duraklamış kart kaydırılıp silinebilir.
    s.playbackState = playing || carrier ? "playing" : "paused";
  } catch {
    /* ignore */
  }
}

/** Direksiyon/teyp tuşları (önceki-sonraki-oynat) için isteğe bağlı kancalar. */
export function setMediaHandlers(h: {
  play?: () => void;
  pause?: () => void;
  next?: () => void;
  prev?: () => void;
}) {
  const s = session();
  if (!s?.setActionHandler) return;
  const map: Array<[string, (() => void) | undefined]> = [
    ["play", h.play],
    ["pause", h.pause],
    ["nexttrack", h.next],
    ["previoustrack", h.prev],
  ];
  map.forEach(([action, fn]) => {
    try {
      s.setActionHandler!(action, fn ?? null);
    } catch {
      /* ignore */
    }
  });
}

/** 10 sn'lik sessiz WAV (8 kHz, 8 bit, mono); tarayıcılar 5 sn'den kısa sese kart açmaz. */
function silentWavUrl(): string | null {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return null;
  const samples = 8000 * 10;
  const buf = new ArrayBuffer(44 + samples);
  const v = new DataView(buf);
  const text = (at: number, s: string) =>
    [...s].forEach((ch, i) => v.setUint8(at + i, ch.charCodeAt(0)));
  text(0, "RIFF");
  v.setUint32(4, 36 + samples, true);
  text(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true);
  v.setUint32(28, 8000, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  text(36, "data");
  v.setUint32(40, samples, true);
  new Uint8Array(buf, 44).fill(128);
  return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
}

/**
 * Sessiz ses taşıyıcısı: sefer boyunca döngüde çalan sessiz bir ses, tarayıcının ses
 * oturumunu ekran kilitliyken de açık tutar ve kilit ekranındaki kartı sabitler.
 * Tarayıcı dokunuş isterse ilk dokunuşta, sistem duraklatırsa kendiliğinden yeniden başlar.
 * Dönen işlev bırakır; son kullanan bırakınca taşıyıcı durur.
 */
export function startSilentCarrier(): () => void {
  if (typeof window === "undefined" || typeof Audio === "undefined") return () => {};
  carrierUsers += 1;
  if (!carrier) {
    const url = silentWavUrl();
    if (!url) {
      carrierUsers -= 1;
      return () => {};
    }
    const el = new Audio(url);
    el.loop = true;
    el.setAttribute("playsinline", "");
    carrier = el;
    const play = () => {
      if (carrier !== el || !el.paused) return;
      void el
        .play()
        .then(() => setPlaybackState(true))
        .catch(() => undefined);
    };
    el.addEventListener("pause", play);
    window.addEventListener("pointerdown", play);
    document.addEventListener("visibilitychange", play);
    stopCarrier = () => {
      el.removeEventListener("pause", play);
      window.removeEventListener("pointerdown", play);
      document.removeEventListener("visibilitychange", play);
      carrier = null;
      el.pause();
      URL.revokeObjectURL(url);
      render();
    };
    play();
    render();
    setPlaybackState(true);
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    carrierUsers -= 1;
    if (carrierUsers > 0) return;
    stopCarrier?.();
    stopCarrier = null;
  };
}
let stopCarrier: (() => void) | null = null;
