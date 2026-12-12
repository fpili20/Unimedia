#!/usr/bin/env python3
"""Scrive site/versione.json con data e ora della pubblicazione.

Da eseguire prima di ogni pubblicazione (lo fa anche il workflow dei dati).
L'app mostra la data in fondo alla pagina e, se il file cambia mentre
l'app è aperta, propone l'aggiornamento con il banner "Nuova versione".
"""
import json
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

FILE = Path(__file__).resolve().parent.parent / "site" / "versione.json"

adesso = datetime.now(ZoneInfo("Europe/Rome")).replace(microsecond=0)
FILE.write_text(json.dumps({"data": adesso.isoformat()}) + "\n", encoding="utf-8")
print(f"{FILE.name}: {adesso.isoformat()}")
