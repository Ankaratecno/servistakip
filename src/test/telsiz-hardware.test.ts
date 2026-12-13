import { afterEach, describe, expect, it, vi } from "vitest";
import { bindTelsizHardware } from "@/lib/telsiz-hardware";
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function setup(unsupported = false) {
  const handlers = new Map<string, (() => void) | null>();
  const toggle = vi.fn(),
    stop = vi.fn(),
    next = vi.fn(),
    onSignal = vi.fn();
  vi.stubGlobal("navigator", {
    mediaSession: {
      setActionHandler: (action: string, handler: (() => void) | null) => {
        if (unsupported && action === "togglemicrophone") throw new Error("unsupported");
        handlers.set(action, handler);
      },
    } as unknown as MediaSession,
  });
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const clean = bindTelsizHardware({ toggle, stop, next, onSignal });
  return { handlers, toggle, stop, next, clean };
}
describe("araç telsiz kontrolleri", () => {
  it.each(["play", "pause", "togglemicrophone"])(
    "%s sinyali aynı telsiz aç/kapat eylemini çağırır",
    (action) => {
      const s = setup();
      s.handlers.get(action)?.();
      expect(s.toggle).toHaveBeenCalledTimes(1);
      s.clean();
    },
  );
  it("ahize kapatma mikrofonu açmaz, yalnız kapatır", () => {
    const s = setup();
    s.handlers.get("hangup")?.();
    expect(s.stop).toHaveBeenCalledTimes(1);
    expect(s.toggle).not.toHaveBeenCalled();
    s.clean();
  });
  it("aynı fiziksel tuşun çift medya/klavye sinyalini bir kez işler", () => {
    const s = setup();
    s.handlers.get("play")?.();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "MediaPlayPause" }));
    expect(s.toggle).toHaveBeenCalledTimes(1);
    s.clean();
  });
  it("ahize desteği yoksa Play/Pause yine kayıtlı kalır", () => {
    const s = setup(true);
    s.handlers.get("pause")?.();
    expect(s.toggle).toHaveBeenCalledTimes(1);
    s.clean();
  });
  it("ileri ok müziği değiştirir, telsizi açmaz", () => {
    const s = setup();
    s.handlers.get("nexttrack")?.();
    expect(s.next).toHaveBeenCalledTimes(1);
    expect(s.toggle).not.toHaveBeenCalled();
    s.clean();
  });
  it("geri ok telsiz mandalıdır, müziği değiştirmez", () => {
    const s = setup();
    s.handlers.get("previoustrack")?.();
    expect(s.toggle).toHaveBeenCalledTimes(1);
    expect(s.next).not.toHaveBeenCalled();
    s.clean();
  });
  it("klavyeden gelen geri ok sinyali de telsizi açıp kapatır", () => {
    const s = setup();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "MediaTrackPrevious" }));
    expect(s.toggle).toHaveBeenCalledTimes(1);
    s.clean();
  });
  it("gizli sayfa sinyali mikrofon açmaz ve ayrılırken kontroller kaldırılır", () => {
    const s = setup();
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    s.handlers.get("play")?.();
    expect(s.toggle).not.toHaveBeenCalled();
    s.clean();
    expect(s.handlers.get("play")).toBeNull();
    expect(s.stop).toHaveBeenCalledTimes(1);
  });
});
