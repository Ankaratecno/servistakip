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
    else s.metadata = songTitle ? new MM({ title: songTitle }) : null;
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
    s.playbackState = playing ? "playing" : "paused";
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
