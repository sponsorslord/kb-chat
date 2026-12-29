self.addEventListener("push", (event) => {
  const d = event.data?.json() || {};
  event.waitUntil(
    self.registration.showNotification(d.title || "KB Chat", {
      body: d.body || "Hay una actualización.",
      data: { conversationId: d.conversationId, url: d.url },
      tag: d.conversationId || "kb-chat",
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = new URL(
    event.notification.data?.url || "/",
    self.location.origin,
  );
  if (targetUrl.origin !== self.location.origin) return;
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(async (clients) => {
        const target = clients.find(
          (c) => new URL(c.url).pathname === targetUrl.pathname,
        );
        if (target) {
          target.postMessage({
            type: "conversation",
            id: event.notification.data?.conversationId,
          });
          return target.focus();
        }
        return self.clients.openWindow(targetUrl.href);
      }),
  );
});
