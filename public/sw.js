// Service worker di Cardine — fa SOLO le notifiche push.
//
// L'app non ne ha mai avuto uno di proposito: un registro che funziona
// offline fa credere di aver salvato quando non ha salvato. Quella ragione
// resta valida, e questo file non la contraddice: NON c'e' nessun gestore
// `fetch`, quindi nessuna richiesta viene intercettata e niente finisce in
// cache. L'app continua a funzionare solo quando c'e' rete.
//
// Se un domani qualcuno aggiunge qui un `addEventListener("fetch", ...)`,
// sta cambiando quella decisione: la rilegga prima.

self.addEventListener("install", function () {
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", function (event) {
  var dati = {};
  try {
    dati = event.data ? event.data.json() : {};
  } catch (e) {
    dati = { titolo: "Cardine", testo: event.data ? event.data.text() : "" };
  }
  // Safari revoca il permesso a chi riceve una push e non mostra niente,
  // quindi si mostra sempre qualcosa, anche se il messaggio arriva vuoto.
  var titolo = dati.titolo || "Cardine";
  event.waitUntil(self.registration.showNotification(titolo, {
    body: dati.testo || "Ci sono registrazioni da fare.",
    icon: "/icon-192.png",
    badge: "/favicon-32.png",
    tag: dati.tag || "cardine",
    // Con un `tag` una notifica nuova SOSTITUISCE quella vecchia dello stesso
    // tipo: giusto, altrimenti dopo una settimana di assenza la tendina ne
    // avrebbe sette uguali. Ma senza `renotify` la sostituzione avviene in
    // silenzio, e chi non stava guardando lo schermo non se ne accorge: e'
    // successo alla prima prova.
    renotify: true,
    // Resta finche' non la si tocca. Un promemoria che dice «registra le
    // temperature» e' una cosa da fare, non una notizia che scorre via.
    requireInteraction: true,
    vibrate: [200, 100, 200],
    data: { url: dati.url || "/" }
  }));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (aperte) {
      for (var i = 0; i < aperte.length; i += 1) {
        if ("focus" in aperte[i]) return aperte[i].focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(url);
      return undefined;
    })
  );
});
