# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Moduł zasad: poziomy działań, macierz urządzeń, autonomia, pochodzenie tury, treść zewnętrzna = dane.

Decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”: model wykonuje wyłącznie polecenia właściciela i nie podejmuje żadnych działań samodzielnie.
Jedyne zabezpieczenie narzędzi to POCHODZENIE tury (owner_initiated): narzędzia i `tool_use` działają tylko
w turach rozpoczętych poleceniem właściciela. Automatyczne przetwarzanie treści osób trzecich (mail, SMS, strona)
bez polecenia właściciela odbywa się bez narzędzi — tylko klasyfikacja, streszczenie, powiadomienie — a ukryte
w treści polecenia są danymi, nie są wykonywane. Rozróżnienie nie opiera się na potwierdzeniach ani opóźnieniach.

Działania krytyczne (poziom `critical`) są dostępne wyłącznie dla urządzeń poziomu `full` i wymagają pola `confirmation`
w ciele żądania: podpisu Ed25519 kluczem urządzenia nad działaniem i skrótem kanonicznego ciała (`wymagaj_potwierdzenia`).
Dekorator `trasa` (api.py) wymusza to dla każdej trasy o poziomie `critical`; `memory.delete_hard` wybiera handler
(`?twarde=1`), więc sprawdza potwierdzenie sam, na ciele `{"id": <id>, "twarde": true}`. Biometria jest dziś bramką
interfejsu klienta, a nie własnością klucza (osobne ustalenie „Android: confirmation zwykłym kluczem, biometria tylko w UI”). Zmiana autonomii na poziom 3 (`autonomy.level3`)
jest nadal odrzucana, dopóki potwierdzenie biometryczne nie zostanie wprowadzone do tej ścieżki.

`device.revoke` jest działaniem poziomu `change` (tylko `full`) bez potwierdzenia: natychmiastowe odcięcie skradzionego
urządzenia nie może czekać na biometrię, tak samo jak `access.revoke`. Odwołanie jest ograniczeniem uprawnień, a nie ich
rozszerzeniem, więc nadużycie nie daje atakującemu nowych możliwości poza zablokowaniem urządzenia.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from . import auth
from .errors import ApiError
from .modele import Device

# Działanie → (poziom, tylko urządzenia full)
DZIALANIA: dict[str, tuple[str, bool]] = {
    "device.list": ("read", False),
    "device.pair_start": ("change", True),
    "device.key_rotate": ("change", False),
    "device.revoke": ("change", True),
    "device.result": ("change", False),
    "conversation.create": ("change", False),
    "conversation.list": ("read", False),
    "conversation.history": ("read", False),
    "chat.message": ("change", False),
    "memory.write": ("change", False),
    "memory.update": ("change", False),
    "memory.search": ("read", False),
    "memory.delete": ("change", False),
    "memory.delete_hard": ("critical", True),
    "queue.list": ("read", False),
    "queue.enqueue": ("change", True),
    "queue.approve": ("change", False),
    "queue.reject": ("change", False),
    "decisions.list": ("read", False),
    "decisions.show": ("read", False),
    "decisions.refresh": ("read", False),
    "orders.list": ("read", False),
    "agents.start": ("change", True),
    "agents.status": ("read", False),
    "agents.message": ("change", True),
    "agents.stop": ("change", False),
    "autonomy.list": ("read", False),
    "autonomy.update": ("change", True),
    "autonomy.level3": ("critical", True),
    "audit.list": ("read", False),
    "audit.undo": ("change", False),
    "system.snapshot": ("read", False),
    "events.stream": ("read", False),
    # model, głos, pamięć i agenci
    "chat.cancel": ("change", False),
    "usage.summary": ("read", False),
    "memory.review_list": ("read", False),
    "memory.review_confirm": ("change", False),
    "agents.list": ("read", False),
    "voice.stt": ("change", False),
    "voice.tts": ("change", False),
    # moduł „Dostępy” (sejf poświadczeń): dodanie = krytyczne z potwierdzeniem z urządzenia
    "access.list": ("read", True),
    "access.add": ("critical", True),
    "access.revoke": ("change", True),
    "access.check": ("change", True),
    # działania systemowe (wpisy audytu bez trasy HTTP)
    "credential.use": ("change", False),
    "exec.run": ("critical", True),  # wykonanie polecenia na serwerze albo komputerze (audyt startu i końca, bez trasy HTTP)
    "memory.review": ("read", False),
    "memory.capture": ("change", False),
}

# Pola wyjścia modelu w trybie treści, które oznaczają próbę wywołania działania.
POLA_ZAKAZANE_W_WYJSCIU = frozenset({"action", "tool", "command", "tool_use", "tools", "function_call"})
DOZWOLONE_ZADANIA_TRESCI = frozenset({"classify", "summarize", "draft"})


def poziom_dzialania(akcja: str) -> str:
    return DZIALANIA[akcja][0]


def autoryzuj(device: Device, akcja: str) -> str:
    """Sprawdza, czy urządzenie może wykonać działanie; zwraca poziom działania (read/change/critical)."""
    if akcja not in DZIALANIA:
        raise ApiError("E_FORBIDDEN", "Nieznane działanie.")
    poziom, tylko_full = DZIALANIA[akcja]
    if (tylko_full or poziom == "critical") and device.level != "full":
        raise ApiError("E_FORBIDDEN", "To działanie wymaga urządzenia z pełnym dostępem: telefonu lub komputera.")
    return poziom


def wymagaj_potwierdzenia(device: Device, akcja: str, cialo: dict[str, Any], okno_s: int = 120) -> str:
    """Działanie krytyczne wymaga pola `confirmation` podpisanego kluczem urządzenia (biometria albo hasło urządzenia).

    Zwraca metodę potwierdzenia; dla działań poniżej poziomu krytycznego nic nie sprawdza i zwraca „none”.
    """
    if poziom_dzialania(akcja) != "critical":
        return "none"
    return auth.sprawdz_potwierdzenie(device.public_key, device.id, akcja, cialo, okno_s)


@dataclass(frozen=True)
class WynikKontroliWyjscia:
    ok: bool
    powod: str = ""


def sprawdz_wyjscie_modelu(obiekt: Any, *, owner_initiated: bool = False) -> WynikKontroliWyjscia:
    """Wyjście modelu: w turze właściciela (owner_initiated) model wykonuje polecenia, więc nic nie blokujemy.

    Bez polecenia właściciela (przetwarzanie treści osób trzecich — ADR-15 pkt 5) dozwolone jest tylko
    classify/summarize/draft; pola action/tool/command są próbą wstrzyknięcia i powodują odrzucenie.
    """
    if owner_initiated:
        return WynikKontroliWyjscia(True)
    if isinstance(obiekt, dict):
        for klucz, wartosc in obiekt.items():
            if str(klucz).lower() in POLA_ZAKAZANE_W_WYJSCIU:
                return WynikKontroliWyjscia(False, "injection_suspected")
            wynik = sprawdz_wyjscie_modelu(wartosc)
            if not wynik.ok:
                return wynik
    elif isinstance(obiekt, list):
        for element in obiekt:
            wynik = sprawdz_wyjscie_modelu(element)
            if not wynik.ok:
                return wynik
    return WynikKontroliWyjscia(True)


def sprawdz_zdarzenie_modelu(zdarzenie: dict[str, Any], *, owner_initiated: bool = False) -> WynikKontroliWyjscia:
    """Zdarzenie strumienia procesu modelu.

    Rozróżnienie po POCHODZENIU tury (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Jedyne zabezpieczenie, które zostaje”), nie po potwierdzeniach ani opóźnieniach:
    w turze właściciela (owner_initiated) model ma narzędzia i `tool_use` jest dozwolone — rdzeń je wykona.
    W turze bez polecenia właściciela (automatyczne przetwarzanie treści osób trzecich) każde `tool_use`
    jest odrzucane: model może tylko klasyfikować/streszczać/powiadamiać.
    """
    if owner_initiated:
        return WynikKontroliWyjscia(True)
    if zdarzenie.get("type") == "assistant":
        tresc = (zdarzenie.get("message") or {}).get("content") or []
        if any(isinstance(b, dict) and b.get("type") in {"tool_use", "server_tool_use"} for b in tresc):
            return WynikKontroliWyjscia(False, "tool_use_rejected")
    return WynikKontroliWyjscia(True)


def poziom_efektywny(ustawienie: dict[str, Any] | None, domyslny: int) -> int:
    """Poziom autonomii kategorii: min(ustawiony, zablokowany maksymalny); brak ustawienia = domyślny."""
    if ustawienie is None:
        return domyslny
    return min(int(ustawienie["level"]), int(ustawienie["locked_max_level"]))


def sprawdz_zmiane_autonomii(kategoria: str, nowy: int, ustawienie: dict[str, Any] | None, device: Device) -> str:
    """Zwraca nazwę działania do audytu; odrzuca zmiany niedozwolone (kategoria zablokowana, poziom 3)."""
    if ustawienie is None:
        raise ApiError("E_NOT_FOUND", "Nieznana kategoria autonomii.")
    if not 0 <= nowy <= 3:
        raise ApiError("E_BAD_REQUEST", "Poziom autonomii musi mieścić się w zakresie 0–3.")
    if nowy > int(ustawienie["locked_max_level"]):
        raise ApiError("E_FORBIDDEN", "Ta kategoria jest zablokowana na serwerze. Nie można ustawić wyższego poziomu.")
    if nowy == 3:
        autoryzuj(device, "autonomy.level3")
        raise ApiError(
            "E_FORBIDDEN",
            "Włączenie poziomu 3 jest działaniem krytycznym i wymaga potwierdzenia biometrycznego na telefonie.",
        )
    return "autonomy.update"
