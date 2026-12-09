// Applica il tema prima che la pagina venga disegnata, per evitare il lampo
// bianco/nero. Caricato in <head> senza defer (script esterno: la CSP vieta
// gli script inline). Scelta dell'utente in localStorage, altrimenti quella
// del sistema.
"use strict";
(function () {
  var CHIAVE = "mediaca:tema";
  var CHIAVE_VECCHIA = "mediora:tema";
  var sistema = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

  function scelto() {
    try {
      var t = localStorage.getItem(CHIAVE) || localStorage.getItem(CHIAVE_VECCHIA);
      return t === "light" || t === "dark" ? t : null;
    } catch (e) {
      return null;
    }
  }

  function applica(tema) {
    document.documentElement.setAttribute("data-theme", tema);
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) metas[i].setAttribute("content", tema === "dark" ? "#000000" : "#f2f2f7");
  }

  function corrente() {
    return scelto() || (sistema && sistema.matches ? "dark" : "light");
  }

  applica(corrente());
  if (sistema && sistema.addEventListener) {
    sistema.addEventListener("change", function () {
      if (!scelto()) applica(corrente());
    });
  }

  window.temaMediaCA = {
    corrente: corrente,
    alterna: function () {
      var nuovo = corrente() === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(CHIAVE, nuovo);
      } catch (e) {
        /* storage non disponibile: vale solo per questa visita */
      }
      applica(nuovo);
      return nuovo;
    },
  };
})();
