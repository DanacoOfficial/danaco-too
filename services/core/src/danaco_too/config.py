# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/config.py
# Responsibility:   Implements config.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Konfiguracja rdzenia.

Kolejność (późniejsze nadpisuje wcześniejsze): wartości domyślne ← plik JSON (DANACO_TOO_CONFIG) ←
plik environment.env (DANACO_TOO_ENV_FILE, wiersze KLUCZ=WARTOŚĆ) ← zmienne środowiska DANACO_TOO_*.
Jednostka systemd wczytuje environment.env przez EnvironmentFile, więc zmienne środowiska wystarczają.
Wartości sekretów nie są nigdzie wypisywane (repr ukrywa hasło bazy).
"""

from __future__ import annotations

import json
import os
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field, fields
from pathlib import Path
from typing import Any

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 18481
CACHE_SYSTEM = "/danaco-nexus/danaco-cache/system"


def _repository_root() -> Path | None:
    candidate = Path(__file__).resolve().parents[4]
    return candidate if (candidate / "databases" / "migrations").is_dir() else None


def _default_migrations() -> str:
    root = _repository_root()
    return str(root / "databases" / "migrations") if root else ""


def _json_list(value: Any) -> list[str]:
    if isinstance(value, str):
        value = json.loads(value)
    if not isinstance(value, list) or not all(isinstance(x, str) for x in value):
        raise ValueError("oczekiwano listy tekstów JSON")
    return list(value)


def _bool(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    return str(value).strip().lower() in {"1", "true", "tak", "yes", "on"}


@dataclass(frozen=True)
class Config:
    # serwer HTTP
    host: str = DEFAULT_HOST
    port: int = DEFAULT_PORT
    log_level: str = "INFO"
    # PostgreSQL (gniazdo w katalogu projektu, bez TCP; rola mapowana pg_ident)
    pg_dsn: str = ""
    pg_host: str = ""
    pg_port: int = 5432
    pg_user: str = ""
    pg_database: str = "too"
    pg_password: str = field(default="", repr=False)
    pg_pool_max: int = 10
    # pamięć i osadzenia (decyzja o osadzeniach: osadzenia liczone lokalnie)
    vector_dim: int = 1024
    embedder: str = "none"  # none | hash | http
    embedding_url: str = ""
    embedding_model: str = "bge-m3"
    memory_max_distance: float = 0.6
    # autonomia
    default_autonomy: int = 1
    # ścieżki
    data_dir: str = ""
    migrations_dir: str = field(default_factory=_default_migrations)
    decisions_dir: str = f"{CACHE_SYSTEM}/work-decisions"
    orders_dir: str = f"{CACHE_SYSTEM}/work-orders"
    audit_digest_dir: str = ""
    sync_interval_s: float = 5.0
    # uwierzytelnienie urządzeń (decyzja „Uwierzytelnienie urządzeń”)
    signature_window_s: int = 120
    nonce_ttl_s: int = 300
    pairing_ttl_s: int = 600
    pairing_failures_per_10min: int = 10
    # kanał zdarzeń (decyzja „Kanał: WebSocket + SSE/HTTP”)
    heartbeat_s: float = 10.0
    reauth_interval_s: float = 900.0
    reauth_timeout_s: float = 30.0
    subscriber_queue_limit: int = 256
    event_buffer: int = 2000
    # brama modelu, wariant B (decyzja „Ścieżka dostępu do modelu”)
    model_mode: str = "off"  # off | cli
    model_command: list[str] = field(default_factory=list)  # gdy puste: danaco-code-cli command <miejsce>
    model_place: str = "danaco-too/voice"
    model_label: str = "voice"
    model_timeout_s: float = 120.0
    code_cli_program: str = "danaco-code-cli"
    # rotacja kont modelu (model_accounts.py): kolejka z pliku stanu programu danaco-model-accounts (bez sekretów)
    model_rotation: bool = True
    model_rotation_max_attempts: int = 3
    model_accounts_state_file: str = "/danaco-nexus/danaco-cache/system/model-accounts/state.json"
    model_accounts_rules_file: str = "/etc/danaco/model-accounts/rules.json"
    model_accounts_threshold: float = 0.9
    memory_capture_turns: bool = True  # po zakończonej turze rozmowy zapis krótkotrwałego wpisu pamięci (z osadzeniem)
    # głos (decyzja „Głos: STT/TTS Google Cloud przez rdzeń”): usługa mowy Google przez REST z kluczem API; klucz tylko z pliku, nigdy w dzienniku
    speech_mode: str = "off"  # off | google
    google_speech_key_file: str = "/etc/danaco/secrets/danaco-too/google-speech.json"
    stt_language: str = "pl-PL"
    tts_voice: str = ""  # pusta = domyślny głos języka; np. pl-PL-Wavenet-E
    speech_timeout_s: float = 30.0
    speech_max_audio_bytes: int = 10_000_000
    # sejf dostępów („Dostępy”): klucz AES-GCM tylko z pliku (0640 root:danaco-too), nigdy w bazie ani w dzienniku
    credentials_key_file: str = "/etc/danaco/secrets/danaco-too/credentials.key"
    ssh_program: str = "ssh"
    credential_check_timeout_s: float = 20.0
    credential_confirmation_window_s: int = 120
    # agenci w tle
    agents_mode: str = "off"  # off | background
    agents_module_dir: str = "/danaco-nexus/danaco-config/danaco-mcp-programs-config"
    agents_session: str = "danaco-too"
    # retencja (dni); decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Retencja konfigurowalna”: konfigurowalna dla każdej klasy danych, domyślnie 30 dni. Ręczne usuwanie zawsze
    # dostępne. Nadpisanie zmiennymi DANACO_TOO_RETENTION_*_DAYS. Dziennik audytowy ma osobną, nienaruszalną ścieżkę.
    retention_assistant_conversation_days: int = 30
    retention_third_party_content_days: int = 30
    retention_transcript_days: int = 30
    retention_short_term_memory_days: int = 30
    retention_memory_deleted_days: int = 30
    retention_jobs_days: int = 30
    retention_long_term_review_days: int = 30

    def pg_connection(self) -> dict[str, Any]:
        """Argumenty asyncpg.create_pool; pusta tablica, gdy baza nie jest skonfigurowana."""
        if self.pg_dsn:
            return {"dsn": self.pg_dsn}
        if not self.pg_host:
            return {}
        result: dict[str, Any] = {"host": self.pg_host, "port": self.pg_port, "database": self.pg_database}
        if self.pg_user:
            result["user"] = self.pg_user
        if self.pg_password:
            result["password"] = self.pg_password
        return result

    @property
    def db_configured(self) -> bool:
        return bool(self.pg_dsn or self.pg_host)


# pole -> (nazwa zmiennej bez przedrostka, konwerter)
_CONVERTERS: dict[str, Callable[[Any], Any]] = {}
for _field in fields(Config):
    _kind = _field.type
    if _kind in ("int", int):
        _CONVERTERS[_field.name] = int
    elif _kind in ("float", float):
        _CONVERTERS[_field.name] = float
    elif _kind in ("bool", bool):
        _CONVERTERS[_field.name] = _bool
    elif _kind in ("list[str]",):
        _CONVERTERS[_field.name] = _json_list
    else:
        _CONVERTERS[_field.name] = str


def load_env_file(path: str | Path) -> dict[str, str]:
    """Czyta plik w formacie systemd EnvironmentFile (KLUCZ=WARTOŚĆ, komentarze #, opcjonalne cudzysłowy)."""
    result: dict[str, str] = {}
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        result[key.strip()] = value
    return result


def load_config(env: Mapping[str, str] | None = None) -> Config:
    """Buduje konfigurację z JSON, pliku environment.env i zmiennych DANACO_TOO_<POLE>."""
    env = os.environ if env is None else env
    values: dict[str, Any] = {}

    path = env.get("DANACO_TOO_CONFIG")
    if path:
        values.update(json.loads(Path(path).read_text(encoding="utf-8")))

    source: dict[str, str] = {}
    env_file = env.get("DANACO_TOO_ENV_FILE")
    if env_file:
        source.update(load_env_file(env_file))
    source.update({k: v for k, v in env.items() if k.startswith("DANACO_TOO_")})

    for option in _CONVERTERS:
        name = f"DANACO_TOO_{option.upper()}"
        if name in source:
            values[option] = source[name]

    data: dict[str, Any] = {}
    for option, converter in _CONVERTERS.items():
        if option in values:
            data[option] = converter(values[option])
    if "log_level" in data:
        data["log_level"] = str(data["log_level"]).upper()
    configuration = Config(**data)
    _check(configuration)
    return configuration


def _check(configuration: Config) -> None:
    if not 0 <= configuration.default_autonomy <= 3:
        raise ValueError("default_autonomy musi mieścić się w zakresie 0–3")
    if not 8 <= configuration.vector_dim <= 2000:
        raise ValueError("vector_dim musi mieścić się w zakresie 8–2000 (limit indeksu HNSW)")
    if configuration.embedder not in {"none", "hash", "http"}:
        raise ValueError("embedder: none | hash | http")
    if configuration.model_mode not in {"off", "cli"}:
        raise ValueError("model_mode: off | cli")
    if configuration.speech_mode not in {"off", "google"}:
        raise ValueError("speech_mode: off | google")
    if configuration.agents_mode not in {"off", "background"}:
        raise ValueError("agents_mode: off | background")
    if not 1 <= configuration.model_rotation_max_attempts <= 10:
        raise ValueError("model_rotation_max_attempts musi mieścić się w zakresie 1–10")
    if configuration.nonce_ttl_s < 2 * configuration.signature_window_s:
        raise ValueError("nonce_ttl_s musi wynosić co najmniej dwukrotność signature_window_s")

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
