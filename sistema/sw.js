/*
 * Service worker do Sistema Veneza: só recebe os avisos no celular (Web Push) e abre o sistema
 * quando a notificação é tocada. Não guarda páginas em cache (o sistema continua sempre atualizado).
 */
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (ev) { ev.waitUntil(self.clients.claim()); });

self.addEventListener("push", function (ev) {
  var m = {};
  try { m = ev.data ? ev.data.json() : {}; } catch (e) { m = { corpo: ev.data ? ev.data.text() : "" }; }
  ev.waitUntil(self.registration.showNotification(m.titulo || "Sistema Veneza", {
    body: m.corpo || "Abra o sistema para ver.",
    icon: "/icones/icon-192.png",
    badge: "/icones/icon-192.png",
    tag: "veneza-lembrete",
    renotify: true,
    data: { url: m.url || "/sistema/" }
  }));
});

self.addEventListener("notificationclick", function (ev) {
  ev.notification.close();
  var url = (ev.notification.data && ev.notification.data.url) || "/sistema/";
  ev.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (abas) {
    for (var i = 0; i < abas.length; i++) {
      if (abas[i].url.indexOf("/sistema/") >= 0 && "focus" in abas[i]) {
        abas[i].navigate(url);
        return abas[i].focus();
      }
    }
    return self.clients.openWindow(url);
  }));
});
