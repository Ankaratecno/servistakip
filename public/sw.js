/* YAPILACAKLAR3 #48 – çevrimdışı kabuk (offline shell).
 * Tünelde / kapsama boşluğunda sayfa yenilenirse uygulama yine açılsın diye
 * sayfa gezinmeleri "önce ağ, olmazsa önbellek" mantığıyla servis edilir.
 * Statik dosyalar (js/css/font/görsel) önbellekten hızlı döner, arka planda tazelenir.
 */
const CACHE = "acrob-shell-v5";
// Bildirim butonlarının kullandığı cihaz anahtarı; önbellek temizliğinde silinmez.
const META = "acrob-push-meta";
const BASE = new URL("./", self.registration.scope).pathname;
const SHELL = [BASE, `${BASE}manifest.webmanifest`, `${BASE}favicon.ico`, `${BASE}icon-192.png`,
  `${BASE}splash.webp`,
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(SHELL))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE && k !== META).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "skip-waiting") self.skipWaiting();
});

function isStatic(url) {
  return /\.(?:js|mjs|css|woff2?|ttf|png|jpg|jpeg|svg|webp|ico|mp3|ogg)$/.test(url.pathname);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Sayfa gezinmeleri: önce ağ, çevrimdışıysa önbellekteki kabuk
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(BASE, copy).catch(() => undefined));
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match(BASE))),
    );
    return;
  }

  if (!isStatic(url)) return;

  // Statikler: önbellekten ver, arka planda tazele
  event.respondWith(
    caches.match(req).then((hit) => {
      const network = fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy).catch(() => undefined));
          }
          return res;
        })
        .catch(() => hit);
      return hit || network;
    }),
  );
});

// Web Push: mevcut çevrimdışı davranıştan bağımsız bildirim teslimatı.
self.addEventListener("push", (event) => {
  let data;
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const base = self.registration.scope;
  let url = base;
  try {
    const candidate = new URL(typeof data.url === "string" ? data.url : base, base);
    const scope = new URL(base);
    if (candidate.origin === scope.origin && candidate.pathname.startsWith(scope.pathname))
      url = candidate.href;
  } catch {
    /* Bildirim yalnızca bu uygulamayı açabilir. */
  }
  event.waitUntil(
    self.registration.showNotification(
      typeof data.title === "string" ? data.title.slice(0, 160) : "Servis Takip",
      {
        body: typeof data.body === "string" ? data.body.slice(0, 500) : "",
        tag: typeof data.tag === "string" ? data.tag : "servistakip",
        icon: `${BASE}icon-192.png`,
        badge: `${BASE}icon-192.png`,
        data: { url, attendance: data.attendance === true },
        ...(data.attendance === true
          ? {
              requireInteraction: true,
              actions: [
                { action: "coming", title: "Servisteyim" },
                { action: "skip", title: "Gelmeyeceğim" },
              ],
            }
          : {}),
      },
    ),
  );
});
async function answerAttendance(status) {
  const cache = await caches.open(META);
  const hit = await cache.match(`${BASE}__push-owner`);
  if (!hit) throw new Error("no-owner");
  const meta = await hit.json();
  const res = await fetch(meta.api, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: meta.apikey },
    body: JSON.stringify({ action: "attendance", token: meta.token, status }),
  });
  if (!res.ok) throw new Error("failed");
}
// Bildirime dokunularak açıldığını sayfaya bildirir: sayfa sesi dokunuş beklemeden açmayı dener.
async function markPushOpen() {
  try {
    const cache = await caches.open(META);
    await cache.put(
      `${BASE}__push-open`,
      new Response(JSON.stringify({ ts: Date.now() }), {
        headers: { "Content-Type": "application/json" },
      }),
    );
  } catch {
    /* İşaret yazılamazsa ses ilk dokunuşta açılır. */
  }
}
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const action = event.action;
  if (action === "coming" || action === "skip") {
    event.waitUntil(
      answerAttendance(action)
        .then(() =>
          self.registration.showNotification("Servis Takip", {
            body:
              action === "coming"
                ? "Şoföre iletildi: servistesiniz."
                : "Şoföre iletildi: gelmeyeceksiniz.",
            tag: "servistakip-answer",
            icon: `${BASE}icon-192.png`,
            badge: `${BASE}icon-192.png`,
          }),
        )
        .catch(() =>
          self.registration.showNotification("Servis Takip", {
            body: "Cevap gönderilemedi. Uygulamayı açıp haritadan cevaplayın.",
            tag: "servistakip-answer",
            icon: `${BASE}icon-192.png`,
            data: { url: self.registration.scope },
          }),
        ),
    );
    return;
  }
  event.waitUntil(
    (async () => {
      const scope = new URL(self.registration.scope);
      let target = scope.href;
      try {
        const candidate = new URL(event.notification.data?.url || target);
        if (candidate.origin === scope.origin && candidate.pathname.startsWith(scope.pathname))
          target = candidate.href;
      } catch {
        /* Güvenli uygulama adresini kullan. */
      }
      await markPushOpen();
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (client.url === target) {
          await client.focus();
          client.postMessage({ type: "push-open" });
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
