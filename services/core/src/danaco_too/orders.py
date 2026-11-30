# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Zlecenia agentów: odczyt eksportu work-orders/*.json i wykrywanie zmian stanu.

Schemat `work-orders.schema.json` leży w danaco-config (`hooks/work-mode/contracts/`); czytnik jest tolerancyjny:
oczekuje `{"version":1,"updated_at":…,"session":{id,account,…},"orders":[{id,role,state,title,cost_usd,…}]}`
i ignoruje nieznane pola.
"""

from __future__ import annotations

import hashlib
import json
import logging
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from .decisions import LIMIT_PLIKU_B, LIMIT_TYTULU, WZORZEC_KLUCZA, SesjaEksportu
from .hub import EventHub
from .redact import skroc_tekst

dziennik = logging.getLogger("danaco_too.orders")


class ZlecenieEksportu(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str | int
    role: str | None = None
    state: str = "unknown"
    title: str | None = None
    cost_usd: float | None = None


class EksportZlecen(BaseModel):
    model_config = ConfigDict(extra="ignore")
    version: int
    updated_at: str | None = None
    session: SesjaEksportu = Field(default_factory=SesjaEksportu)
    orders: list[ZlecenieEksportu] = Field(default_factory=list)


def wczytaj_zlecenia(katalog: str | Path) -> list[dict[str, Any]]:
    """Zlecenia ze wszystkich poprawnych plików eksportu jako OrderInfo; nieczytelne pliki są pomijane."""
    sciezka = Path(katalog)
    if not sciezka.is_dir():
        return []
    wynik: list[dict[str, Any]] = []
    for plik in sorted(sciezka.glob("*.json")):
        if plik.is_symlink() or not plik.is_file() or not WZORZEC_KLUCZA.match(plik.stem):
            continue
        try:
            if plik.stat().st_size > LIMIT_PLIKU_B:
                raise ValueError("plik zbyt duży")
            eksport = EksportZlecen.model_validate(json.loads(plik.read_text(encoding="utf-8")))
            if eksport.version != 1:
                raise ValueError("nieobsługiwana wersja eksportu")
        except (OSError, ValueError, ValidationError, RecursionError) as blad:
            # RecursionError: zbyt głęboko zagnieżdżony JSON wywraca rekurencyjny dekoder — jeden zły plik nie może
            # wysypać całego odczytu zleceń (reszta plików ma być nadal wczytana)
            dziennik.warning("odrzucono plik eksportu zleceń", extra={"file": plik.name, "error": type(blad).__name__})
            continue
        for zlecenie in eksport.orders:
            opis = {
                "id": f"{plik.stem}:{zlecenie.id}",
                "sessionId": eksport.session.id,
                "account": eksport.session.account,
                "role": zlecenie.role,
                "state": zlecenie.state,
                "title": skroc_tekst(zlecenie.title or "", LIMIT_TYTULU) or None,
                "costUsd": zlecenie.cost_usd,
            }
            wynik.append({k: v for k, v in opis.items() if v is not None})
    return wynik


def skrot_stanu(zlecenia: list[dict[str, Any]]) -> str:
    kanon = json.dumps([(z["id"], z["state"], z.get("costUsd")) for z in zlecenia], sort_keys=True)
    return hashlib.sha256(kanon.encode("utf-8")).hexdigest()


class ObserwatorZlecen:
    """Wykrywa zmianę stanu zleceń i publikuje zdarzenie agents.state (stan agentów dla klientów)."""

    def __init__(self, katalog: str | Path, hub: EventHub) -> None:
        self.katalog = katalog
        self.hub = hub
        self._skrot: str | None = None

    def odpytaj(self) -> bool:
        zlecenia = wczytaj_zlecenia(self.katalog)
        skrot = skrot_stanu(zlecenia)
        if skrot == self._skrot:
            return False
        pierwszy = self._skrot is None
        self._skrot = skrot
        if pierwszy and not zlecenia:
            return False  # pusty stan początkowy nie jest zmianą
        self.hub.publish("agents.state", "system", {"items": zlecenia})
        return True
