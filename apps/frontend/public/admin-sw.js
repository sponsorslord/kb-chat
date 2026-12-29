const CACHE = "kbchat-admin-offline-v1";
const OFFLINE = "/pwa/offline.html";
const ADMIN = "/app/admin";
const isAdmin = (url) => url.origin === self.location.origin && (url.pathname === ADMIN || url.pathname.startsWith(ADMIN + "/"));

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(OFFLINE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(Promise.all([caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("kbchat-admin-offline-") && k !== CACHE).map((k) => caches.delete(k)))), self.clients.claim()]));
});
// Never cache API responses, chat messages, uploads, or authenticated HTML.
// The only offline resource is a generic page; the CRM always uses live data.
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate" || !isAdmin(new URL(event.request.url))) return;
  event.respondWith(fetch(event.request).catch(async () => (await caches.match(OFFLINE)) || new Response("Sin conexión. Volvé a intentar.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } })));
});
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data?.json() || {}; } catch {}
  const id = /^[a-f0-9]{24}$/i.test(data.conversationId || "") ? data.conversationId : null;
  const eventId = /^[a-f0-9]{24}$/i.test(data.notificationId || "") ? data.notificationId : null;
  event.waitUntil(self.registration.showNotification(data.title || "KBchat", {
    body: data.body || "Tenés una actualización en el CRM.",
    icon: "/pwa/kbchat-192.png",
    badge: "/pwa/kbchat-badge.png",
    tag: id || "kbchat-admin",
    renotify: false,
    data: { conversationId: id, ...(eventId ? { notificationId: eventId } : {}) },
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const id = event.notification.data?.conversationId;
  const valid = typeof id === "string" && /^[a-f0-9]{24}$/i.test(id);
  const url = new URL(ADMIN, self.location.origin);
  if (valid) url.searchParams.set("conversation", id);
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = clients.find((client) => isAdmin(new URL(client.url)));
    if (existing) {
      // Navigate even when the existing window is showing Login or Settings.
      // The query survives authentication and opens the correct conversation.
      const navigated = await existing.navigate(url.href);
      if (navigated) return navigated.focus();
    }
    return self.clients.openWindow(url.href);
  })());
});
