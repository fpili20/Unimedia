// MediaCA: tutto il calcolo avviene nel browser.
// I dati dell'utente (voti, CFU modificati, esami aggiunti) restano in localStorage
// e non vengono mai inviati da nessuna parte: il sito non ha backend.
//
// Sicurezza: il DOM si costruisce solo con createElement/textContent, mai
// con innerHTML, così né i dati del catalogo né il testo inserito
// dall'utente possono iniettare HTML o script (XSS). In più la
// Content-Security-Policy in index.html blocca gli script esterni e inline.
"use strict";

const CHIAVE = "mediaca:v1";
const CHIAVE_VECCHIA = "mediora:v1"; // nome precedente dell'app: i dati salvati restano leggibili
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
  return { versione: 1, coorte: null, area: null, corso: null, lode: 30, piani: {} };
}

function carica() {
  try {
    return pulisciStato(JSON.parse(localStorage.getItem(CHIAVE) ?? localStorage.getItem(CHIAVE_VECCHIA))) || statoVuoto();
  } catch {
    return statoVuoto();
  }
}

function salva() {
  try {
    localStorage.setItem(CHIAVE, JSON.stringify(stato));
  } catch {
    /* storage pieno o disabilitato: l'app funziona comunque per la sessione */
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
  const out = { percorso: 0, voti: {}, cfu: {}, unico: {}, extra: [] };
  if (!p || typeof p !== "object") return out;
  if (p.moduli === "singoli") out.moduli = "singoli";
  out.percorso = Number.isInteger(p.percorso) && p.percorso >= 0 && p.percorso < 100 ? p.percorso : 0;
  for (const [id, v] of Object.entries(p.voti || {}).slice(0, 2000)) {
    const pv = pulisciVoto(v);
    if (pv && id.length <= 140) out.voti[id] = pv;
  }
  for (const [id, c] of Object.entries(p.cfu || {}).slice(0, 2000)) {
    const n = numero(c, 0, 60);
    if (n !== null && id.length <= 140) out.cfu[id] = n;
  }
  for (const [id, u] of Object.entries(p.unico || {}).slice(0, 2000)) {
    if (u === true && id.length <= 64) out.unico[id] = true;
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
  out.area = stringa(s.area, 120);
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
let corsoCorrente = null; // piano del corso scelto (JSON statico)

function piano() {
  if (!stato.corso) return null;
  if (!stato.piani[stato.corso]) stato.piani[stato.corso] = pulisciPiano(null);
  return stato.piani[stato.corso];
}

// ---------- foglio di conferma (al posto di confirm()) ----------

function chiedi(testo, etichetta, distruttiva = false) {
  return new Promise((risolvi) => {
    const sfondo = $("foglio");
    const ok = $("foglio-ok");
    const annulla = $("foglio-annulla");
    $("foglio-testo").textContent = testo;
    ok.textContent = etichetta;
    ok.classList.toggle("rosso", distruttiva);
    const prima = document.activeElement;
    const chiudi = (esito) => {
      sfondo.hidden = true;
      ok.onclick = annulla.onclick = sfondo.onclick = document.onkeydown = null;
      if (prima && prima.focus) prima.focus();
      risolvi(esito);
    };
    ok.onclick = () => chiudi(true);
    annulla.onclick = () => chiudi(false);
    sfondo.onclick = (ev) => { if (ev.target === sfondo) chiudi(false); };
    document.onkeydown = (ev) => { if (ev.key === "Escape") chiudi(false); };
    sfondo.hidden = false;
    annulla.focus();
  });
}

// ---------- ricerca corso (tutta lato client, nessun database) ----------

const normalizza = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function preparaIndice() {
  for (const c of indice.corsi) c._cerca = normalizza([c.nome, c.classe, c.area, c.tipo, c.sede].join(" "));
}

const ORDINE_TIPI = ["Triennale", "Ciclo unico 5 anni", "Ciclo unico 6 anni", "Magistrale"];

// Selezione in sequenza: anno di immatricolazione -> facoltà -> corso.
function riempiSelezione() {
  const anni = [...new Set(indice.corsi.map((c) => c.coorte))].sort((a, b) => b - a);
  if (!anni.includes(stato.coorte)) stato.coorte = null;
  const delAnno = indice.corsi.filter((c) => c.coorte === stato.coorte);
  const aree = [...new Set(delAnno.map((c) => c.area))].sort((a, b) => a.localeCompare(b, "it"));
  if (!aree.includes(stato.area)) stato.area = null;
  const delArea = delAnno.filter((c) => c.area === stato.area);

  const scegli = (testo = "Scegli") => el("option", { value: "", text: testo });
  const selAnno = $("coorte");
  selAnno.replaceChildren(scegli(), ...anni.map((a) => el("option", { value: a, text: `${a}/${a + 1}` })));
  selAnno.value = stato.coorte ?? "";

  const selFac = $("facolta");
  selFac.replaceChildren(scegli(stato.coorte ? "Scegli" : "—"), ...aree.map((a) => el("option", { value: a, text: titoloCorso(a) })));
  selFac.value = stato.area ?? "";
  selFac.disabled = !stato.coorte;

  const selCorso = $("corso");
  const contaNomi = {};
  for (const c of delArea) contaNomi[c.tipo + c.nome] = (contaNomi[c.tipo + c.nome] || 0) + 1;
  const gruppi = ORDINE_TIPI.map((tipo) => {
    const corsi = delArea.filter((c) => c.tipo === tipo);
    if (!corsi.length) return null;
    return el("optgroup", { label: tipo },
      ...corsi.map((c) => el("option", {
        value: c.file,
        text: titoloCorso(c.nome) + (contaNomi[c.tipo + c.nome] > 1 ? ` (${c.classe})` : ""),
      }))
    );
  });
  selCorso.replaceChildren(scegli(stato.area ? "Scegli" : "—"), ...gruppi.filter(Boolean));
  selCorso.value = "";
  selCorso.disabled = !stato.area;

  for (const sel of [selAnno, selFac, selCorso]) sel.classList.toggle("scelto-ok", !!sel.value);
}

// Ricerca libera: mostra al massimo pochi risultati e solo mentre si scrive.
function aggiornaRisultati() {
  const parole = normalizza($("cerca").value.trim()).split(/\s+/).filter(Boolean);
  const lista = $("risultati");
  if (!parole.length) {
    lista.replaceChildren();
    return;
  }
  const trovati = indice.corsi.filter(
    (c) => (!stato.coorte || c.coorte === stato.coorte) && parole.every((p) => c._cerca.includes(p))
  );
  if (!trovati.length) {
    lista.replaceChildren(el("li", { class: "vuoto", text: "Nessun corso trovato." }));
    return;
  }
  lista.replaceChildren(
    ...trovati.slice(0, 8).map((c) =>
      el("li", {},
        el("button", { type: "button", class: "risultato", onclick: () => { $("cerca").value = ""; scegliCorso(c.file); } },
          el("span", {},
            el("span", { class: "nome", text: titoloCorso(c.nome) }),
            el("span", { class: "meta", text: [c.tipo, c.classe, stato.coorte ? null : `immatricolazione ${c.coorte}/${c.coorte + 1}`].filter(Boolean).join(" · ") })
          )
        )
      )
    )
  );
}

// "ABILITA' LINGUISTICHE - B1" -> "Abilità linguistiche - B1"
const MAIUSCOLE = new Set(["ii", "iii", "iv", "vi", "vii", "viii", "ix", "xi", "xii", "cfu", "ict", "ue"]);
function titoloCorso(s) {
  let t = s.toLocaleLowerCase("it-IT")
    // accenti scritti con l'apostrofo a fine parola: "attivita'" -> "attività"
    .replace(/([aeiou])'(?=\s|$|[,.;:)\-])/g, (_, v) => ({ a: "à", e: "è", i: "ì", o: "ò", u: "ù" })[v])
    // sigle con numeri (B1, C2, 3D) e numeri romani in maiuscolo
    // e lettere singole come "Lingua B" (ma non "d'Italia")
    .replace(/[\p{L}\d]+/gu, (w, pos, tutto) =>
      /\d/.test(w) || MAIUSCOLE.has(w) || (/^[b-df-hj-np-tv-z]$/.test(w) && tutto[pos + 1] !== "'")
        ? w.toLocaleUpperCase("it-IT")
        : w
    );
  return t.charAt(0).toLocaleUpperCase("it-IT") + t.slice(1);
}

// ---------- caricamento piano ----------

async function scegliCorso(file) {
  stato.corso = file;
  salva();
  await mostraCorso();
  window.scrollTo({ top: 0 });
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
    aggiornaBarra();
    riempiSelezione();
    aggiornaRisultati();
    return;
  }

  box.replaceChildren(
    el("div", { class: "scelto" },
      el("div", { class: "info" },
        el("strong", { text: info ? titoloCorso(info.nome) : "Solo esami inseriti a mano" }),
        el("span", { class: "meta", text: info ? `${info.tipo} · ${info.classe} · immatricolazione ${info.coorte}/${info.coorte + 1}` : "Nessun piano di studi caricato" })
      ),
      el("button", { type: "button", class: "bottone-testo", text: "Cambia", onclick: () => { stato.corso = null; salva(); mostraCorso(); } })
    )
  );
  box.hidden = false;
  $("ricerca-corso").hidden = true;
  $("sezione-esami").hidden = $("sezione-extra").hidden = $("risultato").hidden = false;

  if (info) {
    $("esami").replaceChildren(el("p", { class: "didascalia", text: "Caricamento del piano…" }));
    try {
      const r = await fetch("data/corsi/" + info.file, { credentials: "omit" });
      if (!r.ok) throw new Error(r.status);
      corsoCorrente = await r.json();
    } catch {
      $("esami").replaceChildren(el("p", { class: "didascalia errore", text: "Impossibile caricare il piano di studi. Riprova più tardi." }));
      return;
    }
    renderPercorsi();
  } else {
    $("wrap-percorso").hidden = true;
    $("esami").replaceChildren();
  }
  renderExtra();
  ricalcola();
  aggiornaBarra();
}

function renderPercorsi() {
  const p = piano();
  const percorsi = corsoCorrente.percorsi;
  if (p.percorso >= percorsi.length) p.percorso = 0;
  const sel = $("percorso");
  sel.replaceChildren(...percorsi.map((x, i) => el("option", { value: i, text: titoloCorso(x.nome) })));
  sel.value = p.percorso;
  $("wrap-percorso").hidden = percorsi.length < 2;
  renderEsami();
}

function esamiPercorso() {
  if (!corsoCorrente) return [];
  return corsoCorrente.percorsi[piano().percorso].anni.flatMap((a) => a.gruppi.flatMap((g) => g.esami));
}

// Un esame con più moduli si compila per modulo (ognuno con voto e CFU),
// a meno che l'utente scelga "Voto unico" per quell'esame.
const chiaveModulo = (e, m) => `${e.id}::${m.id}`;
const perModuli = (e) => Array.isArray(e.moduli) && e.moduli.length > 1 && !piano().unico[e.id];

// Le unità che ricevono un voto: l'esame stesso oppure i suoi moduli.
function unitaVoto(e) {
  if (perModuli(e)) return e.moduli.map((m) => ({ chiave: chiaveModulo(e, m), cfu: m.cfu }));
  return [{ chiave: e.id, cfu: e.cfu }];
}
const haVoto = (e) => unitaVoto(e).some((u) => piano().voti[u.chiave]);

// "Solo esami completi": un esame a moduli conta solo quando tutti i moduli
// hanno un voto, come per la borsa di studio e i requisiti di merito.
const soloCompleti = () => piano().moduli !== "singoli"; // predefinito: solo completi
const haModuli = (e) => Array.isArray(e.moduli) && e.moduli.length > 1;
const moduliFatti = (e) => e.moduli.filter((m) => piano().voti[chiaveModulo(e, m)]).length;
const inSospeso = (e) => soloCompleti() && perModuli(e) && moduliFatti(e) > 0 && moduliFatti(e) < e.moduli.length;

function selectVoto(valore, idoneita) {
  const opz = [el("option", { value: "", text: "Voto" })];
  const idon = el("option", { value: "I", text: "Idoneo" });
  if (idoneita) opz.push(idon);
  opz.push(...VOTI.map((v) => el("option", { value: v, text: v })));
  if (!idoneita) opz.push(idon);
  const s = el("select", { class: "voto", "data-vuoto": "Nessun voto" }, ...opz);
  s.value = valore == null ? "" : String(valore);
  return s;
}

// Riga con CFU, voto e lode per una singola unità (esame o modulo).
// u = { chiave, nome, cfu, idoneita, modulo }
function rigaVoto(u, aggiornaConteggio) {
  const p = piano();
  const e = { id: u.chiave, nome: u.nome, cfu: u.cfu, idoneita: u.idoneita };
  const riga = el("div", { class: u.modulo ? "esame modulo" : "esame" });

  const cfu = el("input", {
    type: "number", min: 0, max: 60, step: 0.5, inputmode: "decimal",
    value: p.cfu[e.id] ?? e.cfu, "aria-label": `CFU di ${e.nome}`,
  });
  const boxCfu = el("label", { class: "cfu", title: `CFU previsti dal piano: ${e.cfu}` }, cfu, "CFU");
  const voto = selectVoto(p.voti[e.id] && p.voti[e.id].v, e.idoneita);
  voto.setAttribute("aria-label", `Voto di ${e.nome}`);
  const lode = el("input", { type: "checkbox", class: "switch", "aria-label": `Lode in ${e.nome}` });
  lode.checked = !!(p.voti[e.id] && p.voti[e.id].l);
  const rigaLode = el("label", { class: "riga-lode" }, "Lode", lode);

  const aspetto = () => {
    const cur = p.voti[e.id];
    rigaLode.hidden = !cur || cur.v !== 30;
    riga.classList.toggle("fatto", !!cur);
    riga.classList.toggle("idon", !!cur && cur.v === "I");
    voto.classList.toggle("pieno", !!cur);
    boxCfu.classList.toggle("mod", p.cfu[e.id] !== undefined);
  };
  const cambiato = () => {
    aspetto();
    salva();
    ricalcola();
    if (aggiornaConteggio) aggiornaConteggio();
  };

  voto.addEventListener("change", () => {
    const val = voto.value;
    if (!val) delete p.voti[e.id];
    else p.voti[e.id] = { v: val === "I" ? "I" : Number(val), l: val === "30" && lode.checked };
    if (val !== "30") lode.checked = false;
    cambiato();
  });
  lode.addEventListener("change", () => {
    if (p.voti[e.id]) p.voti[e.id].l = lode.checked;
    cambiato();
  });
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
    cambiato();
  });

  riga.append(
    el("div", { class: "nome" }, titoloCorso(e.nome)),
    boxCfu,
    voto,
    rigaLode
  );
  aspetto();
  return riga;
}

function rigaEsame(e, aggiornaConteggio) {
  const base = { idoneita: e.idoneita };
  if (!(Array.isArray(e.moduli) && e.moduli.length > 1)) {
    return rigaVoto({ ...base, chiave: e.id, nome: e.nome, cfu: e.cfu }, aggiornaConteggio);
  }

  const p = piano();
  const unico = el("input", { type: "checkbox", class: "switch", "aria-label": `Voto unico per ${e.nome}` });
  const sospeso = el("span", { class: "in-sospeso" });
  unico.checked = !!p.unico[e.id];
  const testata = el("div", { class: "testata" },
    el("div", { class: "nome" },
      titoloCorso(e.nome),
      el("span", { class: "moduli", text: `${e.moduli.length} moduli · ${e.cfu} CFU` }),
      sospeso
    ),
    el("label", { class: "unico-switch" }, "Voto unico", unico)
  );
  const aggiorna = () => {
    testata.classList.toggle("fatto", haVoto(e));
    sospeso.textContent = inSospeso(e) ? `${moduliFatti(e)}/${e.moduli.length} moduli · non conteggiato` : "";
    if (aggiornaConteggio) aggiornaConteggio();
  };
  const moduli = el("div", { class: "lista-moduli" },
    ...e.moduli.map((m) => rigaVoto({ ...base, chiave: chiaveModulo(e, m), nome: m.nome, cfu: m.cfu, modulo: true }, aggiorna))
  );
  const votoUnico = rigaVoto({ ...base, chiave: e.id, nome: "Voto dell'esame", cfu: e.cfu, modulo: true }, aggiorna);

  const mostra = () => {
    moduli.hidden = unico.checked;
    votoUnico.hidden = !unico.checked;
  };
  unico.addEventListener("change", () => {
    if (unico.checked) p.unico[e.id] = true;
    else delete p.unico[e.id];
    mostra();
    salva();
    ricalcola();
    aggiorna();
  });
  mostra();
  aggiorna();
  return el("div", { class: "composto" }, testata, moduli, votoUnico);
}

function renderEsami() {
  const p = piano();
  const per = corsoCorrente.percorsi[p.percorso];
  const blocchi = per.anni.map((a) => {
    const titolo = a.anno == null ? "Altre attività offerte" : `${a.anno}° anno`;
    const contenuto = [];
    for (const g of a.gruppi) {
      if (!g.scelta) {
        if (a.gruppi.length > 1) contenuto.push(el("div", { class: "sotto-titolo", text: g.nome }));
        contenuto.push(...g.esami.map((e) => rigaEsame(e)));
        continue;
      }
      const conta = el("span", { class: "conta" });
      const aggiornaConta = () => {
        const n = g.esami.filter(haVoto).length;
        conta.textContent = n ? `${n} di ${g.esami.length}` : `${g.esami.length}`;
      };
      aggiornaConta();
      contenuto.push(
        el("details", { class: "scelta", open: g.esami.some(haVoto) },
          el("summary", {}, el("span", { class: "gt", text: titoloCorso(g.nome) }), conta),
          ...g.esami.map((e) => rigaEsame(e, aggiornaConta))
        )
      );
    }
    return el("div", { class: "anno" }, el("p", { class: "anno-titolo", text: titolo }), el("div", { class: "gruppo" }, ...contenuto));
  });
  $("esami").replaceChildren(...blocchi);
  $("wrap-moduli").hidden = !esamiPercorso().some(haModuli);
  $("modo-moduli").value = soloCompleti() ? "completi" : "singoli";
}

// ---------- esami aggiunti a mano ----------

function renderExtra() {
  const p = piano();
  const lista = $("lista-extra");
  lista.hidden = !p.extra.length;
  lista.replaceChildren(
    ...p.extra.map((e) =>
      el("li", { class: "extra" },
        el("div", { class: "info" }, el("span", { text: e.nome }), el("span", { class: "meta", text: `${e.cfu} CFU` })),
        el("span", { class: "voto-fisso", text: e.v === "I" ? "Idoneo" : e.v + (e.l ? " e lode" : "") }),
        el("button", {
          type: "button", class: "rimuovi", text: "Rimuovi", "aria-label": `Rimuovi ${e.nome}`,
          onclick: () => { p.extra = p.extra.filter((x) => x.id !== e.id); salva(); renderExtra(); ricalcola(); },
        })
      )
    )
  );
}

function initFormExtra() {
  const f = $("form-extra");
  f.elements.voto.replaceChildren(
    el("option", { value: "", text: "Scegli" }),
    ...VOTI.map((v) => el("option", { value: v, text: v })),
    el("option", { value: "I", text: "Idoneo" })
  );
  const lode = f.elements.lode;
  const syncLode = () => { lode.disabled = f.elements.voto.value !== "30"; if (lode.disabled) lode.checked = false; };
  f.elements.voto.addEventListener("change", syncLode);
  syncLode();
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
    p.extra.push({ id: nuovoId(), nome, cfu, v: vs === "I" ? "I" : Number(vs), l: vs === "30" && lode.checked });
    f.reset();
    syncLode();
    salva();
    renderExtra();
    ricalcola();
  });
}

// ---------- calcolo ----------

function ricalcola() {
  const p = piano();
  if (!p) return;
  const voti = [];
  let cfuTot = 0;
  let n = 0;
  const conta = (v, cfu) => {
    n++;
    cfuTot += cfu;
    if (v.v !== "I") voti.push({ voto: v.l ? stato.lode : v.v, cfu });
  };
  let cfuSospesi = 0;
  const cfuDi = (u) => p.cfu[u.chiave] ?? u.cfu;
  for (const e of esamiPercorso()) {
    const unita = unitaVoto(e);
    if (!(soloCompleti() && unita.length > 1)) {
      for (const u of unita) if (p.voti[u.chiave]) conta(p.voti[u.chiave], cfuDi(u));
      continue;
    }
    // Esame a moduli in modalità "solo completi"
    const fatti = unita.filter((u) => p.voti[u.chiave]);
    if (fatti.length < unita.length) {
      cfuSospesi += fatti.reduce((s, u) => s + cfuDi(u), 0);
      continue;
    }
    // Completo: vale i CFU totali, con la media dei moduli pesata sui CFU
    // (gli idonei contano nei CFU ma non nel voto).
    n++;
    cfuTot += unita.reduce((s, u) => s + cfuDi(u), 0);
    const conVoto = unita.filter((u) => p.voti[u.chiave].v !== "I");
    const pesi = conVoto.reduce((s, u) => s + cfuDi(u), 0);
    if (pesi > 0) {
      const valore = (u) => (p.voti[u.chiave].l ? stato.lode : p.voti[u.chiave].v);
      voti.push({ voto: conVoto.reduce((s, u) => s + valore(u) * cfuDi(u), 0) / pesi, cfu: pesi });
    }
  }
  for (const e of p.extra) conta(e, e.cfu);

  const somCfu = voti.reduce((s, x) => s + x.cfu, 0);
  const pond = somCfu > 0 ? voti.reduce((s, x) => s + x.voto * x.cfu, 0) / somCfu : null;
  const arit = voti.length ? voti.reduce((s, x) => s + x.voto, 0) / voti.length : null;
  const fmt = (x) => (x == null ? "–" : x.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const base = pond == null ? null : (pond * 110) / 30;
  $("r-pond").textContent = $("b-pond").textContent = fmt(pond);
  $("r-base").textContent = $("b-base").textContent = fmt(base);
  $("r-arit").textContent = fmt(arit);
  $("r-cfu").textContent = $("b-cfu").textContent = cfuTot.toLocaleString("it-IT");
  const sosp = cfuSospesi > 0 ? ` · +${cfuSospesi.toLocaleString("it-IT")} CFU in sospeso` : "";
  $("r-esami").textContent = n
    ? `${n} ${n === 1 ? "esame registrato" : "esami registrati"}${sosp}`
    : cfuSospesi > 0 ? `Nessun esame completo${sosp}` : "Inserisci il primo voto per vedere la media.";
}

// La barra in basso compare su mobile solo quando il widget della media è fuori schermo.
let widgetVisibile = true;
function aggiornaBarra() {
  const attiva = !$("risultato").hidden;
  $("barra").hidden = !attiva;
  $("barra").classList.toggle("via", widgetVisibile);
}

// ---------- backup ----------

function initDati() {
  $("esporta").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(stato, null, 2)], { type: "application/json" });
    const a = el("a", { href: URL.createObjectURL(blob), download: "mediaca-backup.json" });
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
    let nuovo = null;
    try {
      nuovo = pulisciStato(JSON.parse(await file.text()));
    } catch {
      nuovo = null;
    }
    if (!nuovo) return (err.textContent = "File di backup non valido.");
    if (!(await chiedi("Il backup sostituirà i dati salvati su questo dispositivo.", "Importa backup"))) return;
    stato = nuovo;
    err.textContent = "";
    salva();
    avvia();
  });
  $("cancella").addEventListener("click", async () => {
    if (!(await chiedi("Tutti i voti e gli esami salvati su questo dispositivo verranno cancellati.", "Cancella tutto", true))) return;
    try { localStorage.removeItem(CHIAVE); localStorage.removeItem(CHIAVE_VECCHIA); } catch { /* niente */ }
    stato = statoVuoto();
    avvia();
  });
}

// ---------- tema chiaro / scuro ----------

function initTema() {
  const b = $("tema");
  const t = window.temaMediaCA;
  if (!t) { b.hidden = true; return; }
  const etichetta = () => b.setAttribute("aria-label", t.corrente() === "dark" ? "Passa al tema chiaro" : "Passa al tema scuro");
  etichetta();
  b.addEventListener("click", () => { t.alterna(); etichetta(); });
}

// ---------- avvio ----------

function avvia() {
  riempiSelezione();
  $("valore-lode").value = stato.lode;
  mostraCorso();
}

/* data della versione in uso, in fondo alla pagina (scritta da scripts/versione.py) */
async function mostraVersione() {
  try {
    const v = await (await fetch("versione.json")).json();
    const d = new Date(typeof v.data === "string" ? v.data : NaN);
    if (Number.isNaN(d.getTime())) return;
    const fmt = (o) => d.toLocaleString("it-IT", { timeZone: "Europe/Rome", ...o });
    $("versione").textContent =
      `Versione del ${fmt({ day: "2-digit", month: "2-digit", year: "numeric" })} alle ${fmt({ hour: "2-digit", minute: "2-digit" })}`;
  } catch { /* senza il file la riga resta nascosta */ }
}

async function init() {
  mostraVersione();
  initFormExtra();
  initDati();
  $("cerca").addEventListener("input", aggiornaRisultati);
  $("coorte").addEventListener("change", (ev) => {
    stato.coorte = ev.target.value ? Number(ev.target.value) : null;
    stato.area = null;
    salva();
    riempiSelezione();
    aggiornaRisultati();
  });
  $("facolta").addEventListener("change", (ev) => { stato.area = ev.target.value || null; salva(); riempiSelezione(); });
  $("corso").addEventListener("change", (ev) => { if (ev.target.value) scegliCorso(ev.target.value); });
  initTema();
  $("senza-corso").addEventListener("click", () => scegliCorso(LIBERO));
  $("percorso").addEventListener("change", (ev) => { piano().percorso = Number(ev.target.value); salva(); renderEsami(); ricalcola(); });
  $("valore-lode").addEventListener("change", (ev) => { stato.lode = Number(ev.target.value); salva(); ricalcola(); });
  $("modo-moduli").addEventListener("change", (ev) => {
    const p = piano();
    if (ev.target.value === "singoli") p.moduli = "singoli";
    else delete p.moduli;
    salva(); renderEsami(); ricalcola();
  });

  if ("IntersectionObserver" in window) {
    const osservatore = new IntersectionObserver((voci) => {
      widgetVisibile = voci[0].isIntersecting;
      aggiornaBarra();
    });
    osservatore.observe(document.querySelector(".widget"));
  }

  try {
    const r = await fetch("data/index.json", { credentials: "omit" });
    if (!r.ok) throw new Error(r.status);
    const dati = await r.json();
    indice = { aggiornato: String(dati.aggiornato || ""), corsi: (dati.corsi || []).filter((c) => FILE_OK.test(c.file)) };
  } catch {
    $("risultati").replaceChildren(el("li", { class: "vuoto errore", text: "Impossibile caricare l'elenco dei corsi." }));
  }
  preparaIndice();
  $("aggiornato").textContent = indice.aggiornato ? "aggiornati al " + new Date(indice.aggiornato + "T12:00:00").toLocaleDateString("it-IT") : "";
  avvia();
}

// App installabile e usabile offline (solo su https o in locale; nell'anteprima
// di claude.ai i service worker non sono permessi e questo blocco non fa nulla).
/* ---------- invito a installare l'app ----------
   Solo nel browser (non nell'app già installata). Dove il browser lo
   permette (Chrome, Edge, Samsung Internet) c'è il pulsante "Installa";
   altrove (Safari, Firefox) "Come fare" apre le istruzioni passo passo.
   Chiuso con la ✕, non ricompare per 30 giorni. */
const CHIAVE_INVITO = "mediaca:invito-chiuso";
const PAUSA_INVITO_MS = 30 * 24 * 60 * 60 * 1000;
let promptInstallazione = null;

function eInstallata() {
  return matchMedia("(display-mode: standalone)").matches
    || matchMedia("(display-mode: fullscreen)").matches
    || navigator.standalone === true;
}

function piattaforma() {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (ios) return /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua) ? "ios-altro" : "ios";
  if (/Android/.test(ua)) return "android";
  if (/Macintosh/.test(ua) && /Version\/\d+.*Safari\//.test(ua) && !/Chrome|Chromium|Edg|Firefox/.test(ua)) return "mac-safari";
  return "altro";
}

function invitoChiuso() {
  try {
    const quando = Number(localStorage.getItem(CHIAVE_INVITO));
    return quando > 0 && Date.now() - quando < PAUSA_INVITO_MS;
  } catch { return false; }
}

function chiudiInvito(ricorda) {
  $("installa").hidden = true;
  if (ricorda) {
    try { localStorage.setItem(CHIAVE_INVITO, String(Date.now())); } catch { /* niente */ }
  }
}

function passiGuida(pf) {
  const b = (t) => el("b", { text: t });
  const ico = (nome) => el("span", { class: `ico ico-${nome}`, "aria-hidden": "true" });
  switch (pf) {
    case "ios": return [
      ["Tocca ", ico("condividi"), b("Condividi"), " nella barra di Safari (in basso su iPhone, in alto su iPad)."],
      ["Scorri e tocca ", ico("aggiungi"), b("Aggiungi alla schermata Home"), "."],
      ["Tocca ", b("Aggiungi"), ": MediaCA compare tra le tue app."],
    ];
    case "ios-altro": return [
      ["Tocca ", ico("condividi"), b("Condividi"), " (in Chrome è nella barra dell'indirizzo)."],
      ["Tocca ", ico("aggiungi"), b("Aggiungi alla schermata Home"), ". Se non c'è, apri questa pagina in Safari."],
      ["Tocca ", b("Aggiungi"), ": MediaCA compare tra le tue app."],
    ];
    case "android": return [
      ["Tocca il menu ", ico("menu"), " del browser, in alto a destra."],
      ["Tocca ", b("Installa app"), " oppure ", b("Aggiungi a schermata Home"), "."],
      ["Conferma: MediaCA compare tra le tue app."],
    ];
    case "mac-safari": return [
      ["Nella barra dei menu in alto apri ", b("File"), "."],
      ["Scegli ", b("Aggiungi al Dock"), " (macOS 14 o successivo)."],
      ["Conferma: MediaCA si apre come un'app."],
    ];
    default: return null;
  }
}

function apriGuida(pf) {
  const lista = $("guida-passi");
  lista.replaceChildren(...passiGuida(pf).map((parti) => el("li", {}, el("span", {}, ...parti))));
  const sfondo = $("guida");
  const ok = $("guida-ok");
  const prima = document.activeElement;
  const esc = (ev) => { if (ev.key === "Escape") chiudi(); };
  const chiudi = () => {
    sfondo.hidden = true;
    ok.onclick = sfondo.onclick = null;
    document.removeEventListener("keydown", esc);
    if (prima && prima.focus) prima.focus();
  };
  ok.onclick = chiudi;
  sfondo.onclick = (ev) => { if (ev.target === sfondo) chiudi(); };
  document.addEventListener("keydown", esc);
  sfondo.hidden = false;
  ok.focus();
}

async function installaOra() {
  const ev = promptInstallazione;
  if (!ev) return;
  promptInstallazione = null;
  ev.prompt();
  const scelta = await ev.userChoice.catch(() => null);
  // installata: via il banner; rifiutata: non insistere per 30 giorni
  chiudiInvito(!scelta || scelta.outcome !== "accepted");
}

// modo: "pulsante" (il browser installa da solo) oppure la piattaforma per le istruzioni
async function mostraInvito(modo) {
  if (eInstallata() || invitoChiuso()) return;
  // Chrome su Android sa dire se l'app è già installata (vedi related_applications nel manifest)
  if (modo !== "pulsante" && navigator.getInstalledRelatedApps) {
    const app = await navigator.getInstalledRelatedApps().catch(() => []);
    if (app.length) return;
  }
  const btn = $("installa-btn");
  btn.textContent = modo === "pulsante" ? "Installa" : "Come fare";
  btn.onclick = modo === "pulsante" ? installaOra : () => apriGuida(modo);
  $("installa").hidden = false;
}

function initInvitoInstallazione() {
  if (eInstallata()) return;
  $("installa-chiudi").addEventListener("click", () => chiudiInvito(true));
  window.addEventListener("beforeinstallprompt", (ev) => {
    ev.preventDefault();
    promptInstallazione = ev;
    mostraInvito("pulsante");
  });
  window.addEventListener("appinstalled", () => { promptInstallazione = null; chiudiInvito(true); });
  // se il browser non offre il pulsante, dopo poco mostra le istruzioni
  const pf = piattaforma();
  if (passiGuida(pf)) setTimeout(() => { if (!promptInstallazione) mostraInvito(pf); }, 2500);
}

initInvitoInstallazione();

/* ---------- aggiornamenti dell'app ----------
   A ogni apertura il service worker scarica già la versione nuova.
   Se invece l'app resta aperta (o in background) mentre esce una versione
   nuova, quando si torna nell'app si controlla e compare il banner.
   Aggiornare ricarica solo la pagina: i voti nel localStorage restano. */
const FILE_CONTROLLATI = ["./", "app.js", "style.css", "menu.js", "theme.js", "data/index.json", "versione.json"];
const CONTROLLO_OGNI_MS = 60 * 1000;
let ultimoControllo = Date.now();

function mostraAvvisoVersione() {
  const avviso = $("avviso-versione");
  if (!avviso.hidden) return;
  avviso.hidden = false;
}

function initAvvisoVersione() {
  $("avviso-aggiorna").addEventListener("click", () => location.reload());
  $("avviso-chiudi").addEventListener("click", () => { $("avviso-versione").hidden = true; });
}

async function controllaVersione(reg) {
  if (!navigator.onLine || Date.now() - ultimoControllo < CONTROLLO_OGNI_MS) return;
  ultimoControllo = Date.now();
  reg.update().catch(() => {});
  // le richieste con ?controllo le gestisce il service worker: se un file
  // è cambiato rispetto a quello salvato, manda il messaggio "nuova-versione"
  await Promise.all(FILE_CONTROLLATI.map((f) =>
    fetch(`${f}?controllo=${Date.now()}`, { cache: "no-store" }).catch(() => {})
  ));
}

if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  initAvvisoVersione();
  navigator.serviceWorker.addEventListener("message", (ev) => {
    if (ev.data && ev.data.tipo === "nuova-versione") mostraAvvisoVersione();
  });
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").then((reg) => {
      const controlla = () => { if (document.visibilityState === "visible") controllaVersione(reg); };
      document.addEventListener("visibilitychange", controlla);
      window.addEventListener("focus", controlla);
      window.addEventListener("online", controlla);
    }).catch(() => { /* niente offline, l'app funziona lo stesso */ });
  });
}

init();
