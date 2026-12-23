// Minimale service worker.
// Deze app haalt alles live van het netwerk (geen offline-modus), dus er wordt
// niets gecachet. De service worker bestaat zodat Android de app betrouwbaar
// als installeerbaar (echte app met eigen icoon) herkent.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
  event.respondWith(fetch(event.request));
});
