/* YAPILACAKLAR3 #48 – çevrimdışı kabuk (offline shell).
 * Tünelde / kapsama boşluğunda sayfa yenilenirse uygulama yine açılsın diye
 * sayfa gezinmeleri "önce ağ, olmazsa önbellek" mantığıyla servis edilir.
 * Statik dosyalar (js/css/font/görsel) önbellekten hızlı döner, arka planda tazelenir.
 */
const CACHE = "acrob-shell-v3";
const BASE = new URL("./", self.registration.scope).pathname;
const SHELL = [BASE, `${BASE}manifest.webmanifest`, `${BASE}favicon.ico`, `${BASE}icon-192.png`];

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
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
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
        data: { url },
      },
    ),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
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
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (client.url === target) {
          await client.focus();
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
