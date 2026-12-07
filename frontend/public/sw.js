self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || "/dashboard";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) {
          const url = new URL(targetUrl, self.location.origin);
          if (client.url.startsWith(url.origin)) {
            return client.navigate(url).then((focused) => focused?.focus());
          }
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
