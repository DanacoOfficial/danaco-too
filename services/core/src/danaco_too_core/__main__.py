"""Uruchomienie rdzenia: python -m danaco_too_core (host i port z konfiguracji, domyślnie 127.0.0.1:18481)."""

from __future__ import annotations

import logging

import uvicorn

from .aplikacja import app
from .config import wczytaj_konfiguracje
from .dziennik import skonfiguruj_dziennik
from .wersja import WERSJA, skrot_git


def main() -> None:
    konfiguracja = wczytaj_konfiguracje()
    skonfiguruj_dziennik(konfiguracja.log_level)
    logging.getLogger("danaco_too_core").info(
        "start rdzenia", extra={"version": WERSJA, "sha": skrot_git(), "port": konfiguracja.port}
    )
    uvicorn.run(app, host=konfiguracja.host, port=konfiguracja.port, log_config=None)


if __name__ == "__main__":
    main()
