"""Uruchomienie rdzenia: python -m danaco_too (host i port z konfiguracji, domyślnie 127.0.0.1:18481)."""

from __future__ import annotations

import logging

import uvicorn

from .aplikacja import utworz_aplikacje
from .config import wczytaj_konfiguracje
from .dziennik import skonfiguruj_dziennik
from .wersja import WERSJA, skrot_git


def main() -> None:
    konfiguracja = wczytaj_konfiguracje()
    skonfiguruj_dziennik(konfiguracja.log_level)
    logging.getLogger("danaco_too").info(
        "start rdzenia", extra={"version": WERSJA, "sha": skrot_git(), "port": konfiguracja.port}
    )
    uvicorn.run(
        utworz_aplikacje(konfiguracja),
        host=konfiguracja.host,
        port=konfiguracja.port,
        log_config=None,
        access_log=False,  # dziennik dostępu uvicorn zapisywałby query string (np. treść zapytania do pamięci)
        ws_ping_interval=10,  # heartbeat protokołu WebSocket (decyzja „Kanał: WebSocket + SSE/HTTP”: ping co 10 s, zamknięcie po dwóch nieodebranych)
        ws_ping_timeout=20,
    )


if __name__ == "__main__":
    main()
