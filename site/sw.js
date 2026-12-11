// Service worker di MediaCA: rende l'app installabile e usabile offline.
// Strategia "stale-while-revalidate": risponde subito con la copia salvata
// e intanto scarica la versione nuova, che sarà usata all'apertura successiva.
// Gestisce solo richieste GET verso questo stesso sito: non c'è altro.
"use strict";

const CACHE = "mediaca-v3";
const GUSCIO = [
  "./",
  "style.css",
  "theme.js",
  "menu.js",
  "app.js",
  "manifest.webmanifest",
  "icone/icona-180.png",
  "icone/icona-192.png",
  "icone/icona-512.png",
  "icone/icona-maskable-512.png",
  "data/index.json",
];

self.addEventListener("install", (ev) => {
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(GUSCIO)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((chiavi) => Promise.all(chiavi.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (ev) => {
  const req = ev.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;

  ev.respondWith(
    caches.open(CACHE).then(async (cache) => {
      // le pagine (navigazione) usano sempre la pagina principale dell'app.
      // Si usa "./" e non "index.html": molti hosting (Cloudflare Pages)
      // reindirizzano index.html a "/", e il browser rifiuta di aprire una
      // pagina con una risposta reindirizzata presa dalla cache.
      const chiave = req.mode === "navigate" ? "./" : req;
      const salvata = await cache.match(chiave, { ignoreSearch: true });
      const rete = fetch(req)
        .then((risposta) => {
          if (risposta.ok && risposta.type === "basic" && !risposta.redirected) cache.put(chiave, risposta.clone());
          return risposta;
        })
        .catch(() => salvata);
      if (salvata) {
        ev.waitUntil(rete.catch(() => {}));
        return salvata;
      }
      return rete;
    })
  );
});
