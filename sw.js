// Offline cache + check-in notifications.
const CACHE = "cc-v1";
const ASSETS = ["./", "index.html", "app.css", "app.js", "foods.js", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "vendor/html5-qrcode.min.js"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Network first (so updates show up), cached copy when offline or slow.
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = req.mode === "navigate" ? "index.html" : req;
    const net = fetch(req).then(r => { if (r.ok) cache.put(key, r.clone()); return r; });
    const timeout = new Promise(ok => setTimeout(ok, 3000));
    try {
      const r = await Promise.race([net, timeout]);
      if (r) return r;
    } catch (err) {}
    return (await cache.match(key, {ignoreSearch: true})) || net;
  })());
});

function readSummary() {
  return new Promise(ok => {
    const r = indexedDB.open("cc", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onerror = () => ok(null);
    r.onsuccess = () => {
      try {
        const g = r.result.transaction("kv").objectStore("kv").get("summary");
        g.onsuccess = () => ok(g.result || null); g.onerror = () => ok(null);
      } catch (e) { ok(null); }
    };
  });
}
const NAMES = {breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner"};

self.addEventListener("push", e => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch (err) {}
  const key = data.meal || "lunch", meal = NAMES[key] || "Meal";
  e.waitUntil((async () => {
    const s = await readSummary(), d = new Date();
    const today = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    const fresh = s && s.date === today;
    const logged = fresh && s.logged && s.logged[meal];
    const usual = s && s.usual && s.usual[meal];
    const pending = fresh ? (s.pending || []) : (s ? s.list || [] : []);
    let title = meal + " check-in", body;
    if (logged) { title = meal + " is logged ✓"; body = pending.length ? "" : "Nice. Nothing to do here."; }
    else if (usual) body = "Usual: " + usual.name + " · " + usual.kcal + " kcal. Tap to log it.";
    else body = "Tap to log " + meal.toLowerCase() + ". Takes a few seconds.";
    if (pending.length) body = (body ? body + " " : "") + "Taken " + pending.join(" and ").toLowerCase() + " yet?";
    await self.registration.showNotification(title, {body, tag: "checkin-" + key, icon: "icons/icon-192.png",
      badge: "icons/icon-192.png", data: {meal: key}});
  })());
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const meal = (e.notification.data && e.notification.data.meal) || "";
  const url = new URL("./?checkin=" + encodeURIComponent(meal), self.registration.scope).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({type: "window", includeUncontrolled: true});
    for (const c of all) {
      if (c.url.startsWith(self.registration.scope)) {
        c.postMessage({checkin: meal});
        try { return await c.focus(); } catch (err) {}
      }
    }
    return self.clients.openWindow(url);
  })());
});
