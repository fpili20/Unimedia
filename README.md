# MediaCA

Calcolatore della media ponderata per gli studenti dell'Università di Cagliari,
in stile app iOS e pensato prima di tutto per il telefono.
Scegli in sequenza anno di immatricolazione, facoltà e corso (oppure cercalo per nome): compaiono gli esami del piano di studi
con i CFU già compilati. Inserisci i voti, correggi i CFU se serve, aggiungi
esami fuori piano. Strumento **non ufficiale**.

## Come funziona

```
scripts/scrape.py  ──(una volta l'anno, offline)──►  site/data/*.json  ──►  sito statico (Cloudflare Pages)
                                                                          │
                                         browser dell'utente ◄────────────┘
                                         (ricerca, calcolo e voti: tutto in locale)
```

- **Nessun backend e nessun database online.** Il sito è fatto solo di file
  statici: HTML, CSS, JS e JSON.
- **La ricerca senza database:** `site/data/index.json` (circa 100 KB) contiene
  l'elenco dei corsi con nome, classe, area e sede. Il browser lo scarica una
  volta e lo filtra in JavaScript mentre scrivi. Con circa 550 righe è
  istantaneo. Quando scegli un corso viene scaricato solo il suo file
  `site/data/corsi/<anno>-<id>.json`.
- **Privacy:** voti, CFU modificati ed esami aggiunti vengono salvati in
  `localStorage`, cioè solo nel browser di quel dispositivo. Non c'è nessun
  server che possa riceverli, quindi un utente non vede mai i dati di un altro.
  Per cambiare dispositivo si usa *Esporta/Importa backup* (un file JSON locale).

## Sicurezza

- Senza database non esiste la **SQL injection**, e senza server da
  amministrare la superficie d'attacco è minima.
- **XSS:** il DOM si costruisce solo con `createElement`/`textContent`, mai con
  `innerHTML`. Il testo inserito dall'utente e i dati del catalogo vengono
  sempre mostrati come testo.
- **Content-Security-Policy** restrittiva (in `<meta>` e in `site/_headers`):
  sono ammessi solo script e stili del sito stesso, nessuna risorsa esterna,
  niente script inline.
- **Zero dipendenze** di terze parti, sia nel frontend sia nello scraper
  (solo la libreria standard di Python).
- I backup importati vengono validati campo per campo prima dell'uso.
- Tema chiaro/scuro con il pulsante in alto a destra (`theme.js`, caricato prima del CSS per evitare il lampo di colore).
- Niente `alert()`/`confirm()`: le conferme usano un foglio in stile iOS dentro la pagina.

## Aggiornare i dati

```bash
python3 scripts/scrape.py              # tutte le coorti dal 2021
python3 scripts/scrape.py --anni 2026  # solo una coorte
```

Lo scraper fa una richiesta per anno di immatricolazione all'API JSON pubblica
del catalogo corsi, con pause tra una richiesta e l'altra e uno User-Agent che
lo identifica. Salva in cache le risposte grezze in `data-raw/` (ignorata da
git) e tiene solo nome dell'insegnamento, CFU, anno e gruppo. I nomi dei
docenti e gli altri dati personali vengono scartati.
Il workflow `.github/workflows/aggiorna-dati.yml` lo esegue ogni anno il 1° ottobre.

Gli esami integrati con più moduli si compilano modulo per modulo, ognuno con i suoi CFU e il suo voto; con lo switch «Voto unico» si inserisce invece un solo voto per l'esame.

Le attività che di solito danno un'idoneità (tirocini, prova finale, abilità
linguistiche/informatiche) vengono proposte con «Idoneo» come prima opzione,
ma l'utente può sempre inserire un voto.

## Provarlo in locale

```bash
cd site && python3 -m http.server 8000
```

## Pubblicazione

### Cloudflare Pages (consigliato)

Nella dashboard di Cloudflare: *Workers & Pages → Create → Pages → Connect to Git*,
scegli il repository e imposta:

- **Production branch:** `main`
- **Framework preset:** None
- **Build command:** (vuoto)
- **Build output directory:** `site`

Cloudflare applica gli header di sicurezza di `site/_headers` e ripubblica a ogni push
su `main`. Il workflow dei dati (`aggiorna-dati.yml`) salva i nuovi piani di studio su `main`.

### App sul telefono (PWA)

Il sito è una web app installabile: `manifest.webmanifest`, icone in `site/icone/`
e un service worker (`sw.js`) che la rende usabile offline. Il service worker
scarica prima la versione online (copia salvata solo se la rete manca o è lenta),
quindi dopo ogni pubblicazione l'app installata si aggiorna alla riapertura; se è
già aperta compare il banner «Nuova versione». In fondo alla pagina c'è la data
della versione: prima di pubblicare si aggiorna con `python3 scripts/versione.py`
(il workflow dei dati lo fa da solo). I voti nel `localStorage` non
vengono mai toccati dagli aggiornamenti. Su iPhone: Safari →
Condividi → *Aggiungi alla schermata Home*. Su Android: Chrome → menu → *Installa app*.

Nel browser compare un banner «Installa MediaCA»: dove il browser lo permette
(Chrome, Edge, Samsung Internet) il pulsante installa direttamente, altrove
(Safari, Firefox) «Come fare» mostra le istruzioni. Chiuso con la ✕, torna dopo 30 giorni.

Finché non arriva l'autorizzazione dell'Ateneo il sito chiede ai motori di ricerca
di non indicizzarlo (`noindex`).

### GitHub Pages

Alternativa non attiva: *Settings → Pages → Source: GitHub Actions*, poi si avvia
a mano il workflow `pages.yml`, che pubblica la cartella `site/`.

## Note legali

- I dati (nomi degli insegnamenti e CFU) sono informazioni pubbliche,
  pubblicate dall'Ateneo, una Pubblica Amministrazione (art. 52 CAD, D.Lgs.
  36/2006). Sono fatti, non contenuti creativi.
- Il sito **non linka e non incorpora** pagine del catalogo Cineca (niente
  deep linking né framing) e non ne riusa grafica o testi. La fonte viene solo
  citata.
- Si dichiara chiaramente come strumento non ufficiale e non usa loghi
  dell'Ateneo.
- Prima della pubblicazione è consigliato chiedere conferma scritta all'Ateneo
  (Direzione didattica / servizi informatici), per mettersi al riparo dal
  diritto *sui generis* sulle banche dati (art. 102-bis L. 633/1941).
