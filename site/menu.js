// Menu a tendina in stile iOS (pull-down menu) al posto della tendina nativa
// del sistema operativo, che su Windows/Linux non segue il tema dell'app.
//
// Il <select> resta nel DOM e resta la fonte di verità: questo script ne
// intercetta solo l'apertura su dispositivi con mouse/trackpad, mostra un menu
// costruito con le sue <option> e, alla scelta, imposta il valore e lancia
// l'evento "change" come farebbe il browser. Sui touchscreen (iPhone, iPad,
// Android) resta il selettore nativo: su iOS è già la rotella di sistema.
//
// Il testo delle opzioni viene inserito solo con textContent (niente HTML).
"use strict";
(function () {
  var puntatoreFine = window.matchMedia ? window.matchMedia("(hover: hover) and (pointer: fine)") : null;
  var menu = null;
  var aperto = null; // { select, voci: [{opzione, nodo}], attiva }

  function attivo() {
    return puntatoreFine && puntatoreFine.matches;
  }

  function creaMenu() {
    menu = document.createElement("div");
    menu.className = "menu-ios";
    menu.setAttribute("role", "listbox");
    menu.tabIndex = -1;
    menu.hidden = true;
    document.body.appendChild(menu);
    menu.addEventListener("mousedown", function (ev) { ev.preventDefault(); });
    menu.addEventListener("click", function (ev) {
      var nodo = ev.target.closest(".menu-voce");
      if (!nodo || nodo.getAttribute("aria-disabled") === "true") return;
      scegli(Number(nodo.dataset.indice));
    });
    menu.addEventListener("mousemove", function (ev) {
      var nodo = ev.target.closest(".menu-voce");
      if (nodo && aperto) evidenzia(Number(nodo.dataset.indice), false);
    });
  }

  function apri(select) {
    if (select.disabled) return;
    if (!menu) creaMenu();
    chiudi(false);
    menu.replaceChildren();
    var voci = [];
    var precedenteGruppo = null;

    Array.prototype.forEach.call(select.options, function (opzione) {
      // La voce vuota ("Scegli") non compare, come nei menu di iOS; dove serve
      // poterla scegliere (es. togliere un voto) il select indica un'etichetta.
      var etichettaVuota = select.getAttribute("data-vuoto");
      if (opzione.value === "" && !etichettaVuota) return;
      var gruppo = opzione.parentElement && opzione.parentElement.tagName === "OPTGROUP" ? opzione.parentElement : null;
      if (gruppo && gruppo !== precedenteGruppo) {
        var titolo = document.createElement("div");
        titolo.className = "menu-gruppo";
        titolo.textContent = gruppo.label;
        menu.appendChild(titolo);
      }
      precedenteGruppo = gruppo;
      var nodo = document.createElement("div");
      nodo.className = "menu-voce";
      nodo.setAttribute("role", "option");
      nodo.dataset.indice = String(voci.length);
      nodo.id = "menu-voce-" + voci.length;
      var spunta = document.createElement("span");
      spunta.className = "menu-spunta";
      spunta.setAttribute("aria-hidden", "true");
      var testo = document.createElement("span");
      testo.className = "menu-testo";
      testo.textContent = opzione.value === "" ? etichettaVuota : opzione.textContent;
      nodo.append(spunta, testo);
      if (opzione.value === "") nodo.classList.add("segnaposto");
      if (opzione.selected) nodo.setAttribute("aria-selected", "true");
      if (opzione.disabled) nodo.setAttribute("aria-disabled", "true");
      menu.appendChild(nodo);
      voci.push({ opzione: opzione, nodo: nodo });
    });

    aperto = { select: select, voci: voci, attiva: -1 };
    select.setAttribute("aria-expanded", "true");
    menu.hidden = false;
    posiziona(select);
    var sel = 0;
    for (var v = 0; v < voci.length; v++) if (voci[v].opzione.selected) sel = v;
    evidenzia(sel, true);
    menu.focus({ preventScroll: true });
  }

  function posiziona(select) {
    var r = select.getBoundingClientRect();
    var vw = document.documentElement.clientWidth;
    var vh = window.innerHeight;
    var larghezza = Math.min(Math.max(r.width, 240), 340, vw - 16);
    menu.style.width = larghezza + "px";
    menu.style.maxHeight = "";
    // allineato al bordo destro del controllo, come i valori nelle righe iOS
    var sinistra = Math.min(Math.max(8, r.right - larghezza), vw - larghezza - 8);
    var spazioSotto = vh - r.bottom - 12;
    var spazioSopra = r.top - 12;
    var altezza = menu.scrollHeight;
    var sotto = spazioSotto >= Math.min(altezza, 280) || spazioSotto >= spazioSopra;
    var max = Math.max(140, Math.min(altezza, (sotto ? spazioSotto : spazioSopra)));
    menu.style.maxHeight = max + "px";
    menu.style.left = sinistra + "px";
    menu.style.top = (sotto ? r.bottom + 6 : r.top - 6 - Math.min(altezza, max)) + "px";
    menu.classList.toggle("da-sopra", !sotto);
  }

  function evidenzia(i, scorri) {
    if (!aperto) return;
    var voci = aperto.voci;
    if (aperto.attiva >= 0 && voci[aperto.attiva]) voci[aperto.attiva].nodo.classList.remove("attiva");
    aperto.attiva = i;
    if (voci[i]) {
      voci[i].nodo.classList.add("attiva");
      menu.setAttribute("aria-activedescendant", voci[i].nodo.id);
      if (scorri) voci[i].nodo.scrollIntoView({ block: "nearest" });
    }
  }

  function sposta(passo) {
    if (!aperto) return;
    var n = aperto.voci.length;
    var i = aperto.attiva;
    for (var k = 0; k < n; k++) {
      i = Math.min(n - 1, Math.max(0, i + passo));
      if (aperto.voci[i].opzione.disabled === false) break;
    }
    evidenzia(i, true);
  }

  function scegli(i) {
    if (!aperto) return;
    var select = aperto.select;
    var voce = aperto.voci[i];
    chiudi(true);
    if (!voce || voce.opzione.disabled) return;
    if (select.selectedIndex !== voce.opzione.index) {
      select.selectedIndex = voce.opzione.index;
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  function chiudi(rimettiFocus) {
    if (!aperto) return;
    var select = aperto.select;
    select.setAttribute("aria-expanded", "false");
    aperto = null;
    menu.hidden = true;
    if (rimettiFocus) select.focus({ preventScroll: true });
  }

  // Apertura col mouse: blocca la tendina nativa.
  document.addEventListener("mousedown", function (ev) {
    var select = ev.target.closest && ev.target.closest("select");
    // tutta la riga stile iOS è cliccabile, non solo il valore
    if (!select && ev.target.closest) {
      var riga = ev.target.closest("label.riga");
      if (riga) select = riga.querySelector("select");
    }
    if (aperto && !(menu && menu.contains(ev.target))) {
      var stesso = select === aperto.select;
      chiudi(false);
      if (stesso) { ev.preventDefault(); return; }
    }
    if (!select || !attivo() || ev.button !== 0) return;
    ev.preventDefault();
    select.focus({ preventScroll: true });
    apri(select);
  }, true);

  // Il clic sull'etichetta di una riga attiverebbe il select (e in alcuni
  // browser aprirebbe la tendina nativa): lo blocchiamo, il menu è già aperto.
  document.addEventListener("click", function (ev) {
    if (!attivo() || !ev.target.closest) return;
    var riga = ev.target.closest("label.riga");
    if (riga && riga.querySelector("select") && !ev.target.closest("select")) ev.preventDefault();
  }, true);

  // Tastiera: sul select chiuso apre il menu; a menu aperto lo naviga.
  document.addEventListener("keydown", function (ev) {
    if (aperto) {
      var k = ev.key;
      if (k === "ArrowDown") { sposta(1); ev.preventDefault(); }
      else if (k === "ArrowUp") { sposta(-1); ev.preventDefault(); }
      else if (k === "Home") { evidenzia(0, true); ev.preventDefault(); }
      else if (k === "End") { evidenzia(aperto.voci.length - 1, true); ev.preventDefault(); }
      else if (k === "Enter" || k === " ") { scegli(aperto.attiva); ev.preventDefault(); }
      else if (k === "Escape" || k === "Tab") { chiudi(true); if (k === "Escape") ev.preventDefault(); }
      else if (k.length === 1) {
        // salto alla prima voce che inizia con la lettera digitata
        var lettera = k.toLowerCase();
        for (var i = 0; i < aperto.voci.length; i++) {
          var j = (aperto.attiva + 1 + i) % aperto.voci.length;
          if (aperto.voci[j].nodo.textContent.trim().toLowerCase().indexOf(lettera) === 0) { evidenzia(j, true); break; }
        }
      }
      return;
    }
    var t = ev.target;
    if (!attivo() || !t || t.tagName !== "SELECT" || t.disabled) return;
    if (ev.key === "Enter" || ev.key === " " || ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      apri(t);
    }
  }, true);

  window.addEventListener("resize", function () { chiudi(false); });
  window.addEventListener("scroll", function (ev) {
    if (aperto && !(menu && menu.contains(ev.target))) chiudi(false);
  }, true);
})();
