# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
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

DOMYSLNY_HOST = "127.0.0.1"
DOMYSLNY_PORT = 18481
CACHE_SYSTEM = "/danaco-nexus/danaco-cache/system"


def _korzen_repozytorium() -> Path | None:
    kandydat = Path(__file__).resolve().parents[4]
    return kandydat if (kandydat / "databases" / "too" / "migrations").is_dir() else None


def _domyslne_migracje() -> str:
    korzen = _korzen_repozytorium()
    return str(korzen / "databases" / "too" / "migrations") if korzen else ""


def _lista_json(wartosc: Any) -> list[str]:
    if isinstance(wartosc, str):
        wartosc = json.loads(wartosc)
    if not isinstance(wartosc, list) or not all(isinstance(x, str) for x in wartosc):
        raise ValueError("oczekiwano listy tekstów JSON")
    return list(wartosc)


def _bool(wartosc: Any) -> bool:
    if isinstance(wartosc, bool):
        return wartosc
    return str(wartosc).strip().lower() in {"1", "true", "tak", "yes", "on"}


@dataclass(frozen=True)
class Config:
    # serwer HTTP
    host: str = DOMYSLNY_HOST
    port: int = DOMYSLNY_PORT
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
    migrations_dir: str = field(default_factory=_domyslne_migracje)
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

    def pg_polaczenie(self) -> dict[str, Any]:
        """Argumenty asyncpg.create_pool; pusta tablica, gdy baza nie jest skonfigurowana."""
        if self.pg_dsn:
            return {"dsn": self.pg_dsn}
        if not self.pg_host:
            return {}
        wynik: dict[str, Any] = {"host": self.pg_host, "port": self.pg_port, "database": self.pg_database}
        if self.pg_user:
            wynik["user"] = self.pg_user
        if self.pg_password:
            wynik["password"] = self.pg_password
        return wynik

    @property
    def baza_skonfigurowana(self) -> bool:
        return bool(self.pg_dsn or self.pg_host)


# pole -> (nazwa zmiennej bez przedrostka, konwerter)
_KONWERTERY: dict[str, Callable[[Any], Any]] = {}
for _pole in fields(Config):
    _typ = _pole.type
    if _typ in ("int", int):
        _KONWERTERY[_pole.name] = int
    elif _typ in ("float", float):
        _KONWERTERY[_pole.name] = float
    elif _typ in ("bool", bool):
        _KONWERTERY[_pole.name] = _bool
    elif _typ in ("list[str]",):
        _KONWERTERY[_pole.name] = _lista_json
    else:
        _KONWERTERY[_pole.name] = str


def wczytaj_plik_env(sciezka: str | Path) -> dict[str, str]:
    """Czyta plik w formacie systemd EnvironmentFile (KLUCZ=WARTOŚĆ, komentarze #, opcjonalne cudzysłowy)."""
    wynik: dict[str, str] = {}
    for wiersz in Path(sciezka).read_text(encoding="utf-8").splitlines():
        wiersz = wiersz.strip()
        if not wiersz or wiersz.startswith("#") or "=" not in wiersz:
            continue
        klucz, _, wartosc = wiersz.partition("=")
        wartosc = wartosc.strip()
        if len(wartosc) >= 2 and wartosc[0] == wartosc[-1] and wartosc[0] in "\"'":
            wartosc = wartosc[1:-1]
        wynik[klucz.strip()] = wartosc
    return wynik


def wczytaj_konfiguracje(env: Mapping[str, str] | None = None) -> Config:
    """Buduje konfigurację z JSON, pliku environment.env i zmiennych DANACO_TOO_<POLE>."""
    env = os.environ if env is None else env
    wartosci: dict[str, Any] = {}

    sciezka = env.get("DANACO_TOO_CONFIG")
    if sciezka:
        wartosci.update(json.loads(Path(sciezka).read_text(encoding="utf-8")))

    zrodlo: dict[str, str] = {}
    plik_env = env.get("DANACO_TOO_ENV_FILE")
    if plik_env:
        zrodlo.update(wczytaj_plik_env(plik_env))
    zrodlo.update({k: v for k, v in env.items() if k.startswith("DANACO_TOO_")})

    for pole in _KONWERTERY:
        nazwa = f"DANACO_TOO_{pole.upper()}"
        if nazwa in zrodlo:
            wartosci[pole] = zrodlo[nazwa]

    dane: dict[str, Any] = {}
    for pole, konwerter in _KONWERTERY.items():
        if pole in wartosci:
            dane[pole] = konwerter(wartosci[pole])
    if "log_level" in dane:
        dane["log_level"] = str(dane["log_level"]).upper()
    konfiguracja = Config(**dane)
    _sprawdz(konfiguracja)
    return konfiguracja


def _sprawdz(konfiguracja: Config) -> None:
    if not 0 <= konfiguracja.default_autonomy <= 3:
        raise ValueError("default_autonomy musi mieścić się w zakresie 0–3")
    if not 8 <= konfiguracja.vector_dim <= 2000:
        raise ValueError("vector_dim musi mieścić się w zakresie 8–2000 (limit indeksu HNSW)")
    if konfiguracja.embedder not in {"none", "hash", "http"}:
        raise ValueError("embedder: none | hash | http")
    if konfiguracja.model_mode not in {"off", "cli"}:
        raise ValueError("model_mode: off | cli")
    if konfiguracja.speech_mode not in {"off", "google"}:
        raise ValueError("speech_mode: off | google")
    if konfiguracja.agents_mode not in {"off", "background"}:
        raise ValueError("agents_mode: off | background")
    if not 1 <= konfiguracja.model_rotation_max_attempts <= 10:
        raise ValueError("model_rotation_max_attempts musi mieścić się w zakresie 1–10")
    if konfiguracja.nonce_ttl_s < 2 * konfiguracja.signature_window_s:
        raise ValueError("nonce_ttl_s musi wynosić co najmniej dwukrotność signature_window_s")
