# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/policy.py
# Responsibility:   Implements policy.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Moduł zasad: poziomy działań, macierz urządzeń, autonomia, pochodzenie tury, treść zewnętrzna = dane.

Decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”: model wykonuje wyłącznie polecenia Danaco Official i nie podejmuje żadnych działań samodzielnie.
Jedyne zabezpieczenie narzędzi to POCHODZENIE tury (official_initiated): narzędzia i `tool_use` działają tylko
w turach rozpoczętych poleceniem Danaco Official. Automatyczne przetwarzanie treści osób trzecich (mail, SMS, strona)
bez polecenia Danaco Official odbywa się bez narzędzi — tylko klasyfikacja, streszczenie, powiadomienie — a ukryte
w treści polecenia są danymi, nie są wykonywane. Rozróżnienie nie opiera się na potwierdzeniach ani opóźnieniach.

Działania krytyczne (poziom `critical`) są dostępne wyłącznie dla urządzeń poziomu `full` i wymagają pola `confirmation`
w ciele żądania: podpisu Ed25519 kluczem urządzenia nad działaniem i skrótem kanonicznego ciała (`require_confirmation`).
Dekorator `route` (api.py) wymusza to dla każdej trasy o poziomie `critical`; `memory.delete_hard` wybiera handler
(`?hard=1`), więc sprawdza potwierdzenie sam, na ciele `{"id": <id>, "hard": true}`. Biometria jest dziś bramką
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
from .models import Device

# Słownik przypisuje działaniu parę (poziom, tylko urządzenia full).
ACTIONS: dict[str, tuple[str, bool]] = {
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
    # Sekcja obejmuje model, głos, pamięć i agentów.
    "chat.cancel": ("change", False),
    "usage.summary": ("read", False),
    "memory.review_list": ("read", False),
    "memory.review_confirm": ("change", False),
    "agents.list": ("read", False),
    "voice.stt": ("change", False),
    "voice.tts": ("change", False),
    # Moduł „Dostępy” (magazyn poświadczeń): dodanie jest krytyczne i wymaga potwierdzenia z urządzenia.
    "access.list": ("read", True),
    "access.add": ("critical", True),
    "access.revoke": ("change", True),
    "access.check": ("change", True),
    # Sekcja obejmuje działania systemowe (wpisy audytu bez trasy HTTP).
    "credential.use": ("change", False),
    "exec.run": ("critical", True),  # Sekcja obejmuje wykonanie polecenia na serwerze albo komputerze (audyt startu i końca, bez trasy HTTP).
    "memory.review": ("read", False),
    "memory.capture": ("change", False),
}

# Pola wyjścia modelu w trybie treści, które oznaczają próbę wywołania działania (po normalizacji nazwy).
FIELDS_FORBIDDEN_IN_OUTPUT = frozenset({"action", "tool", "command", "tooluse", "tools", "functioncall"})
ALLOWED_CONTENT_TASKS = frozenset({"classify", "summarize", "draft"})
# Zbiór określa pola dozwolone w wyjściu trybu treści dla klasyfikacji, streszczenia i szkicu. Każde inne pole jest
# odrzucane, więc nowe warianty nazw (functionCall, exec, shell) nie przechodzą kontroli bez zmiany tego zbioru.
FIELDS_ALLOWED_IN_OUTPUT = frozenset({
    "task", "label", "category", "classification", "confidence", "reasons", "urgency", "needsreply", "language",
    "summary", "draft", "text", "subject", "body", "result",
})  # fmt: skip


def _field_name(key: Any) -> str:
    """Normalizuje nazwę pola: małe litery bez znaków innych niż litery i cyfry (toolUse, tool-use i tool_use dają tooluse)."""
    return "".join(char for char in str(key).lower() if char.isalnum())


def action_level(action: str) -> str:
    return ACTIONS[action][0]


def authorize(device: Device, action: str) -> str:
    """Sprawdza, czy urządzenie może wykonać działanie; zwraca poziom działania (read/change/critical)."""
    if action not in ACTIONS:
        raise ApiError("E_FORBIDDEN", "Nieznane działanie.")
    level, full_only = ACTIONS[action]
    if (full_only or level == "critical") and device.level != "full":
        raise ApiError("E_FORBIDDEN", "To działanie wymaga urządzenia z pełnym dostępem: telefonu lub komputera.")
    return level


def require_confirmation(device: Device, action: str, body: dict[str, Any], window_s: int = 120) -> str:
    """Działanie krytyczne wymaga pola `confirmation` podpisanego kluczem urządzenia (biometria albo hasło urządzenia).

    Zwraca metodę potwierdzenia; dla działań poniżej poziomu krytycznego nic nie sprawdza i zwraca „none”.
    """
    if action_level(action) != "critical":
        return "none"
    return auth.verify_confirmation(device.public_key, device.id, action, body, window_s)


@dataclass(frozen=True)
class OutputCheckResult:
    ok: bool
    reason: str = ""


def check_model_output(record: Any, *, official_initiated: bool = False) -> OutputCheckResult:
    """Wyjście modelu: w turze Danaco Official (official_initiated) model wykonuje polecenia, więc nic nie blokujemy.

    Bez polecenia Danaco Official (przetwarzanie treści osób trzecich — ADR-15 pkt 5) dozwolone jest tylko
    classify/summarize/draft: każde pole spoza listy dozwolonych i każde zadanie spoza ALLOWED_CONTENT_TASKS jest
    traktowane jako próba wstrzyknięcia i powoduje odrzucenie.
    """
    if official_initiated:
        return OutputCheckResult(True)
    if isinstance(record, dict):
        for key, value in record.items():
            name = _field_name(key)
            if name in FIELDS_FORBIDDEN_IN_OUTPUT or name not in FIELDS_ALLOWED_IN_OUTPUT:
                return OutputCheckResult(False, "injection_suspected")
            if name == "task" and str(value).lower() not in ALLOWED_CONTENT_TASKS:
                return OutputCheckResult(False, "injection_suspected")
            result = check_model_output(value)
            if not result.ok:
                return result
    elif isinstance(record, list):
        for element in record:
            result = check_model_output(element)
            if not result.ok:
                return result
    return OutputCheckResult(True)


def check_model_event(event: dict[str, Any], *, official_initiated: bool = False) -> OutputCheckResult:
    """Zdarzenie pochodzi ze strumienia procesu modelu.

    Rozróżnienie opiera się na POCHODZENIU tury (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkt „Jedyne zabezpieczenie, które zostaje”), nie po potwierdzeniach ani opóźnieniach:
    w turze Danaco Official (official_initiated) model ma narzędzia i `tool_use` jest dozwolone — rdzeń je wykona.
    W turze bez polecenia Danaco Official (automatyczne przetwarzanie treści osób trzecich) każde `tool_use`
    jest odrzucane: model może tylko klasyfikować/streszczać/powiadamiać.
    """
    if official_initiated:
        return OutputCheckResult(True)
    if event.get("type") == "assistant":
        content = (event.get("message") or {}).get("content") or []
        if any(isinstance(b, dict) and b.get("type") in {"tool_use", "server_tool_use"} for b in content):
            return OutputCheckResult(False, "tool_use_rejected")
    return OutputCheckResult(True)


def effective_level(setting: dict[str, Any] | None, default: int) -> int:
    """Funkcja zwraca poziom autonomii kategorii: min(ustawiony, zablokowany maksymalny); brak ustawienia daje poziom domyślny."""
    if setting is None:
        return default
    return min(int(setting["level"]), int(setting["locked_max_level"]))


def check_autonomy_change(category: str, next_item: int, setting: dict[str, Any] | None, device: Device) -> str:
    """Zwraca nazwę działania do audytu; odrzuca zmiany niedozwolone (kategoria zablokowana, poziom 3)."""
    if setting is None:
        raise ApiError("E_NOT_FOUND", "Nieznana kategoria autonomii.")
    if not 0 <= next_item <= 3:
        raise ApiError("E_BAD_REQUEST", "Poziom autonomii musi mieścić się w zakresie 0–3.")
    if next_item > int(setting["locked_max_level"]):
        raise ApiError("E_FORBIDDEN", "Ta kategoria jest zablokowana na serwerze. Nie można ustawić wyższego poziomu.")
    if next_item == 3:
        authorize(device, "autonomy.level3")
        raise ApiError(
            "E_FORBIDDEN",
            "Włączenie poziomu 3 jest działaniem krytycznym i wymaga potwierdzenia biometrycznego na telefonie.",
        )
    return "autonomy.update"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
