// Unimedia: tutto il calcolo avviene nel browser.
// I dati dell'utente (voti, CFU modificati, esami aggiunti) restano in localStorage
// e non vengono mai inviati da nessuna parte: il sito non ha backend.
//
// Sicurezza: il DOM si costruisce solo con createElement/textContent, mai
// con innerHTML, così né i dati del catalogo né il testo inserito
// dall'utente possono iniettare HTML o script (XSS). In più la
// Content-Security-Policy in index.html blocca gli script esterni e inline.
"use strict";

const CHIAVE = "unimedia:v1";
const LIBERO = "__libero";
const FILE_OK = /^\d{4}-\d{1,12}\.json$/;
const VOTI = Array.from({ length: 13 }, (_, i) => 18 + i);

const $ = (id) => document.getElementById(id);

function el(tag, attrs = {}, ...figli) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : String(v));
  }
  for (const f of figli) if (f != null) n.append(f);
  return n;
}

// ---------- stato salvato in locale ----------

function statoVuoto() {
  return { versione: 1, coorte: null, corso: null, lode: 30, piani: {} };
}

function carica() {
  try {
    const s = JSON.parse(localStorage.getItem(CHIAVE));
    return pulisciStato(s) || statoVuoto();
  } catch {
    return statoVuoto();
  }
}

function salva() {
  try {
    localStorage.setItem(CHIAVE, JSON.stringify(stato));
  } catch {
    /* spazio pieno o storage disabilitato: l'app funziona comunque per la sessione */
  }
}

const numero = (x, min, max) => (typeof x === "number" && Number.isFinite(x) && x >= min && x <= max ? x : null);
const stringa = (x, max) => (typeof x === "string" ? x.slice(0, max) : null);

function pulisciVoto(v) {
  if (!v || typeof v !== "object") return null;
  if (v.v === "I") return { v: "I", l: false };
  const n = numero(v.v, 18, 30);
  if (n === null || !Number.isInteger(n)) return null;
  return { v: n, l: n === 30 && v.l === true };
}

function pulisciPiano(p) {
  const out = { percorso: 0, voti: {}, cfu: {}, extra: [] };
  if (!p || typeof p !== "object") return out;
  out.percorso = Number.isInteger(p.percorso) && p.percorso >= 0 && p.percorso < 100 ? p.percorso : 0;
  for (const [id, v] of Object.entries(p.voti || {}).slice(0, 2000)) {
    const pv = pulisciVoto(v);
    if (pv && id.length <= 64) out.voti[id] = pv;
  }
  for (const [id, c] of Object.entries(p.cfu || {}).slice(0, 2000)) {
    const n = numero(c, 0, 60);
    if (n !== null && id.length <= 64) out.cfu[id] = n;
  }
  for (const e of (Array.isArray(p.extra) ? p.extra : []).slice(0, 200)) {
    const nome = stringa(e && e.nome, 120);
    const cfu = numero(e && e.cfu, 0.5, 60);
    const voto = pulisciVoto(e);
    if (nome && cfu !== null && voto) out.extra.push({ id: stringa(e.id, 40) || nuovoId(), nome, cfu, ...voto });
  }
  return out;
}

function pulisciStato(s) {
  if (!s || typeof s !== "object" || s.versione !== 1) return null;
  const out = statoVuoto();
  out.coorte = Number.isInteger(s.coorte) ? s.coorte : null;
  out.corso = s.corso === LIBERO || (typeof s.corso === "string" && FILE_OK.test(s.corso)) ? s.corso : null;
  out.lode = [30, 31, 32, 33].includes(s.lode) ? s.lode : 30;
  for (const [k, p] of Object.entries(s.piani || {}).slice(0, 50)) {
    if (k === LIBERO || FILE_OK.test(k)) out.piani[k] = pulisciPiano(p);
  }
  return out;
}

function nuovoId() {
  return "x" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

let stato = carica();
let indice = { aggiornato: "", corsi: [] };
let corsoCorrente = null; // dati del piano scaricati (JSON statico)

function piano() {
  if (!stato.corso) return null;
  if (!stato.piani[stato.corso]) stato.piani[stato.corso] = pulisciPiano(null);
  return stato.piani[stato.corso];
}

// ---------- ricerca corso (tutta lato client) ----------

const normalizza = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function preparaIndice() {
  for (const c of indice.corsi) {
    c._cerca = normalizza([c.nome, c.classe, c.area, c.tipo, c.sede].join(" "));
  }
}

function riempiCoorti() {
  const sel = $("coorte");
  const anni = [...new Set(indice.corsi.map((c) => c.coorte))].sort((a, b) => b - a);
  sel.replaceChildren(...anni.map((a) => el("option", { value: a, text: `${a}/${a + 1}` })));
  if (!anni.includes(stato.coorte)) stato.coorte = anni[0] ?? null;
  sel.value = stato.coorte;
}

function aggiornaRisultati() {
  const parole = normalizza($("cerca").value.trim()).split(/\s+/).filter(Boolean);
  const trovati = indice.corsi.filter(
    (c) => c.coorte === stato.coorte && parole.every((p) => c._cerca.includes(p))
  );
  const lista = $("risultati");
  if (!trovati.length) {
    lista.replaceChildren(el("li", { class: "vuoto", text: "Nessun corso trovato." }));
    return;
  }
  lista.replaceChildren(
    ...trovati.slice(0, 80).map((c) =>
      el("li", {},
        el("button", { type: "button", onclick: () => scegliCorso(c.file) },
          el("span", { text: c.nome }),
          el("span", { class: "meta", text: [c.tipo, c.classe, c.area, c.sede].filter(Boolean).join(" · ") })
        )
      )
    )
  );
}

// ---------- caricamento piano ----------

async function scegliCorso(file) {
  stato.corso = file;
  salva();
  await mostraCorso();
}

async function mostraCorso() {
  corsoCorrente = null;
  const info = stato.corso === LIBERO ? null : indice.corsi.find((c) => c.file === stato.corso);
  if (stato.corso && stato.corso !== LIBERO && !info) stato.corso = null;

  const box = $("corso-selezionato");
  if (!stato.corso) {
    box.hidden = true;
    $("ricerca-corso").hidden = false;
    $("sezione-esami").hidden = $("sezione-extra").hidden = $("risultato").hidden = true;
    aggiornaRisultati();
    return;
  }

  box.replaceChildren(
    el("div", {},
      el("strong", { text: info ? info.nome : "Nessun piano: solo esami inseriti a mano" }),
      info ? el("span", { class: "meta", text: `Immatricolazione ${info.coorte}/${info.coorte + 1} · ${info.tipo} · ${info.classe}` }) : null
    ),
    el("button", { type: "button", class: "link", text: "Cambia corso", onclick: () => { stato.corso = null; salva(); mostraCorso(); } })
  );
  box.hidden = false;
  $("ricerca-corso").hidden = true;
  $("sezione-extra").hidden = $("risultato").hidden = false;

  if (info) {
    $("sezione-esami").hidden = false;
    $("esami").replaceChildren(el("p", { class: "hint", text: "Caricamento del piano…" }));
    try {
      const r = await fetch("data/corsi/" + info.file, { credentials: "omit" });
      if (!r.ok) throw new Error(r.status);
      corsoCorrente = await r.json();
    } catch {
      $("esami").replaceChildren(el("p", { class: "errore", text: "Impossibile caricare il piano di studi. Riprova più tardi." }));
      return;
    }
    renderPercorsi();
  } else {
    // Nessun piano: resta solo l'impostazione della lode.
    $("sezione-esami").hidden = false;
    $("wrap-percorso").hidden = true;
    $("esami").replaceChildren();
  }
  renderExtra();
  ricalcola();
}

function renderPercorsi() {
  const p = piano();
  const percorsi = corsoCorrente.percorsi;
  if (p.percorso >= percorsi.length) p.percorso = 0;
  const sel = $("percorso");
  sel.replaceChildren(...percorsi.map((x, i) => el("option", { value: i, text: x.nome })));
  sel.value = p.percorso;
  $("wrap-percorso").hidden = percorsi.length < 2;
  renderEsami();
}

function esamiPercorso() {
  if (!corsoCorrente) return [];
  const per = corsoCorrente.percorsi[piano().percorso];
  return per.anni.flatMap((a) => a.gruppi.flatMap((g) => g.esami));
}

function selectVoto(valore, idoneita, onchange) {
  const opz = [el("option", { value: "", text: "—" })];
  const idon = el("option", { value: "I", text: "Idoneo" });
  if (idoneita) opz.push(idon);
  opz.push(...VOTI.map((v) => el("option", { value: v, text: v })));
  if (!idoneita) opz.push(idon);
  const s = el("select", { "aria-label": "Voto", onchange }, ...opz);
  s.value = valore == null ? "" : String(valore);
  return s;
}

function rigaEsame(e) {
  const p = piano();
  const v = p.voti[e.id];
  const riga = el("div", { class: "esame" });

  const cfu = el("input", {
    type: "number", min: 0, max: 60, step: 0.5, inputmode: "decimal",
    value: p.cfu[e.id] ?? e.cfu, "aria-label": `CFU di ${e.nome}`,
    title: `CFU previsti dal piano: ${e.cfu}`,
  });
  const lode = el("input", { type: "checkbox", "aria-label": `Lode in ${e.nome}` });
  const voto = selectVoto(v && v.v, e.idoneita, () => {
    const val = voto.value;
    if (!val) delete p.voti[e.id];
    else p.voti[e.id] = { v: val === "I" ? "I" : Number(val), l: val === "30" && lode.checked };
    aggiorna();
  });

  const aggiorna = () => {
    const cur = p.voti[e.id];
    lode.disabled = !cur || cur.v !== 30;
    if (lode.disabled) lode.checked = false;
    riga.classList.toggle("fatto", !!cur);
    riga.classList.toggle("idon", !!cur && cur.v === "I");
    cfu.classList.toggle("cfu-mod", p.cfu[e.id] !== undefined);
    salva();
    ricalcola();
  };

  cfu.addEventListener("change", () => {
    const n = Number(cfu.value);
    if (cfu.value === "" || n === e.cfu) {
      delete p.cfu[e.id];
      cfu.value = e.cfu;
    } else if (Number.isFinite(n) && n >= 0 && n <= 60) {
      p.cfu[e.id] = n;
    } else {
      cfu.value = p.cfu[e.id] ?? e.cfu;
    }
    aggiorna();
  });
  lode.checked = !!(v && v.l);
  lode.addEventListener("change", () => {
    if (p.voti[e.id]) p.voti[e.id].l = lode.checked;
    aggiorna();
  });

  riga.append(
    el("div", { class: "nome" }, e.nome, e.moduli ? el("span", { class: "moduli", text: "Moduli: " + e.moduli.join(", ") }) : null),
    cfu,
    voto,
    el("div", { class: "opz" }, el("label", {}, lode, "Lode"))
  );
  // stato iniziale senza salvare
  lode.disabled = !v || v.v !== 30;
  riga.classList.toggle("fatto", !!v);
  riga.classList.toggle("idon", !!v && v.v === "I");
  cfu.classList.toggle("cfu-mod", p.cfu[e.id] !== undefined);
  return riga;
}

function renderEsami() {
  const p = piano();
  const per = corsoCorrente.percorsi[p.percorso];
  const blocchi = per.anni.map((a) => {
    const titolo = a.anno == null ? "Altre attività" : `${a.anno}° anno`;
    const gruppi = a.gruppi.map((g) => {
      const righe = g.esami.map(rigaEsame);
      if (!g.scelta) {
        return el("div", {}, a.gruppi.length > 1 ? el("div", { class: "gruppo-titolo", text: g.nome }) : null, ...righe);
      }
      const compilati = g.esami.filter((e) => p.voti[e.id]).length;
      return el("details", { class: "gruppo", open: compilati > 0 },
        el("summary", { text: `${g.nome} (a scelta, ${g.esami.length} esami)` }), ...righe);
    });
    return el("div", { class: "anno" }, el("h3", { text: titolo }), ...gruppi);
  });
  $("esami").replaceChildren(...blocchi);
}

// ---------- esami aggiunti a mano ----------

function renderExtra() {
  const p = piano();
  $("lista-extra").replaceChildren(
    ...p.extra.map((e) =>
      el("li", {},
        el("span", { text: `${e.nome}: ${e.v === "I" ? "Idoneo" : e.v + (e.l ? " e lode" : "")} · ${e.cfu} CFU` }),
        el("button", {
          type: "button", class: "danger small", text: "Rimuovi", "aria-label": `Rimuovi ${e.nome}`,
          onclick: () => { p.extra = p.extra.filter((x) => x.id !== e.id); salva(); renderExtra(); ricalcola(); },
        })
      )
    )
  );
}

function initFormExtra() {
  const f = $("form-extra");
  f.elements.voto.replaceChildren(
    el("option", { value: "", text: "—" }),
    ...VOTI.map((v) => el("option", { value: v, text: v })),
    el("option", { value: "I", text: "Idoneo" })
  );
  f.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const nome = f.elements.nome.value.trim().slice(0, 120);
    const cfu = Number(f.elements.cfu.value);
    const vs = f.elements.voto.value;
    const err = $("errore-extra");
    if (!nome) return (err.textContent = "Scrivi il nome dell'esame.");
    if (!(cfu >= 0.5 && cfu <= 60)) return (err.textContent = "I CFU devono essere tra 0,5 e 60.");
    if (!vs) return (err.textContent = "Scegli il voto.");
    const p = piano();
    if (p.extra.length >= 200) return (err.textContent = "Hai raggiunto il numero massimo di esami aggiunti.");
    err.textContent = "";
    p.extra.push({ id: nuovoId(), nome, cfu, v: vs === "I" ? "I" : Number(vs), l: vs === "30" && f.elements.lode.checked });
    f.reset();
    salva();
    renderExtra();
    ricalcola();
    f.elements.nome.focus();
  });
}

// ---------- calcolo ----------

function ricalcola() {
  const p = piano();
  if (!p) return;
  const voti = [];
  let cfuTot = 0;
  for (const e of esamiPercorso()) {
    const v = p.voti[e.id];
    if (!v) continue;
    const cfu = p.cfu[e.id] ?? e.cfu;
    cfuTot += cfu;
    if (v.v !== "I") voti.push({ voto: v.l ? stato.lode : v.v, cfu });
  }
  for (const e of p.extra) {
    cfuTot += e.cfu;
    if (e.v !== "I") voti.push({ voto: e.l ? stato.lode : e.v, cfu: e.cfu });
  }
  const somCfu = voti.reduce((s, x) => s + x.cfu, 0);
  const pond = somCfu > 0 ? voti.reduce((s, x) => s + x.voto * x.cfu, 0) / somCfu : null;
  const arit = voti.length ? voti.reduce((s, x) => s + x.voto, 0) / voti.length : null;
  const fmt = (x) => (x == null ? "–" : x.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  $("r-pond").textContent = fmt(pond);
  $("r-base").textContent = fmt(pond == null ? null : (pond * 110) / 30);
  $("r-arit").textContent = fmt(arit);
  $("r-cfu").textContent = cfuTot.toLocaleString("it-IT");
}

// ---------- backup ----------

function initDati() {
  $("esporta").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(stato, null, 2)], { type: "application/json" });
    const a = el("a", { href: URL.createObjectURL(blob), download: "unimedia-backup.json" });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $("importa").addEventListener("change", async (ev) => {
    const file = ev.target.files[0];
    ev.target.value = "";
    const err = $("errore-dati");
    if (!file) return;
    if (file.size > 1_000_000) return (err.textContent = "Il file è troppo grande.");
    try {
      const nuovo = pulisciStato(JSON.parse(await file.text()));
      if (!nuovo) throw new Error();
      if (!confirm("Il backup sostituirà i dati salvati in questo browser. Continuare?")) return;
      stato = nuovo;
      err.textContent = "";
      salva();
      avvia();
    } catch {
      err.textContent = "File di backup non valido.";
    }
  });
  $("cancella").addEventListener("click", () => {
    if (!confirm("Cancellare tutti i voti e gli esami salvati in questo browser?")) return;
    localStorage.removeItem(CHIAVE);
    stato = statoVuoto();
    avvia();
  });
}

// ---------- avvio ----------

function avvia() {
  riempiCoorti();
  $("valore-lode").value = stato.lode;
  mostraCorso();
}

async function init() {
  initFormExtra();
  initDati();
  $("coorte").addEventListener("change", (ev) => { stato.coorte = Number(ev.target.value); salva(); aggiornaRisultati(); });
  $("cerca").addEventListener("input", aggiornaRisultati);
  $("senza-corso").addEventListener("click", () => scegliCorso(LIBERO));
  $("percorso").addEventListener("change", (ev) => { piano().percorso = Number(ev.target.value); salva(); renderEsami(); ricalcola(); });
  $("valore-lode").addEventListener("change", (ev) => { stato.lode = Number(ev.target.value); salva(); ricalcola(); });

  try {
    const r = await fetch("data/index.json", { credentials: "omit" });
    if (!r.ok) throw new Error(r.status);
    const dati = await r.json();
    indice = { aggiornato: String(dati.aggiornato || ""), corsi: (dati.corsi || []).filter((c) => FILE_OK.test(c.file)) };
  } catch {
    $("risultati").replaceChildren(el("li", { class: "errore", text: "Impossibile caricare l'elenco dei corsi." }));
  }
  preparaIndice();
  $("aggiornato").textContent = indice.aggiornato ? "aggiornati al " + new Date(indice.aggiornato).toLocaleDateString("it-IT") : "";
  avvia();
}

init();
