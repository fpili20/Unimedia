#!/usr/bin/env python3
"""Scarica i piani di studio pubblici di UniCa dal Course Catalogue Cineca
e li converte in file JSON statici per il sito.

Gira OFFLINE (a mano o da GitHub Actions, una volta l'anno): il sito
pubblicato non contatta mai Cineca e non ha backend.

Regole di cortesia:
- poche richieste (una per anno di immatricolazione), con pausa tra l'una e l'altra
- User-Agent che identifica lo strumento
- cache locale delle risposte grezze (data-raw/, esclusa da git)
- si salvano solo i campi necessari: nomi degli insegnamenti, CFU, anno, gruppo.
  Nessun dato personale (i nomi dei docenti vengono scartati).

Uso:
    python3 scripts/scrape.py                 # tutti gli anni dal 2021 all'anno corrente+1
    python3 scripts/scrape.py --anni 2024 2025
    python3 scripts/scrape.py --offline       # usa solo la cache in data-raw/
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import shutil
import sys
import time
import urllib.request
from pathlib import Path

BASE = "https://unica.coursecatalogue.cineca.it/api/v1"
USER_AGENT = "MediaCABot/1.0 (calcolatore media non ufficiale, senza scopo di lucro)"
PAUSA_SECONDI = 3
ANNO_MINIMO = 2021

# Solo lauree, magistrali e cicli unici: master, dottorati e
# specializzazioni non hanno una media ponderata in trentesimi.
TIPI_CORSO = {"L2": "Triennale", "LM": "Magistrale", "LM5": "Ciclo unico 5 anni", "LM6": "Ciclo unico 6 anni"}

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data-raw"
OUT_DIR = ROOT / "site" / "data"


def fetch_json(path: str, cache_name: str, offline: bool):
    cache = RAW_DIR / cache_name
    if cache.exists():
        return json.loads(cache.read_text(encoding="utf-8"))
    if offline:
        return None
    req = urllib.request.Request(f"{BASE}/{path}", headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    print(f"  GET {path}", file=sys.stderr)
    with urllib.request.urlopen(req, timeout=120) as resp:
        body = resp.read()
    time.sleep(PAUSA_SECONDI)
    RAW_DIR.mkdir(exist_ok=True)
    cache.write_bytes(body)
    return json.loads(body)


def testo(s) -> str:
    """Normalizza una stringa: niente HTML, spazi compattati."""
    if not isinstance(s, str):
        return ""
    s = re.sub(r"<[^>]*>", "", s)
    return re.sub(r"\s+", " ", s).strip()


def senza_voto(att: dict) -> bool:
    """Euristica: attività che di solito danno un'idoneità e non un voto.
    L'utente può sempre cambiare la scelta dall'interfaccia."""
    nome = testo(att.get("des_it")).upper()
    taf = att.get("tafDes_it") or ""
    if taf in ("Altro", "Per stages e tirocini"):
        return True
    return any(k in nome for k in ("PROVA FINALE", "TIROCINI", "IDONEIT", "TESI DI LAUREA", "ABILITA'", "ABILITÀ", "PROVA DI CONOSCENZA"))


def converti_esame(att: dict) -> dict | None:
    if att.get("isFiglia"):
        return None  # i moduli sono già inclusi nell'esame "padre"
    figlie = att.get("adFiglie") or []
    cfu = att.get("crediti") or 0
    if not cfu and figlie:
        cfu = sum(f.get("crediti") or 0 for f in figlie)
    esame = {
        "id": str(att.get("adCod") or att.get("cod")),
        "nome": testo(att.get("des_it")),
        "cfu": cfu,
    }
    if senza_voto(att):
        esame["idoneita"] = True
    # Moduli: a volte Cineca li ripete (anche con 0 CFU). Uno per codice, con i CFU maggiori.
    per_id: dict[str, dict] = {}
    for i, f in enumerate(figlie):
        if not f.get("adDes_it"):
            continue
        mid = str(f.get("adCod") or f.get("adId") or i)
        cfu_mod = f.get("crediti") or 0
        if mid not in per_id or cfu_mod > per_id[mid]["cfu"]:
            per_id[mid] = {"id": mid, "nome": testo(f.get("adDes_it")), "cfu": cfu_mod}
    moduli = [m for m in per_id.values() if m["cfu"] > 0]
    if len(moduli) > 1:
        esame["moduli"] = moduli
    return esame if esame["nome"] else None


def converti_blocchi(blocchi, gia_visti: set) -> list[dict]:
    gruppi = []
    for b in blocchi or []:
        esami = []
        for e in (converti_esame(x) for x in b.get("attivita") or []):
            if e and e["id"] not in gia_visti:
                gia_visti.add(e["id"])
                esami.append(e)
        if not esami:
            continue
        gruppo = {"nome": testo(b.get("label_it")) or "Insegnamenti", "esami": esami}
        if b.get("tipSce") or b.get("cod") not in (None, "OO"):
            gruppo["scelta"] = True
        gruppi.append(gruppo)
    return gruppi


def converti_corso(cds: dict, anno_coorte: int) -> dict:
    percorsi = []
    for p in cds.get("percorsi") or []:
        anni = []
        visti: set[str] = set()
        numerici = sorted((a for a in p.get("anni") or [] if isinstance(a.get("anno"), int)), key=lambda a: a["anno"])
        for a in numerici:
            gruppi = converti_blocchi(a.get("insegnamenti") or [{"attivita": a.get("attivita")}], visti)
            if gruppi:
                anni.append({"anno": a["anno"], "gruppi": gruppi})
        # Blocchi senza anno (es. "altreAttivita"): insegnamenti offerti come scelta libera.
        altri = [x for a in p.get("anni") or [] if not isinstance(a.get("anno"), int)
                 for x in (a.get("attivita") or []) + [y for b in a.get("insegnamenti") or [] for y in b.get("attivita") or []]]
        extra = converti_blocchi([{"label_it": "Altre attività offerte", "attivita": altri}], visti)
        if extra:
            extra[0]["scelta"] = True
            anni.append({"anno": None, "gruppi": extra})
        if any(a["anno"] is not None for a in anni):
            percorsi.append({"nome": testo(p.get("des_it")) or "Percorso unico", "anni": anni})
    return {
        "id": str(cds["cdsId"]),
        "coorte": anno_coorte,
        "nome": testo(cds.get("des_it")),
        "tipo": TIPI_CORSO[cds["tipo_corso_cod"]],
        "classe": testo(cds.get("classe_cod")),
        "area": testo(cds.get("area_des_it")),
        "sede": testo(cds.get("sedeDenominazioneComune")),
        "cfuTotali": cds.get("crediti"),
        "percorsi": percorsi,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--anni", nargs="*", type=int)
    ap.add_argument("--offline", action="store_true")
    args = ap.parse_args()

    if args.anni:
        anni = args.anni
    else:
        offerti = fetch_json("anni-offerta", "anni-offerta.json", args.offline) or {}
        ultimo = dt.date.today().year + 1
        anni = sorted(int(v["value"]) for v in offerti.values() if ANNO_MINIMO <= int(v["value"]) <= ultimo)

    if OUT_DIR.exists():
        shutil.rmtree(OUT_DIR)
    (OUT_DIR / "corsi").mkdir(parents=True)

    indice = []
    for anno in anni:
        print(f"Anno di immatricolazione {anno}", file=sys.stderr)
        dati = fetch_json(f"corsi?anno={anno}", f"corsi-{anno}.json", args.offline)
        if not dati:
            continue
        for area in dati:
            for gruppo in area.get("subgroups") or []:
                for c in gruppo.get("cds") or []:
                    for cds in c.get("cdsSub") or []:
                        if cds.get("tipo_corso_cod") not in TIPI_CORSO:
                            continue
                        corso = converti_corso(cds, anno)
                        if not corso["percorsi"]:
                            continue
                        file = f"{anno}-{corso['id']}.json"
                        (OUT_DIR / "corsi" / file).write_text(
                            json.dumps(corso, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
                        )
                        indice.append({k: corso[k] for k in ("id", "coorte", "nome", "tipo", "classe", "area", "sede")} | {"file": file})

    indice.sort(key=lambda x: (-x["coorte"], x["nome"]))
    meta = {"aggiornato": dt.date.today().isoformat(), "corsi": indice}
    (OUT_DIR / "index.json").write_text(json.dumps(meta, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Scritti {len(indice)} corsi in {OUT_DIR}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
