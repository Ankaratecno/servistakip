// Yolcu bir Web Push bildirimine dokunarak geldiğinde servis çalışanı (public/sw.js)
// bir işaret bırakır; sayfa bunu görünce sesi dokunuş beklemeden açmayı dener.

const META = "acrob-push-meta";
/** İşaret bu süreden eskiyse sayılmaz: eski bir tıklama sonraki açılışta ses açmasın. */
export const PUSH_OPEN_FRESH_MS = 60_000;

export function pushOpenFresh(ts: unknown, now: number): boolean {
  return (
    typeof ts === "number" && Number.isFinite(ts) && now - ts >= 0 && now - ts <= PUSH_OPEN_FRESH_MS
  );
}

/** İşareti okur ve siler; taze bir bildirim tıklamasıysa true döner. */
export async function consumePushOpen(now: number = Date.now()): Promise<boolean> {
  try {
    if (typeof caches === "undefined") return false;
    const cache = await caches.open(META);
    const key = `${import.meta.env.BASE_URL}__push-open`;
    const hit = await cache.match(key);
    if (!hit) return false;
    await cache.delete(key);
    const data = (await hit.json()) as { ts?: unknown };
    return pushOpenFresh(data.ts, now);
  } catch {
    return false;
  }
}

/** Sayfa bildirimle açıldığında ya da açıkken bildirime dokunulduğunda `cb` çağrılır. */
export function onPushOpen(cb: () => void): () => void {
  let active = true;
  const check = () => {
    void consumePushOpen().then((fresh) => {
      if (fresh && active) cb();
    });
  };
  const onMessage = (event: MessageEvent) => {
    if ((event.data as { type?: string } | null)?.type === "push-open") check();
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") check();
  };
  check();
  const sw = typeof navigator !== "undefined" ? navigator.serviceWorker : undefined;
  sw?.addEventListener("message", onMessage);
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    active = false;
    sw?.removeEventListener("message", onMessage);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
