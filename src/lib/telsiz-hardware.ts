/** Only events actually delivered by the OS/browser are usable; no direct car Bluetooth access. */
export function bindTelsizHardware(options: {
  toggle: () => void;
  stop: () => void;
  /** İleri ok: müzik değiştirir. Geri ok telsiz mandalıdır, müziğe gitmez. */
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
  const handlers: Array<[string, () => void]> = [
    ["play", () => toggle("Play")],
    ["pause", () => toggle("Pause")],
    ["togglemicrophone", () => toggle("Mikrofon")],
    // A hangup event means close, never open the microphone.
    [
      "hangup",
      () => {
        options.onSignal("Ahize · kapat");
        options.stop();
      },
    ],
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
