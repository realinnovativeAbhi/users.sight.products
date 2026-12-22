self.addEventListener("push", (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload = {};
    }
  }

  const notificationId = String(payload.notificationId || "new");
  event.waitUntil(
    self.registration.showNotification("VigorVision", {
      body: "You have a new alert. Open the dashboard to view it.",
      tag: `vigorvision-${notificationId}`,
      data: { url: "/" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      const dashboard = clients.find((client) => new URL(client.url).origin === self.location.origin);
      if (dashboard) return dashboard.focus();
      return self.clients.openWindow(new URL("/", self.location.origin).href);
    })
  );
});
