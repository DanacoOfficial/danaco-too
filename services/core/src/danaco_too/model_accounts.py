# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/model_accounts.py
# Responsibility:   Implements model_accounts.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Rotacja kont modelu w rdzeniu (uzupełnienie bramy Code CLI, decyzja „Ścieżka dostępu do modelu”).

Rdzeń nie dotyka tokenów: konto wybiera brama Code CLI (`danaco-model-accounts pick`, przypięcie do sesji Code CLI,
wykluczenie konta na 300 s po 401/403/429 i jedno ponowienie). Rdzeń dokłada warstwę, której brama nie ma:

- **kolejka kont** — odczyt `state.json` programu `danaco-model-accounts` (bez sekretów: stan, wykorzystanie 5 h i 7 dni,
  odnowienia) i reguł `rules.json` (konta wyłączone); kolejność jak w `pick`: dostępne konta od najmniejszego wykorzystania;
- **wykrywanie limitu i błędu uwierzytelnienia** w wyniku procesu modelu (pole `api_error_status` albo kod/treść błędu);
- **przełączenie** — ponowienie tury, zanim klient dostał pierwszy fragment: brama wykluczyła konto po odmowie, więc
  kolejne żądanie dostaje następne konto z kolejki; po wyczerpaniu prób albo bez dostępnych kont — tryb zdegradowany
  (`E_MODEL_UNAVAILABLE`, wiadomość nie ginie: tura kończy się błędem, klient może ponowić);
- **zapis stanu** — `<data_dir>/model-accounts/rotation.json` (0640, zapis atomowy): ostatnie przełączenia, liczniki, tryb;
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

from .config import DEFAULTS
from .constants import HISTORY_LIMIT
from .modelgate import ModelEvent, ModelGate, ModelUnavailable

log = logging.getLogger("danaco_too.model_accounts")

ACCOUNT_STATE = DEFAULTS.model_accounts_state_file
ACCOUNT_RULES = DEFAULTS.model_accounts_rules_file
THRESHOLD = DEFAULTS.model_accounts_threshold
MAX_STATE_AGE_S = DEFAULTS.model_accounts_max_state_age_s
COUNTER_WINDOW_S = 24 * 3600

LIMIT_CODES = {429, 529}
AUTHENTICATION_CODES = {401, 403}
LIMIT_PATTERN = re.compile(r"\b(429|529)\b|rate[_ ]?limit|overloaded|usage limit|limit reached|quota", re.IGNORECASE)
AUTHENTICATION_PATTERN = re.compile(
    r"\b(401|403)\b|authentication|unauthori[sz]ed|invalid (api key|x-api-key|bearer)|oauth token|token (has )?expired"
    r"|permission[_ ]denied|forbidden",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class ModelAccount:
    name: str
    state: str  # Ok | limited | invalid | error | disabled | unknown.
    usage_5h: float | None
    usage_7d: float | None
    renewal: int | None

    @property
    def usage(self) -> float:
        values = [w for w in (self.usage_5h, self.usage_7d) if w is not None]
        return max(values) if values else 0.0

    def available(self, threshold: float) -> bool:
        return self.state == "ok" and self.usage < threshold


def classify_error(data: dict[str, Any] | None, text: str = "") -> str | None:
    """Funkcja zwraca klasę błędu modelu: `limit`, `authentication` albo None (inny błąd albo brak błędu)."""
    data = data or {}
    status = data.get("api_error_status")
    with contextlib.suppress(TypeError, ValueError):
        status = int(status) if status is not None else None
    if status in LIMIT_CODES:
        return "limit"
    if status in AUTHENTICATION_CODES:
        return "authentication"
    sample = f"{data.get('error') or ''} {text or ''}"[:2000]
    if AUTHENTICATION_PATTERN.search(sample):
        return "authentication"
    if LIMIT_PATTERN.search(sample):
        return "limit"
    return None


def _count(value: Any) -> float | None:
    try:
        count = float(value) if value is not None else None
    except (TypeError, ValueError):
        return None
    # Json Pythona domyślnie wczytuje NaN/Infinity; odfiltruj je, by nie zatruwały porównań i int().
    return count if count is None or math.isfinite(count) else None


def _integer(value: Any) -> int | None:
    """`int()` z pliku stanu tylko dla skończonej liczby — NaN/Infinity (dozwolone przez json) nie wywracają odczytu."""
    if not isinstance(value, (int, float)) or isinstance(value, bool):
        return None
    if not math.isfinite(value):
        return None
    return int(value)


class AccountQueue:
    """Klasa łączy kolejkę kont modelu z pliku stanu programu pomiaru i zapis historii przełączeń rdzenia."""

    def __init__(
        self, state_path: str = ACCOUNT_STATE, save_directory: str = "", *, path_rules: str = ACCOUNT_RULES,
        threshold: float = THRESHOLD, max_age_s: float = MAX_STATE_AGE_S, now: Callable[[], float] = time.time,
    ) -> None:
        self.state_path = state_path
        self.path_rules = path_rules
        self.save_file = Path(save_directory) / "model-accounts" / "rotation.json" if save_directory else None
        self.threshold = threshold
        self.max_age_s = max_age_s
        self.now = now
        self._lock = threading.Lock()
        self._rotation = self._load_rotation()

    # Ta sekcja dotyczy tematu: odczyt stanu kont (bez sekretów).
    def _disabled(self) -> set[str]:
        try:
            data = json.loads(Path(self.path_rules).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return set()
        return {str(k) for k in (data.get("disabled") or [])} if isinstance(data, dict) else set()

    def read_accounts(self) -> tuple[list[ModelAccount], float | None]:
        """Funkcja zwraca konta w kolejności wyboru (dostępne od najmniejszego wykorzystania, potem pozostałe) i czas pomiaru."""
        try:
            data = json.loads(Path(self.state_path).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return [], None
        if not isinstance(data, dict) or not isinstance(data.get("accounts"), dict):
            return [], None
        disabled = self._disabled()
        accounts = []
        for name, entry in sorted(data["accounts"].items()):
            if not isinstance(entry, dict) or not str(name).startswith("account-"):
                continue
            state = "disabled" if name in disabled else str(entry.get("state") or "unknown")
            renewal = entry.get("reset")
            accounts.append(ModelAccount(
                name=str(name), state=state, usage_5h=_count(entry.get("util_5h")),
                usage_7d=_count(entry.get("util_7d")),
                renewal=_integer(renewal),
            ))  # fmt: skip
        accounts.sort(key=lambda k: (not k.available(self.threshold), k.usage, k.name))
        measured = data.get("updated_at")
        measured = _count(measured) if isinstance(measured, (int, float)) else None
        return accounts, measured

    def is_fresh(self, measured: float | None) -> bool:
        return measured is not None and self.now() - measured <= self.max_age_s

    def can_invoke(self) -> bool:
        """Fałsz tylko wtedy, gdy aktualny pomiar mówi, że żadne konto nie jest dostępne (stan nieaktualny = próbujemy)."""
        accounts, measured = self.read_accounts()
        if not accounts or not self.is_fresh(measured):
            return True
        return any(k.available(self.threshold) for k in accounts)

    def attempt_count(self, maximum: int) -> int:
        """Funkcja zwraca liczbę prób tury: tyle, ile kont dostępnych (co najmniej 1, najwyżej `max`); brak pomiaru daje `max`."""
        accounts, measured = self.read_accounts()
        if not accounts or not self.is_fresh(measured):
            return max(1, maximum)
        return max(1, min(maximum, sum(1 for k in accounts if k.available(self.threshold))))

    # Ta sekcja dotyczy tematu: zapis historii przełączeń.
    def _load_rotation(self) -> dict[str, Any]:
        empty: dict[str, Any] = {"version": 1, "switches": [], "mode": "normal", "last_error": None}
        if self.save_file is None:
            return empty
        try:
            data = json.loads(self.save_file.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return empty
        return data if isinstance(data, dict) and isinstance(data.get("switches"), list) else empty

    def _save(self) -> None:
        if self.save_file is None:
            return
        try:
            self.save_file.parent.mkdir(parents=True, exist_ok=True, mode=0o750)
            descriptor, temporary = tempfile.mkstemp(dir=self.save_file.parent, prefix=".rotation-", suffix=".json")
            with os.fdopen(descriptor, "w", encoding="utf-8") as file:
                json.dump(self._rotation, file, ensure_ascii=False, indent=2)
            os.chmod(temporary, 0o640)
            os.replace(temporary, self.save_file)
        except OSError:
            log.warning("nie udało się zapisać stanu rotacji kont modelu")

    def save_event(self, kind: str, error_class: str, attempt: int) -> None:
        """`kind`: switch | exhausted | no_accounts | return; `class`: limit | authentication | process | none."""
        with self._lock:
            entry = {"time": int(self.now()), "kind": kind, "class": error_class, "attempt": attempt}
            self._rotation["switches"] = ([entry] + self._rotation.get("switches", []))[:HISTORY_LIMIT]
            if kind in {"exhausted", "no_accounts"}:
                self._rotation["mode"] = "degraded"
                self._rotation["last_error"] = entry
            elif kind == "return":
                self._rotation["mode"] = "normal"
            self._save()
        log.info("rotacja kont modelu", extra={"kind": kind, "class": error_class, "attempt": attempt})

    def confirm_success(self) -> None:
        if self._rotation.get("mode") == "degraded":
            self.save_event("return", "none", 1)

    def snapshot(self) -> dict[str, Any]:
        """Funkcja zwraca stan dla `GET /api/status` i panelu: kolejka (bez sekretów), tryb, przełączenia z ostatniej doby."""
        accounts, measured = self.read_accounts()
        boundary = self.now() - COUNTER_WINDOW_S
        switches = [p for p in self._rotation.get("switches", []) if p.get("time", 0) >= boundary]
        available = sum(1 for k in accounts if k.available(self.threshold))
        current = self.is_fresh(measured)
        mode = self._rotation.get("mode", "normal")
        if current and accounts and available == 0:
            mode = "degraded"
        return {
            "mode": mode if accounts or measured else "unknown",
            "measuredAt": int(measured) if measured else None,
            "fresh": current,
            "available": available,
            "total": len(accounts),
            "threshold": self.threshold,
            "queue": [
                {"account": k.name, "state": k.state, "util5h": k.usage_5h, "util7d": k.usage_7d,
                 "resetAt": k.renewal, "available": k.available(self.threshold)}
                for k in accounts
            ],
            "switches24h": sum(1 for p in switches if p.get("kind") == "switch"),
            "recent": switches[:10],
        }  # fmt: skip


class RotatingGate:
    """Brama modelu z rotacją kont: ponawia turę po limicie lub błędzie uwierzytelnienia, zanim klient dostał tekst."""

    def __init__(self, internal: ModelGate, queue: AccountQueue, max_attempts: int = DEFAULTS.model_rotation_max_attempts) -> None:
        self.internal = internal
        self.queue = queue
        self.max_attempts = max(1, max_attempts)

    async def run(
        self, *, conversation_id: str, prompt: str, resume_session: str | None, official_initiated: bool = False
    ) -> AsyncIterator[ModelEvent]:
        if not self.queue.can_invoke():
            self.queue.save_event("no_accounts", "none", 0)
            raise ModelUnavailable("brak dostępnego konta modelu (wszystkie na limicie albo wyłączone)")
        attempt_limit = self.queue.attempt_count(self.max_attempts)
        for attempt in range(1, attempt_limit + 1):
            text_sent = False
            retry: str | None = None
            buffer: list[ModelEvent] = []
            stream = self.internal.run(conversation_id=conversation_id, prompt=prompt,
                                           resume_session=resume_session, official_initiated=official_initiated)  # fmt: skip
            try:
                async for event in stream:
                    if event.kind in {"delta", "final"} and event.text:
                        text_sent = True
                    if event.kind == "result" and event.data.get("is_error") and not text_sent:
                        error_class = classify_error(event.data, event.text)
                        if error_class is not None:
                            retry = error_class
                            break
                    if not text_sent and event.kind == "init":
                        buffer.append(event)  # Inicjalizacja przechodzi dalej tylko z próby, która się udała.
                        continue
                    for z in buffer:
                        yield z
                    buffer.clear()
                    yield event
            except ModelUnavailable:
                if text_sent or attempt >= attempt_limit:
                    if not text_sent:
                        self.queue.save_event("exhausted", "process", attempt)
                    raise
                retry = "process"
            finally:
                close = getattr(stream, "aclose", None)
                if close is not None:
                    with contextlib.suppress(Exception):
                        await close()  # Przerwana próba: proces modelu zabija blok finally bramy wewnętrznej.
            if retry is None:
                for z in buffer:
                    yield z
                self.queue.confirm_success()
                return
            if attempt >= attempt_limit:
                self.queue.save_event("exhausted", retry, attempt)
                raise ModelUnavailable(f"konta modelu wyczerpane ({retry})")
            self.queue.save_event("switch", retry, attempt)

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
