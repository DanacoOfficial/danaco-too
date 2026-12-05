# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Rotacja kont modelu w rdzeniu (uzupełnienie bramy Code CLI, decyzja „Ścieżka dostępu do modelu”).

Rdzeń nie dotyka tokenów: konto wybiera brama Code CLI (`danaco-model-accounts pick`, przypięcie do sesji silnika,
wykluczenie konta na 300 s po 401/403/429 i jedno ponowienie). Rdzeń dokłada warstwę, której brama nie ma:

- **kolejka kont** — odczyt `state.json` programu `danaco-model-accounts` (bez sekretów: stan, wykorzystanie 5 h i 7 dni,
  odnowienia) i reguł `rules.json` (konta wyłączone); kolejność jak w `pick`: dostępne konta od najmniejszego wykorzystania;
- **wykrywanie limitu i błędu uwierzytelnienia** w wyniku procesu modelu (pole `api_error_status` albo kod/treść błędu);
- **przełączenie** — ponowienie tury, zanim klient dostał pierwszy fragment: brama wykluczyła konto po odmowie, więc
  kolejne żądanie dostaje następne konto z kolejki; po wyczerpaniu prób albo bez dostępnych kont — tryb zdegradowany
  (`E_MODEL_UNAVAILABLE`, wiadomość nie ginie: tura kończy się błędem, klient może ponowić);
- **zapis stanu** — `<data_dir>/konta-modelu/rotacja.json` (0640, zapis atomowy): ostatnie przełączenia, liczniki, tryb;
  stan trafia do `GET /api/status` (`modelAccounts`) i do panelu Danaco Diagnostic.

Treść promptu ani tekst błędu modelu nie trafiają do pliku stanu ani do dziennika (tylko klasa błędu).
"""

from __future__ import annotations

import contextlib
import json
import logging
import math
import os
import re
import tempfile
import threading
import time
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .modelgate import ModelEvent, ModelGate, ModelUnavailable

dziennik = logging.getLogger("danaco_too.model_accounts")

STAN_KONT = "/danaco-nexus/danaco-cache/system/model-accounts/state.json"
REGULY_KONT = "/etc/danaco/model-accounts/rules.json"
PROG = 0.9
MAKS_WIEK_STANU_S = 900
LIMIT_HISTORII = 50
OKNO_LICZNIKA_S = 24 * 3600

KODY_LIMITU = {429, 529}
KODY_UWIERZYTELNIENIA = {401, 403}
WZORZEC_LIMITU = re.compile(r"\b(429|529)\b|rate[_ ]?limit|overloaded|usage limit|limit reached|quota", re.IGNORECASE)
WZORZEC_UWIERZYTELNIENIA = re.compile(
    r"\b(401|403)\b|authentication|unauthori[sz]ed|invalid (api key|x-api-key|bearer)|oauth token|token (has )?expired"
    r"|permission[_ ]denied|forbidden",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class KontoModelu:
    nazwa: str
    stan: str  # ok | limited | invalid | error | disabled | unknown
    wykorzystanie_5h: float | None
    wykorzystanie_7d: float | None
    odnowienie: int | None

    @property
    def wykorzystanie(self) -> float:
        wartosci = [w for w in (self.wykorzystanie_5h, self.wykorzystanie_7d) if w is not None]
        return max(wartosci) if wartosci else 0.0

    def dostepne(self, prog: float) -> bool:
        return self.stan == "ok" and self.wykorzystanie < prog


def klasyfikuj_blad(dane: dict[str, Any] | None, tekst: str = "") -> str | None:
    """Klasa błędu modelu: `limit`, `uwierzytelnienie` albo None (inny błąd albo brak błędu)."""
    dane = dane or {}
    status = dane.get("api_error_status")
    with contextlib.suppress(TypeError, ValueError):
        status = int(status) if status is not None else None
    if status in KODY_LIMITU:
        return "limit"
    if status in KODY_UWIERZYTELNIENIA:
        return "uwierzytelnienie"
    probka = f"{dane.get('error') or ''} {tekst or ''}"[:2000]
    if WZORZEC_UWIERZYTELNIENIA.search(probka):
        return "uwierzytelnienie"
    if WZORZEC_LIMITU.search(probka):
        return "limit"
    return None


def _liczba(wartosc: Any) -> float | None:
    try:
        liczba = float(wartosc) if wartosc is not None else None
    except (TypeError, ValueError):
        return None
    # json Pythona domyślnie wczytuje NaN/Infinity; odfiltruj je, by nie zatruwały porównań i int()
    return liczba if liczba is None or math.isfinite(liczba) else None


def _calkowita(wartosc: Any) -> int | None:
    """int() z pliku stanu tylko dla skończonej liczby — NaN/Infinity (dozwolone przez json) nie wywracają odczytu."""
    if not isinstance(wartosc, (int, float)) or isinstance(wartosc, bool):
        return None
    if not math.isfinite(wartosc):
        return None
    return int(wartosc)


class KolejkaKont:
    """Kolejka kont modelu z pliku stanu programu pomiaru i zapis historii przełączeń rdzenia."""

    def __init__(
        self, sciezka_stanu: str = STAN_KONT, katalog_zapisu: str = "", *, sciezka_regul: str = REGULY_KONT,
        prog: float = PROG, maks_wiek_s: float = MAKS_WIEK_STANU_S, teraz: Callable[[], float] = time.time,
    ) -> None:
        self.sciezka_stanu = sciezka_stanu
        self.sciezka_regul = sciezka_regul
        self.plik_zapisu = Path(katalog_zapisu) / "konta-modelu" / "rotacja.json" if katalog_zapisu else None
        self.prog = prog
        self.maks_wiek_s = maks_wiek_s
        self.teraz = teraz
        self._blokada = threading.Lock()
        self._rotacja = self._wczytaj_rotacje()

    # --- odczyt stanu kont (bez sekretów) ---
    def _wylaczone(self) -> set[str]:
        try:
            dane = json.loads(Path(self.sciezka_regul).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return set()
        return {str(k) for k in (dane.get("disabled") or [])} if isinstance(dane, dict) else set()

    def odczytaj(self) -> tuple[list[KontoModelu], float | None]:
        """Konta w kolejności wyboru (dostępne od najmniejszego wykorzystania, potem pozostałe) i czas pomiaru."""
        try:
            dane = json.loads(Path(self.sciezka_stanu).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return [], None
        if not isinstance(dane, dict) or not isinstance(dane.get("accounts"), dict):
            return [], None
        wylaczone = self._wylaczone()
        konta = []
        for nazwa, wpis in sorted(dane["accounts"].items()):
            if not isinstance(wpis, dict) or not str(nazwa).startswith("account-"):
                continue
            stan = "disabled" if nazwa in wylaczone else str(wpis.get("state") or "unknown")
            odnowienie = wpis.get("reset")
            konta.append(KontoModelu(
                nazwa=str(nazwa), stan=stan, wykorzystanie_5h=_liczba(wpis.get("util_5h")),
                wykorzystanie_7d=_liczba(wpis.get("util_7d")),
                odnowienie=_calkowita(odnowienie),
            ))  # fmt: skip
        konta.sort(key=lambda k: (not k.dostepne(self.prog), k.wykorzystanie, k.nazwa))
        zmierzono = dane.get("updated_at")
        zmierzono = _liczba(zmierzono) if isinstance(zmierzono, (int, float)) else None
        return konta, zmierzono

    def stan_aktualny(self, zmierzono: float | None) -> bool:
        return zmierzono is not None and self.teraz() - zmierzono <= self.maks_wiek_s

    def czy_mozna_wywolac(self) -> bool:
        """Fałsz tylko wtedy, gdy aktualny pomiar mówi, że żadne konto nie jest dostępne (stan nieaktualny = próbujemy)."""
        konta, zmierzono = self.odczytaj()
        if not konta or not self.stan_aktualny(zmierzono):
            return True
        return any(k.dostepne(self.prog) for k in konta)

    def liczba_prob(self, maks: int) -> int:
        """Prób tury: tyle, ile kont dostępnych (co najmniej 1, najwyżej `maks`); brak pomiaru → `maks`."""
        konta, zmierzono = self.odczytaj()
        if not konta or not self.stan_aktualny(zmierzono):
            return max(1, maks)
        return max(1, min(maks, sum(1 for k in konta if k.dostepne(self.prog))))

    # --- zapis historii przełączeń ---
    def _wczytaj_rotacje(self) -> dict[str, Any]:
        pusty: dict[str, Any] = {"wersja": 1, "przelaczenia": [], "tryb": "normalny", "ostatni_blad": None}
        if self.plik_zapisu is None:
            return pusty
        try:
            dane = json.loads(self.plik_zapisu.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return pusty
        return dane if isinstance(dane, dict) and isinstance(dane.get("przelaczenia"), list) else pusty

    def _zapisz(self) -> None:
        if self.plik_zapisu is None:
            return
        try:
            self.plik_zapisu.parent.mkdir(parents=True, exist_ok=True, mode=0o750)
            deskryptor, tymczasowy = tempfile.mkstemp(dir=self.plik_zapisu.parent, prefix=".rotacja-", suffix=".json")
            with os.fdopen(deskryptor, "w", encoding="utf-8") as plik:
                json.dump(self._rotacja, plik, ensure_ascii=False, indent=2)
            os.chmod(tymczasowy, 0o640)
            os.replace(tymczasowy, self.plik_zapisu)
        except OSError:
            dziennik.warning("nie udało się zapisać stanu rotacji kont modelu")

    def zapisz_zdarzenie(self, rodzaj: str, klasa: str, proba: int) -> None:
        """`rodzaj`: przelaczenie | wyczerpane | brak_kont | powrot; `klasa`: limit | uwierzytelnienie | proces | brak."""
        with self._blokada:
            wpis = {"czas": int(self.teraz()), "rodzaj": rodzaj, "klasa": klasa, "proba": proba}
            self._rotacja["przelaczenia"] = ([wpis] + self._rotacja.get("przelaczenia", []))[:LIMIT_HISTORII]
            if rodzaj in {"wyczerpane", "brak_kont"}:
                self._rotacja["tryb"] = "zdegradowany"
                self._rotacja["ostatni_blad"] = wpis
            elif rodzaj == "powrot":
                self._rotacja["tryb"] = "normalny"
            self._zapisz()
        dziennik.info("rotacja kont modelu", extra={"rodzaj": rodzaj, "klasa": klasa, "proba": proba})

    def potwierdz_sukces(self) -> None:
        if self._rotacja.get("tryb") == "zdegradowany":
            self.zapisz_zdarzenie("powrot", "brak", 1)

    def migawka(self) -> dict[str, Any]:
        """Stan dla `GET /api/status` i panelu: kolejka (bez sekretów), tryb, przełączenia z ostatniej doby."""
        konta, zmierzono = self.odczytaj()
        granica = self.teraz() - OKNO_LICZNIKA_S
        przelaczenia = [p for p in self._rotacja.get("przelaczenia", []) if p.get("czas", 0) >= granica]
        dostepne = sum(1 for k in konta if k.dostepne(self.prog))
        aktualny = self.stan_aktualny(zmierzono)
        tryb = self._rotacja.get("tryb", "normalny")
        if aktualny and konta and dostepne == 0:
            tryb = "zdegradowany"
        return {
            "mode": tryb if konta or zmierzono else "unknown",
            "measuredAt": int(zmierzono) if zmierzono else None,
            "fresh": aktualny,
            "available": dostepne,
            "total": len(konta),
            "threshold": self.prog,
            "queue": [
                {"account": k.nazwa, "state": k.stan, "util5h": k.wykorzystanie_5h, "util7d": k.wykorzystanie_7d,
                 "resetAt": k.odnowienie, "available": k.dostepne(self.prog)}
                for k in konta
            ],
            "switches24h": sum(1 for p in przelaczenia if p.get("rodzaj") == "przelaczenie"),
            "recent": przelaczenia[:10],
        }  # fmt: skip


class RotujacaBrama:
    """Brama modelu z rotacją kont: ponawia turę po limicie lub błędzie uwierzytelnienia, zanim klient dostał tekst."""

    def __init__(self, wewnetrzna: ModelGate, kolejka: KolejkaKont, maks_prob: int = 3) -> None:
        self.wewnetrzna = wewnetrzna
        self.kolejka = kolejka
        self.maks_prob = max(1, maks_prob)

    async def run(
        self, *, conversation_id: str, prompt: str, resume_session: str | None, owner_initiated: bool = False
    ) -> AsyncIterator[ModelEvent]:
        if not self.kolejka.czy_mozna_wywolac():
            self.kolejka.zapisz_zdarzenie("brak_kont", "brak", 0)
            raise ModelUnavailable("brak dostępnego konta modelu (wszystkie na limicie albo wyłączone)")
        prob = self.kolejka.liczba_prob(self.maks_prob)
        for proba in range(1, prob + 1):
            wyslano_tekst = False
            ponow: str | None = None
            bufor: list[ModelEvent] = []
            strumien = self.wewnetrzna.run(conversation_id=conversation_id, prompt=prompt,
                                           resume_session=resume_session, owner_initiated=owner_initiated)  # fmt: skip
            try:
                async for zdarzenie in strumien:
                    if zdarzenie.kind in {"delta", "final"} and zdarzenie.text:
                        wyslano_tekst = True
                    if zdarzenie.kind == "result" and zdarzenie.data.get("is_error") and not wyslano_tekst:
                        klasa = klasyfikuj_blad(zdarzenie.data, zdarzenie.text)
                        if klasa is not None:
                            ponow = klasa
                            break
                    if not wyslano_tekst and zdarzenie.kind == "init":
                        bufor.append(zdarzenie)  # inicjalizacja przechodzi dalej tylko z próby, która się udała
                        continue
                    for z in bufor:
                        yield z
                    bufor.clear()
                    yield zdarzenie
            except ModelUnavailable:
                if wyslano_tekst or proba >= prob:
                    if not wyslano_tekst:
                        self.kolejka.zapisz_zdarzenie("wyczerpane", "proces", proba)
                    raise
                ponow = "proces"
            finally:
                zamknij = getattr(strumien, "aclose", None)
                if zamknij is not None:
                    with contextlib.suppress(Exception):
                        await zamknij()  # przerwana próba: proces modelu zabija blok finally bramy wewnętrznej
            if ponow is None:
                for z in bufor:
                    yield z
                self.kolejka.potwierdz_sukces()
                return
            if proba >= prob:
                self.kolejka.zapisz_zdarzenie("wyczerpane", ponow, proba)
                raise ModelUnavailable(f"konta modelu wyczerpane ({ponow})")
            self.kolejka.zapisz_zdarzenie("przelaczenie", ponow, proba)
