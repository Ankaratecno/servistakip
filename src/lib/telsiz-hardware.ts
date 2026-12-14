/** Only events actually delivered by the OS/browser are usable; no direct car Bluetooth access. */

/** Aynı basışın açma sinyalinden hemen sonra gelen "başa sar/dur" eşi mandalı kapatmasın. */
export const CLOSE_GUARD_MS = 700;

export function bindTelsizHardware(options: {
  toggle: () => void;
  stop: () => void;
  /** İleri ok: servis sürerken telsiz kanalını sıradaki yolcuya devreder, müziği atlamaz. */
  next: () => void;
  onSignal: (name: string) => void;
}): () => void {
  let lastToggle = -Infinity;
  const toggle = (name: string) => {
    if (document.hidden) return;
    const now = performance.now();
    if (now - lastToggle < 350) return;
    lastToggle = now;
    options.onSignal(name);
    options.toggle();
  };
  /** Kesin kapatma: bu sinyaller mikrofonu hiçbir zaman açmaz. */
  const close = (name: string, guarded: boolean) => {
    if (guarded && performance.now() - lastToggle < CLOSE_GUARD_MS) return;
    options.onSignal(name);
    options.stop();
  };
  const handlers: Array<[string, () => void]> = [
    ["play", () => toggle("Play")],
    ["pause", () => toggle("Pause")],
    // Ahize ve mikrofon tuşu yalnız kapatır.
    ["togglemicrophone", () => close("Mikrofon · kapat", false)],
    ["hangup", () => close("Ahize · kapat", false)],
    // Bazı teypler geri tuşunda "önceki parça" yerine başa sarma ya da dur yollar.
    ["stop", () => close("Dur · kapat", true)],
    ["seekto", () => close("Başa sar · kapat", true)],
    ["seekbackward", () => close("Geri sar · kapat", true)],
    ["nexttrack", options.next],
    // Ahize ve mute tuşlarını araç teybi kendine ayırıyor; geri ok telsiz mandalıdır.
    ["previoustrack", () => toggle("Geri ok")],
  ];
  const media = navigator.mediaSession as unknown as
    { setActionHandler: (action: string, handler: (() => void) | null) => void } | undefined;
  const registered: string[] = [];
  handlers.forEach(([action, handler]) => {
    try {
      media?.setActionHandler(action, handler);
      if (media) registered.push(action);
    } catch {
      /* unsupported action */
    }
  });
  const keydown = (event: KeyboardEvent) => {
    const target = event.target;
    if (
      event.repeat ||
      (target instanceof HTMLElement &&
        target.closest("input,textarea,select,[contenteditable=true]"))
    )
      return;
    if (event.key === "MediaStop") {
      event.preventDefault();
      close("Dur · kapat", true);
      return;
    }
    if (
      ![
        "MediaTrackPrevious",
        "MediaPlayPause",
        "MediaPlay",
        "MediaPause",
        "HeadsetHook",
        "Call",
      ].includes(event.key)
    )
      return;
    event.preventDefault();
    toggle(event.key);
  };
  const hidden = () => {
    if (document.hidden) options.stop();
  };
  window.addEventListener("keydown", keydown);
  window.addEventListener("blur", options.stop);
  document.addEventListener("visibilitychange", hidden);
  return () => {
    registered.forEach((action) => {
      try {
        media?.setActionHandler(action, null);
      } catch {
        /* unsupported */
      }
    });
    window.removeEventListener("keydown", keydown);
    window.removeEventListener("blur", options.stop);
    document.removeEventListener("visibilitychange", hidden);
    options.stop();
  };
}

export function setTelsizMicrophoneActive(active: boolean): void {
  try {
    navigator.mediaSession?.setMicrophoneActive(active);
  } catch {
    /* optional browser support */
  }
}
