// Sürüm takibi: statik derleme kendi sürüm kimliğini taşır ve sitedeki version.json ile
// karşılaştırır. Yeni sürüm yayınlandıysa sayfa kendiliğinden yenilenir; bildirim aboneliği
// ve telefondaki kayıtlar (durak, ad, sefer) yenilemeden etkilenmez.

const raw: unknown = import.meta.env["VITE_APP_BUILD"];
/** Bu sayfanın derleme kimliği (ör. "2026.12.18-0250"); geliştirme ortamında boştur. */
export const APP_BUILD: string = typeof raw === "string" ? raw : "";

const TRIED_KEY = "servistakip-update-tried";

/**
 * Yenileme kararı. Aynı uzak sürüm için yalnız bir kez denenir (sonsuz yenileme olmasın),
 * mandal açıkken ya da sefer sürerken bekletilir.
 */
export function updateDecision(state: {
  current: string;
  remote: string | null;
  tried: string | null;
  held: boolean;
}): "none" | "wait" | "reload" {
  if (!state.current || !state.remote || state.remote === state.current) return "none";
  if (state.tried === state.remote) return "none";
  return state.held ? "wait" : "reload";
}

/** version.json içeriğinden sürüm kimliğini çıkarır; beklenmeyen cevapta null. */
export function parseRemoteBuild(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const build = (value as { build?: unknown }).build;
  return typeof build === "string" && /^[\w.-]{1,40}$/.test(build) ? build : null;
}

const holds = new Set<string>();
let pending: string | null = null;
let started = false;

function tried(): string | null {
  try {
    return sessionStorage.getItem(TRIED_KEY);
  } catch {
    return null;
  }
}

async function apply(remote: string) {
  try {
    sessionStorage.setItem(TRIED_KEY, remote);
  } catch {
    /* gizli sekmede yazılamazsa yine bir kez yenilenir */
  }
  try {
    // Tarayıcının eski index.html kopyasını tazeler; yoksa yenileme eski sürümü geri getirir.
    await fetch(import.meta.env.BASE_URL, { cache: "reload" });
  } catch {
    /* çevrimdışıysa yenileme de işe yaramaz */
    return;
  }
  window.location.reload();
}

function settle(remote: string | null) {
  const decision = updateDecision({
    current: APP_BUILD,
    remote,
    tried: tried(),
    held: holds.size > 0,
  });
  if (decision === "wait") pending = remote;
  else if (decision === "reload" && remote) void apply(remote);
}

async function check() {
  if (!APP_BUILD || !navigator.onLine) return;
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, {
      cache: "no-store",
    });
    if (!res.ok) return;
    settle(parseRemoteBuild(await res.json()));
  } catch {
    /* bağlantı yoksa sonraki açılışta bakılır */
  }
}

/**
 * Yenilemeyi bekletir: yolcu mandala basarken ya da şoför seferdeyken sayfa yenilenmez.
 * Bekleme kalkınca bekleyen güncelleme uygulanır.
 */
export function holdUpdate(name: string, on: boolean) {
  if (on) holds.add(name);
  else holds.delete(name);
  if (!on && pending && holds.size === 0) {
    const remote = pending;
    pending = null;
    settle(remote);
  }
}

/** Açılışta, uygulamaya geri dönüldüğünde ve internet geri geldiğinde yeni sürüme bakar. */
export function startUpdateWatch() {
  if (started || typeof window === "undefined" || !APP_BUILD) return;
  started = true;
  void check();
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void check();
  });
  window.addEventListener("online", () => void check());
}
