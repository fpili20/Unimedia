// Service worker di MediaCA: rende l'app installabile, usabile offline
// e sempre aggiornata.
//
// Strategia "prima la rete": a ogni apertura l'app scarica i file nuovi
// (così dopo ogni pubblicazione è già aggiornata) e usa la copia salvata
// solo se la rete manca o è troppo lenta. I voti dell'utente stanno nel
// localStorage, che il service worker non tocca mai: gli aggiornamenti
// non cancellano nessun dato.
//
// Se l'app resta aperta in background mentre esce una versione nuova,
// la pagina chiede un controllo (richieste con ?controllo) e il service
// worker la avvisa: la pagina mostra il banner "Nuova versione".
//
// Gestisce solo richieste GET verso questo stesso sito: non c'è altro.
"use strict";

const CACHE = "mediaca";
const ATTESA_RETE_MS = 3000;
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
  "versione.json",
];

self.addEventListener("install", (ev) => {
  ev.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(GUSCIO.map((u) => new Request(u, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((chiavi) => Promise.all(chiavi.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// impronta di un file: cambia quando cambia il contenuto
function impronta(risposta) {
  if (!risposta) return "";
  const h = risposta.headers;
  return h.get("etag") || h.get("last-modified") || h.get("content-length") || "";
}

async function avvisaClient() {
  const lista = await self.clients.matchAll({ type: "window" });
  for (const c of lista) c.postMessage({ tipo: "nuova-versione" });
}

self.addEventListener("fetch", (ev) => {
  const req = ev.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;

  const controllo = url.searchParams.has("controllo");
  // Le pagine (navigazione) usano sempre la pagina principale dell'app.
  // Chiave "./" e non "index.html": molti hosting (Cloudflare Pages)
  // reindirizzano index.html a "/", e il browser rifiuta di aprire una
  // pagina con una risposta reindirizzata presa dalla cache.
  let chiave;
  if (req.mode === "navigate") chiave = "./";
  else {
    url.search = "";
    chiave = url.href;
  }

  ev.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const salvata = await cache.match(chiave);

    const rete = fetch(controllo ? new Request(url.href, { cache: "no-store" }) : req)
      .then(async (risposta) => {
        if (risposta.ok && risposta.type === "basic" && !risposta.redirected) {
          const cambiata = salvata && impronta(salvata) !== impronta(risposta);
          await cache.put(chiave, risposta.clone());
          // controllo in background: la pagina aperta è vecchia, va avvisata
          if (controllo && cambiata) await avvisaClient();
        }
        return risposta;
      });

    if (!salvata) return rete;

    // prima la rete, ma senza far aspettare troppo se è lenta
    const tempo = new Promise((ok) => setTimeout(() => ok(null), ATTESA_RETE_MS));
    const vincitore = await Promise.race([rete.catch(() => null), tempo]);
    if (vincitore) return vincitore;
    // rete lenta o assente: copia salvata. Se poi arriva una versione
    // diversa, la pagina appena aperta è già vecchia: avvisala.
    ev.waitUntil(
      rete.then((r) => { if (r.ok && impronta(r) !== impronta(salvata)) return avvisaClient(); }).catch(() => {})
    );
    return salvata;
  })());
});
