# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/config.py
# Responsibility:   Reads the process environment once, validates the options of the core and the worker and exposes them as Config.
# Dependencies:     none
# Author:           Danaco Official
# Version:          2.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Konfiguracja rdzenia i workera: jedyny moduł czytający środowisko procesu.

Kolejność (późniejsze nadpisuje wcześniejsze): wartości domyślne, potem plik JSON (DANACO_TOO_CONFIG), potem
plik środowiska (DANACO_TOO_ENV_FILE, DANACO_TOO_MAIL_ENV_FILE; wiersze KLUCZ=WARTOŚĆ), potem zmienne środowiska procesu.
Każda opcja ma jawny wpis w OPTIONS (pole, zmienna DANACO_TOO_<NAZWA>, opis); typ i wartość domyślna wynikają z pola Config.
Zmienna spoza listy OPTIONS jest zgłaszana w Config.unknown_variables. Zła wartość kończy start błędem ConfigError z nazwą zmiennej
(wartość nigdy nie trafia do komunikatu). Zmienne systemowe (PATH, HOME, USER, LANG, LC_ALL, TMPDIR) czyta wyłącznie system_environment().
Opis wszystkich zmiennych: .env.example; wartości sekretów nie są nigdzie wypisywane (repr ukrywa hasła).
"""

from __future__ import annotations

import json
import os
import re
from collections.abc import Mapping
from dataclasses import dataclass, field, fields
from pathlib import Path
from typing import Any

PREFIX = "DANACO_TOO_"
SYSTEM_VARIABLES = ("PATH", "HOME", "USER", "LANG", "LC_ALL", "TMPDIR")
CACHE_SYSTEM = "/danaco-nexus/danaco-cache/system"
LOG_LEVELS = ("DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL")
MAILBOX_USER = re.compile(r"^DANACO_TOO_MAIL_USER_([A-Z0-9_]+)$")
MAILBOX_PASSWORD = re.compile(r"^DANACO_TOO_MAIL_PASSWORD_([A-Z0-9_]+)$")


class ConfigError(ValueError):
    """Błąd konfiguracji: komunikat wskazuje zmienną i oczekiwany kształt, nigdy wartość."""


def _repository_root() -> Path | None:
    candidate = Path(__file__).resolve().parents[4]
    return candidate if (candidate / "databases" / "migrations").is_dir() else None


def _default_migrations() -> str:
    root = _repository_root()
    return str(root / "databases" / "migrations") if root else ""


@dataclass(frozen=True)
class Config:
    # Źródła.
    config: str = ""
    env_file: str = ""
    mail_env_file: str = ""
    sha: str = ""
    # Sekcja obejmuje serwer HTTP.
    host: str = "127.0.0.1"
    port: int = 18481
    log_level: str = "INFO"
    ws_ping_interval_s: float = 10.0  # Heartbeat protokołu WebSocket wynika z decyzji „Kanał: WebSocket + SSE/HTTP”: ping co 10 s, zamknięcie po dwóch nieodebranych.
    ws_ping_timeout_s: float = 20.0
    fallback_path: str = "/usr/bin:/bin"
    # Sekcja obejmuje PostgreSQL (gniazdo w katalogu projektu, bez TCP; rola jest mapowana przez pg_ident).
    pg_dsn: str = field(default="", repr=False)
    pg_host: str = ""
    pg_port: int = 5432
    pg_user: str = ""
    pg_database: str = "too"
    pg_password: str = field(default="", repr=False)
    pg_pool_max: int = 10
    worker_pool_max: int = 4
    retention_pool_max: int = 2
    db_command_timeout_s: float = 30.0
    migrations_dir: str = field(default_factory=_default_migrations)
    data_dir: str = ""
    # Sekcja obejmuje pamięć i osadzenia (decyzja o osadzeniach: osadzenia są liczone lokalnie).
    vector_dim: int = 1024
    embedder: str = "none"  # None | hash | http.
    embedding_url: str = ""
    embedding_model: str = "bge-m3"
    embedding_timeout_s: float = 30.0
    memory_max_distance: float = 0.6
    # Autonomia.
    default_autonomy: int = 1
    decisions_dir: str = f"{CACHE_SYSTEM}/work-decisions"
    orders_dir: str = f"{CACHE_SYSTEM}/work-orders"
    audit_digest_dir: str = ""
    sync_interval_s: float = 5.0
    # Sekcja obejmuje uwierzytelnienie urządzeń (decyzja „Uwierzytelnienie urządzeń”).
    signature_window_s: int = 120
    nonce_ttl_s: int = 300
    pairing_ttl_s: int = 600
    pairing_failures_per_10min: int = 10
    authentication_failures_per_min: int = 30
    # Sekcja obejmuje kanał zdarzeń (decyzja „Kanał: WebSocket + SSE/HTTP”).
    heartbeat_s: float = 10.0
    reauth_interval_s: float = 900.0
    reauth_timeout_s: float = 30.0
    subscriber_queue_limit: int = 256
    event_buffer: int = 2000
    revocation_retry_interval_s: float = 5.0
    # Sekcja obejmuje bramę modelu, wariant B (decyzja „Ścieżka dostępu do modelu”).
    model_mode: str = "off"  # Off | cli.
    model_command: list[str] = field(default_factory=list)  # Gdy puste: danaco-code-cli command <miejsce>.
    model_place: str = "danaco-too/voice"
    model_label: str = "voice"
    model_timeout_s: float = 120.0
    model_resolve_timeout_s: float = 30.0
    code_cli_program: str = "danaco-code-cli"
    gate_file: str = "/danaco-nexus/danaco-services/danaco-api-gateway/config/brama.json"
    # Rotacja kont modelu (model_accounts.py) korzysta z kolejki z pliku stanu programu danaco-model-accounts (bez sekretów).
    model_rotation: bool = True
    model_rotation_max_attempts: int = 3
    model_accounts_state_file: str = f"{CACHE_SYSTEM}/model-accounts/state.json"
    model_accounts_rules_file: str = "/etc/danaco/model-accounts/rules.json"
    model_accounts_threshold: float = 0.9
    model_accounts_max_state_age_s: int = 900
    memory_capture_turns: bool = True  # Po zakończonej turze rozmowy rdzeń zapisuje krótkotrwały wpis pamięci (z osadzeniem).
    # Sekcja obejmuje głos (decyzja „Głos: STT/TTS Google Cloud przez rdzeń”): usługa mowy Google działa przez REST z kluczem API; klucz pochodzi tylko z pliku i nigdy nie trafia do dziennika.
    speech_mode: str = "off"  # Off | google.
    google_speech_key_file: str = "/etc/danaco/secrets/danaco-too/google-speech.json"
    speech_stt_url: str = "https://speech.googleapis.com/v1/speech:recognize"
    speech_tts_url: str = "https://texttospeech.googleapis.com/v1/text:synthesize"
    stt_language: str = "pl-PL"
    tts_voice: str = ""  # Pusta wartość oznacza domyślny głos języka; na przykład pl-PL-Wavenet-E.
    speech_timeout_s: float = 30.0
    speech_max_audio_bytes: int = 10_000_000
    # Magazyn poświadczeń dostępów („Dostępy”) trzyma klucz AES-GCM tylko w pliku (0640 root:danaco-too), nigdy w bazie ani w dzienniku.
    credentials_key_file: str = "/etc/danaco/secrets/danaco-too/credentials.key"
    credentials_key_owner: str = "root"
    credentials_key_group: str = "danaco-too"
    ssh_program: str = "ssh"
    credential_check_timeout_s: float = 20.0
    credential_confirmation_window_s: int = 120
    broker_timeout_s: float = 30.0
    # Sekcja obejmuje wykonawcę poleceń na serwerach i komputerze.
    executor_timeout_s: float = 120.0
    executor_unlock_timeout_s: float = 60.0
    executor_ssh_connect_timeout_s: int = 10
    executor_args_limit: int = 50
    executor_argument_limit: int = 2000
    tools_timeout_s: float = 60.0
    # Sekcja obejmuje agentów w tle.
    agents_mode: str = "off"  # Off | background.
    agents_module_dir: str = "/danaco-nexus/danaco-config/danaco-mcp-programs-config"
    agents_session: str = "danaco-too"
    agent_limit_per_session: int = 8
    # Sekcja obejmuje workera i kolejkę zadań.
    worker_poll_s: float = 5.0
    worker_stop_time_s: float = 30.0
    worker_pool_close_timeout_s: float = 15.0
    queue_retry_delay_s: int = 30
    queue_reclaim_timeout_s: int = 600
    queue_max_attempts: int = 5
    version_git_timeout_s: float = 3.0
    # Retencja (dni); decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkt „Retencja konfigurowalna”: jest konfigurowalna dla każdej klasy danych, domyślnie 30 dni. Ręczne usuwanie jest zawsze
    # dostępne. Dziennik audytowy ma osobną, nienaruszalną ścieżkę.
    retention_assistant_conversation_days: int = 30
    retention_third_party_content_days: int = 30
    retention_transcript_days: int = 30
    retention_short_term_memory_days: int = 30
    retention_memory_deleted_days: int = 30
    retention_jobs_days: int = 30
    retention_long_term_review_days: int = 30
    # Sekcja obejmuje integracje poczty i kalendarza.
    jmap_url: str = "http://127.0.0.1:2580"
    mail_mailboxes: list[str] = field(default_factory=lambda: ["dnaharnowicz", "dnaharnowicz-com", "dnaharnowicz-nah"])  # Decyzja 6.
    mail_password: str = field(default="", repr=False)
    mail_fetch_limit: int = 50
    caldav_url: str = ""
    caldav_user: str = ""
    caldav_password: str = field(default="", repr=False)
    min_confidence: float = 0.7
    own_domains: list[str] = field(default_factory=lambda: ["danaco-group.pl", "danaco.pl"])
    known_senders: list[str] = field(default_factory=list)
    integrations_sync_interval_s: float = 300.0
    working_hours: list[int] = field(default_factory=lambda: [9, 17])
    relay_interval_s: float = 2.0
    # Wartości pochodne (nie są opcjami): konta skrzynek z rodziny zmiennych DANACO_TOO_MAIL_USER_<NAZWA> i _PASSWORD_<NAZWA>.
    mailbox_users: dict[str, str] = field(default_factory=dict)
    mailbox_passwords: dict[str, str] = field(default_factory=dict, repr=False)
    unknown_variables: tuple[str, ...] = ()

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


@dataclass(frozen=True)
class Option:
    """Klasa opisuje opcję jawnie: pole Config, zmienną środowiska i opis do .env.example."""

    name: str
    variable: str
    description: str


OPTIONS: tuple[Option, ...] = (
    Option("config", "DANACO_TOO_CONFIG", "plik JSON z wartościami opcji (klucze to nazwy pól); pusty = brak"),
    Option("env_file", "DANACO_TOO_ENV_FILE", "plik środowiska w formacie systemd EnvironmentFile (environment.env); pusty = brak"),
    Option("mail_env_file", "DANACO_TOO_MAIL_ENV_FILE", "plik środowiska z hasłami skrzynek (mail.env); pusty = brak"),
    Option("sha", "DANACO_TOO_SHA", "skrót commita wydania; pusty = odczyt z git rev-parse, a przy braku „unknown”"),
    Option("host", "DANACO_TOO_HOST", "adres nasłuchu rdzenia"),
    Option("port", "DANACO_TOO_PORT", "port nasłuchu rdzenia (1–65535)"),
    Option("log_level", "DANACO_TOO_LOG_LEVEL", "poziom dziennika technicznego (DEBUG, INFO, WARNING, ERROR, CRITICAL)"),
    Option("ws_ping_interval_s", "DANACO_TOO_WS_PING_INTERVAL_S", "okres ping protokołu WebSocket w sekundach"),
    Option("ws_ping_timeout_s", "DANACO_TOO_WS_PING_TIMEOUT_S", "czas oczekiwania na odpowiedź ping w sekundach"),
    Option("fallback_path", "DANACO_TOO_FALLBACK_PATH", "wartość PATH podprocesów, gdy proces jej nie ma"),
    Option("pg_dsn", "DANACO_TOO_PG_DSN", "pełny adres połączenia PostgreSQL (zastępuje pozostałe opcje pg_*)"),
    Option("pg_host", "DANACO_TOO_PG_HOST", "katalog gniazda uniksowego albo host PostgreSQL; pusty = baza nieskonfigurowana"),
    Option("pg_port", "DANACO_TOO_PG_PORT", "port PostgreSQL"),
    Option("pg_user", "DANACO_TOO_PG_USER", "rola PostgreSQL; pusta = rola procesu"),
    Option("pg_database", "DANACO_TOO_PG_DATABASE", "nazwa bazy"),
    Option("pg_password", "DANACO_TOO_PG_PASSWORD", "hasło bazy (sekret; tylko z pliku o prawach 0600)"),
    Option("pg_pool_max", "DANACO_TOO_PG_POOL_MAX", "największa liczba połączeń puli rdzenia"),
    Option("worker_pool_max", "DANACO_TOO_WORKER_POOL_MAX", "największa liczba połączeń puli workera"),
    Option("retention_pool_max", "DANACO_TOO_RETENTION_POOL_MAX", "największa liczba połączeń puli retencji"),
    Option("db_command_timeout_s", "DANACO_TOO_DB_COMMAND_TIMEOUT_S", "limit czasu polecenia SQL w sekundach"),
    Option("migrations_dir", "DANACO_TOO_MIGRATIONS_DIR", "katalog migracji bazy; pusty = databases/migrations repozytorium"),
    Option("data_dir", "DANACO_TOO_DATA_DIR", "katalog danych procesu (konta programów, pliki stanu)"),
    Option("vector_dim", "DANACO_TOO_VECTOR_DIM", "wymiar wektorów pamięci (8–2000)"),
    Option("embedder", "DANACO_TOO_EMBEDDER", "tryb osadzeń: none | hash | http"),
    Option("embedding_url", "DANACO_TOO_EMBEDDING_URL", "adres usługi osadzeń (tryb http)"),
    Option("embedding_model", "DANACO_TOO_EMBEDDING_MODEL", "nazwa modelu osadzeń wysyłana do usługi"),
    Option("embedding_timeout_s", "DANACO_TOO_EMBEDDING_TIMEOUT_S", "limit czasu zapytania do usługi osadzeń w sekundach"),
    Option("memory_max_distance", "DANACO_TOO_MEMORY_MAX_DISTANCE", "największa odległość wyniku wyszukiwania w pamięci"),
    Option("default_autonomy", "DANACO_TOO_DEFAULT_AUTONOMY", "domyślny poziom autonomii (0–3)"),
    Option("decisions_dir", "DANACO_TOO_DECISIONS_DIR", "katalog eksportów decyzji sesji administracyjnych"),
    Option("orders_dir", "DANACO_TOO_ORDERS_DIR", "katalog zleceń dla sesji administracyjnych"),
    Option("audit_digest_dir", "DANACO_TOO_AUDIT_DIGEST_DIR", "katalog skrótów dziennika audytowego; pusty = wyłączone"),
    Option("sync_interval_s", "DANACO_TOO_SYNC_INTERVAL_S", "okres obserwatora katalogów w sekundach; 0 = wyłączony"),
    Option("signature_window_s", "DANACO_TOO_SIGNATURE_WINDOW_S", "okno ważności podpisu żądania w sekundach"),
    Option("nonce_ttl_s", "DANACO_TOO_NONCE_TTL_S", "czas pamiętania nonce w sekundach (co najmniej dwukrotność okna podpisu)"),
    Option("pairing_ttl_s", "DANACO_TOO_PAIRING_TTL_S", "czas ważności kodu parowania w sekundach"),
    Option("pairing_failures_per_10min", "DANACO_TOO_PAIRING_FAILURES_PER_10MIN", "dopuszczalna liczba nieudanych parowań w 10 minutach"),
    Option("authentication_failures_per_min", "DANACO_TOO_AUTHENTICATION_FAILURES_PER_MIN", "dopuszczalna liczba nieudanych podpisów jednego urządzenia na minutę"),
    Option("heartbeat_s", "DANACO_TOO_HEARTBEAT_S", "okres sygnału kanału zdarzeń w sekundach"),
    Option("reauth_interval_s", "DANACO_TOO_REAUTH_INTERVAL_S", "okres ponownego uwierzytelnienia kanału w sekundach"),
    Option("reauth_timeout_s", "DANACO_TOO_REAUTH_TIMEOUT_S", "czas na ponowne uwierzytelnienie kanału w sekundach"),
    Option("subscriber_queue_limit", "DANACO_TOO_SUBSCRIBER_QUEUE_LIMIT", "rozmiar kolejki jednego subskrybenta kanału zdarzeń"),
    Option("event_buffer", "DANACO_TOO_EVENT_BUFFER", "liczba zdarzeń w buforze wznowienia kanału"),
    Option("revocation_retry_interval_s", "DANACO_TOO_REVOCATION_RETRY_INTERVAL_S", "okres ponawiania rozsyłania unieważnień w sekundach"),
    Option("model_mode", "DANACO_TOO_MODEL_MODE", "tryb bramy modelu: off | cli"),
    Option("model_command", "DANACO_TOO_MODEL_COMMAND", "polecenie modelu jako lista JSON; pusta = danaco-code-cli command <miejsce>"),
    Option("model_place", "DANACO_TOO_MODEL_PLACE", "miejsce modelu w danaco-code-cli"),
    Option("model_label", "DANACO_TOO_MODEL_LABEL", "etykieta modelu"),
    Option("model_timeout_s", "DANACO_TOO_MODEL_TIMEOUT_S", "limit czasu odpowiedzi modelu w sekundach"),
    Option("model_resolve_timeout_s", "DANACO_TOO_MODEL_RESOLVE_TIMEOUT_S", "limit czasu rozwiązania polecenia miejsca modelu w sekundach"),
    Option("code_cli_program", "DANACO_TOO_CODE_CLI_PROGRAM", "nazwa albo ścieżka programu danaco-code-cli"),
    Option("gate_file", "DANACO_TOO_GATE_FILE", "plik konfiguracji bramy API Code CLI"),
    Option("model_rotation", "DANACO_TOO_MODEL_ROTATION", "rotacja kont modelu (true | false)"),
    Option("model_rotation_max_attempts", "DANACO_TOO_MODEL_ROTATION_MAX_ATTEMPTS", "największa liczba prób przy rotacji kont (1–10)"),
    Option("model_accounts_state_file", "DANACO_TOO_MODEL_ACCOUNTS_STATE_FILE", "plik stanu programu danaco-model-accounts"),
    Option("model_accounts_rules_file", "DANACO_TOO_MODEL_ACCOUNTS_RULES_FILE", "plik reguł programu danaco-model-accounts"),
    Option("model_accounts_threshold", "DANACO_TOO_MODEL_ACCOUNTS_THRESHOLD", "próg wykorzystania konta, po którym następuje rotacja (0–1)"),
    Option("model_accounts_max_state_age_s", "DANACO_TOO_MODEL_ACCOUNTS_MAX_STATE_AGE_S", "najdłuższy wiek pliku stanu kont w sekundach"),
    Option("memory_capture_turns", "DANACO_TOO_MEMORY_CAPTURE_TURNS", "zapis krótkotrwałej pamięci po turze rozmowy (true | false)"),
    Option("speech_mode", "DANACO_TOO_SPEECH_MODE", "tryb głosu: off | google"),
    Option("google_speech_key_file", "DANACO_TOO_GOOGLE_SPEECH_KEY_FILE", "plik klucza usługi mowy Google"),
    Option("speech_stt_url", "DANACO_TOO_SPEECH_STT_URL", "adres usługi rozpoznawania mowy"),
    Option("speech_tts_url", "DANACO_TOO_SPEECH_TTS_URL", "adres usługi syntezy mowy"),
    Option("stt_language", "DANACO_TOO_STT_LANGUAGE", "język rozpoznawania mowy"),
    Option("tts_voice", "DANACO_TOO_TTS_VOICE", "głos syntezy; pusty = domyślny głos języka"),
    Option("speech_timeout_s", "DANACO_TOO_SPEECH_TIMEOUT_S", "limit czasu zapytania do usługi mowy w sekundach"),
    Option("speech_max_audio_bytes", "DANACO_TOO_SPEECH_MAX_AUDIO_BYTES", "największy rozmiar nagrania w bajtach"),
    Option("credentials_key_file", "DANACO_TOO_CREDENTIALS_KEY_FILE", "plik klucza sejfu dostępów (AES-GCM)"),
    Option("credentials_key_owner", "DANACO_TOO_CREDENTIALS_KEY_OWNER", "właściciel pliku klucza sejfu ustawiany poleceniem init-credentials-key"),
    Option("credentials_key_group", "DANACO_TOO_CREDENTIALS_KEY_GROUP", "grupa pliku klucza sejfu ustawiana poleceniem init-credentials-key"),
    Option("ssh_program", "DANACO_TOO_SSH_PROGRAM", "nazwa albo ścieżka programu ssh"),
    Option("credential_check_timeout_s", "DANACO_TOO_CREDENTIAL_CHECK_TIMEOUT_S", "limit czasu sprawdzenia dostępu w sekundach"),
    Option("credential_confirmation_window_s", "DANACO_TOO_CREDENTIAL_CONFIRMATION_WINDOW_S", "czas ważności potwierdzenia użycia dostępu w sekundach"),
    Option("broker_timeout_s", "DANACO_TOO_BROKER_TIMEOUT_S", "limit czasu polecenia z podniesionymi uprawnieniami w sekundach"),
    Option("executor_timeout_s", "DANACO_TOO_EXECUTOR_TIMEOUT_S", "limit czasu polecenia na serwerze albo komputerze w sekundach"),
    Option("executor_unlock_timeout_s", "DANACO_TOO_EXECUTOR_UNLOCK_TIMEOUT_S", "limit czasu odblokowania sesji w sekundach"),
    Option("executor_ssh_connect_timeout_s", "DANACO_TOO_EXECUTOR_SSH_CONNECT_TIMEOUT_S", "limit czasu połączenia SSH w sekundach"),
    Option("executor_args_limit", "DANACO_TOO_EXECUTOR_ARGS_LIMIT", "największa liczba argumentów polecenia"),
    Option("executor_argument_limit", "DANACO_TOO_EXECUTOR_ARGUMENT_LIMIT", "największa długość argumentu polecenia"),
    Option("tools_timeout_s", "DANACO_TOO_TOOLS_TIMEOUT_S", "limit czasu wywołania narzędzia modelu w sekundach"),
    Option("agents_mode", "DANACO_TOO_AGENTS_MODE", "tryb agentów w tle: off | background"),
    Option("agents_module_dir", "DANACO_TOO_AGENTS_MODULE_DIR", "katalog modułu programów agentów"),
    Option("agents_session", "DANACO_TOO_AGENTS_SESSION", "nazwa sesji agentów"),
    Option("agent_limit_per_session", "DANACO_TOO_AGENT_LIMIT_PER_SESSION", "największa liczba agentów w jednej sesji"),
    Option("worker_poll_s", "DANACO_TOO_WORKER_POLL_S", "okres odpytywania kolejki w sekundach"),
    Option("worker_stop_time_s", "DANACO_TOO_WORKER_STOP_TIME_S", "czas oczekiwania na bieżące zadanie po sygnale zatrzymania w sekundach"),
    Option("worker_pool_close_timeout_s", "DANACO_TOO_WORKER_POOL_CLOSE_TIMEOUT_S", "limit czasu zamknięcia puli przy zatrzymaniu w sekundach"),
    Option("queue_retry_delay_s", "DANACO_TOO_QUEUE_RETRY_DELAY_S", "podstawowe opóźnienie ponowienia zadania w sekundach"),
    Option("queue_reclaim_timeout_s", "DANACO_TOO_QUEUE_RECLAIM_TIMEOUT_S", "czas bez odświeżenia dzierżawy, po którym zadanie wraca do kolejki, w sekundach"),
    Option("queue_max_attempts", "DANACO_TOO_QUEUE_MAX_ATTEMPTS", "domyślna liczba prób zadania"),
    Option("version_git_timeout_s", "DANACO_TOO_VERSION_GIT_TIMEOUT_S", "limit czasu odczytu commita z git w sekundach"),
    Option("retention_assistant_conversation_days", "DANACO_TOO_RETENTION_ASSISTANT_CONVERSATION_DAYS", "retencja rozmów z asystentem w dniach"),
    Option("retention_third_party_content_days", "DANACO_TOO_RETENTION_THIRD_PARTY_CONTENT_DAYS", "retencja treści osób trzecich w dniach"),
    Option("retention_transcript_days", "DANACO_TOO_RETENTION_TRANSCRIPT_DAYS", "retencja transkrypcji w dniach"),
    Option("retention_short_term_memory_days", "DANACO_TOO_RETENTION_SHORT_TERM_MEMORY_DAYS", "retencja pamięci krótkotrwałej w dniach"),
    Option("retention_memory_deleted_days", "DANACO_TOO_RETENTION_MEMORY_DELETED_DAYS", "retencja usuniętych wpisów pamięci w dniach"),
    Option("retention_jobs_days", "DANACO_TOO_RETENTION_JOBS_DAYS", "retencja zadań w dniach"),
    Option("retention_long_term_review_days", "DANACO_TOO_RETENTION_LONG_TERM_REVIEW_DAYS", "okres przeglądu pamięci długotrwałej w dniach"),
    Option("jmap_url", "DANACO_TOO_JMAP_URL", "adres serwera JMAP"),
    Option("mail_mailboxes", "DANACO_TOO_MAIL_MAILBOXES", "nazwy skrzynek jako lista JSON"),
    Option("mail_password", "DANACO_TOO_MAIL_PASSWORD", "wspólne hasło aplikacji skrzynek (sekret)"),
    Option("mail_fetch_limit", "DANACO_TOO_MAIL_FETCH_LIMIT", "największa liczba wiadomości pobieranych jednym zapytaniem"),
    Option("caldav_url", "DANACO_TOO_CALDAV_URL", "adres serwera CalDAV; pusty = kalendarz wyłączony"),
    Option("caldav_user", "DANACO_TOO_CALDAV_USER", "konto CalDAV"),
    Option("caldav_password", "DANACO_TOO_CALDAV_PASSWORD", "hasło CalDAV (sekret)"),
    Option("min_confidence", "DANACO_TOO_MIN_CONFIDENCE", "najmniejsza pewność klasyfikacji (0–1)"),
    Option("own_domains", "DANACO_TOO_OWN_DOMAINS", "domeny własne jako lista JSON"),
    Option("known_senders", "DANACO_TOO_KNOWN_SENDERS", "znani nadawcy jako lista JSON"),
    Option("integrations_sync_interval_s", "DANACO_TOO_INTEGRATIONS_SYNC_INTERVAL_S", "okres synchronizacji poczty i kalendarza w sekundach"),
    Option("working_hours", "DANACO_TOO_WORKING_HOURS", "godziny pracy jako lista JSON [początek, koniec]"),
    Option("relay_interval_s", "DANACO_TOO_RELAY_INTERVAL_S", "okres przekazywania zdarzeń integracji w sekundach"),
)

# Opcje wymagane przez składnik (jedna z opcji z krotki wystarcza): worker bez bazy nie ma co robić.
REQUIRED_OPTIONS: dict[str, tuple[tuple[str, ...], ...]] = {"core": (), "worker": (("pg_host", "pg_dsn"),)}

SECRET_OPTIONS = frozenset({"pg_dsn", "pg_password", "mail_password", "caldav_password"})
OPTIONS_BY_VARIABLE = {option.variable: option for option in OPTIONS}
OPTIONS_BY_NAME = {option.name: option for option in OPTIONS}
DEFAULTS = Config()


def _json_list(value: Any, item: type) -> list[Any]:
    if isinstance(value, str):
        value = json.loads(value)
    if not isinstance(value, list) or not all(type(x) is item for x in value):
        raise ValueError("lista")
    return list(value)


def _bool(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    text = str(value).strip().lower()
    if text in {"1", "true", "tak", "yes", "on"}:
        return True
    if text in {"0", "false", "nie", "no", "off"}:
        return False
    raise ValueError("wartość logiczna")


def _convert(kind: str, value: Any) -> Any:
    if kind == "int":
        if isinstance(value, bool) or (isinstance(value, float) and not value.is_integer()):
            raise ValueError("liczba całkowita")
        return int(value)
    if kind == "float":
        return float(value)
    if kind == "bool":
        return _bool(value)
    if kind == "list[str]":
        return _json_list(value, str)
    if kind == "list[int]":
        return _json_list(value, int)
    return str(value)


_KINDS = {f.name: str(f.type) for f in fields(Config)}
_EXPECTED = {"int": "liczba całkowita", "float": "liczba", "bool": "true albo false", "list[str]": "lista tekstów JSON",
             "list[int]": "lista liczb całkowitych JSON", "str": "tekst"}  # fmt: skip


def system_environment(names: tuple[str, ...] = SYSTEM_VARIABLES) -> dict[str, str]:
    """Zmienne systemowe procesu przekazywane podprocesom (PATH, HOME, USER, LANG, LC_ALL, TMPDIR); brakujące są pomijane."""
    return {name: os.environ[name] for name in names if name in os.environ}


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


def process_environment() -> dict[str, str]:
    """Zmienne DANACO_TOO_* procesu: jawna lista opcji (test sprawdza zgodność z OPTIONS) i rodzina zmiennych skrzynek."""
    found = {
        "DANACO_TOO_CONFIG": os.environ.get("DANACO_TOO_CONFIG"),
        "DANACO_TOO_ENV_FILE": os.environ.get("DANACO_TOO_ENV_FILE"),
        "DANACO_TOO_MAIL_ENV_FILE": os.environ.get("DANACO_TOO_MAIL_ENV_FILE"),
        "DANACO_TOO_SHA": os.environ.get("DANACO_TOO_SHA"),
        "DANACO_TOO_HOST": os.environ.get("DANACO_TOO_HOST"),
        "DANACO_TOO_PORT": os.environ.get("DANACO_TOO_PORT"),
        "DANACO_TOO_LOG_LEVEL": os.environ.get("DANACO_TOO_LOG_LEVEL"),
        "DANACO_TOO_WS_PING_INTERVAL_S": os.environ.get("DANACO_TOO_WS_PING_INTERVAL_S"),
        "DANACO_TOO_WS_PING_TIMEOUT_S": os.environ.get("DANACO_TOO_WS_PING_TIMEOUT_S"),
        "DANACO_TOO_FALLBACK_PATH": os.environ.get("DANACO_TOO_FALLBACK_PATH"),
        "DANACO_TOO_PG_DSN": os.environ.get("DANACO_TOO_PG_DSN"),
        "DANACO_TOO_PG_HOST": os.environ.get("DANACO_TOO_PG_HOST"),
        "DANACO_TOO_PG_PORT": os.environ.get("DANACO_TOO_PG_PORT"),
        "DANACO_TOO_PG_USER": os.environ.get("DANACO_TOO_PG_USER"),
        "DANACO_TOO_PG_DATABASE": os.environ.get("DANACO_TOO_PG_DATABASE"),
        "DANACO_TOO_PG_PASSWORD": os.environ.get("DANACO_TOO_PG_PASSWORD"),
        "DANACO_TOO_PG_POOL_MAX": os.environ.get("DANACO_TOO_PG_POOL_MAX"),
        "DANACO_TOO_WORKER_POOL_MAX": os.environ.get("DANACO_TOO_WORKER_POOL_MAX"),
        "DANACO_TOO_RETENTION_POOL_MAX": os.environ.get("DANACO_TOO_RETENTION_POOL_MAX"),
        "DANACO_TOO_DB_COMMAND_TIMEOUT_S": os.environ.get("DANACO_TOO_DB_COMMAND_TIMEOUT_S"),
        "DANACO_TOO_MIGRATIONS_DIR": os.environ.get("DANACO_TOO_MIGRATIONS_DIR"),
        "DANACO_TOO_DATA_DIR": os.environ.get("DANACO_TOO_DATA_DIR"),
        "DANACO_TOO_VECTOR_DIM": os.environ.get("DANACO_TOO_VECTOR_DIM"),
        "DANACO_TOO_EMBEDDER": os.environ.get("DANACO_TOO_EMBEDDER"),
        "DANACO_TOO_EMBEDDING_URL": os.environ.get("DANACO_TOO_EMBEDDING_URL"),
        "DANACO_TOO_EMBEDDING_MODEL": os.environ.get("DANACO_TOO_EMBEDDING_MODEL"),
        "DANACO_TOO_EMBEDDING_TIMEOUT_S": os.environ.get("DANACO_TOO_EMBEDDING_TIMEOUT_S"),
        "DANACO_TOO_MEMORY_MAX_DISTANCE": os.environ.get("DANACO_TOO_MEMORY_MAX_DISTANCE"),
        "DANACO_TOO_DEFAULT_AUTONOMY": os.environ.get("DANACO_TOO_DEFAULT_AUTONOMY"),
        "DANACO_TOO_DECISIONS_DIR": os.environ.get("DANACO_TOO_DECISIONS_DIR"),
        "DANACO_TOO_ORDERS_DIR": os.environ.get("DANACO_TOO_ORDERS_DIR"),
        "DANACO_TOO_AUDIT_DIGEST_DIR": os.environ.get("DANACO_TOO_AUDIT_DIGEST_DIR"),
        "DANACO_TOO_SYNC_INTERVAL_S": os.environ.get("DANACO_TOO_SYNC_INTERVAL_S"),
        "DANACO_TOO_SIGNATURE_WINDOW_S": os.environ.get("DANACO_TOO_SIGNATURE_WINDOW_S"),
        "DANACO_TOO_NONCE_TTL_S": os.environ.get("DANACO_TOO_NONCE_TTL_S"),
        "DANACO_TOO_PAIRING_TTL_S": os.environ.get("DANACO_TOO_PAIRING_TTL_S"),
        "DANACO_TOO_PAIRING_FAILURES_PER_10MIN": os.environ.get("DANACO_TOO_PAIRING_FAILURES_PER_10MIN"),
        "DANACO_TOO_AUTHENTICATION_FAILURES_PER_MIN": os.environ.get("DANACO_TOO_AUTHENTICATION_FAILURES_PER_MIN"),
        "DANACO_TOO_HEARTBEAT_S": os.environ.get("DANACO_TOO_HEARTBEAT_S"),
        "DANACO_TOO_REAUTH_INTERVAL_S": os.environ.get("DANACO_TOO_REAUTH_INTERVAL_S"),
        "DANACO_TOO_REAUTH_TIMEOUT_S": os.environ.get("DANACO_TOO_REAUTH_TIMEOUT_S"),
        "DANACO_TOO_SUBSCRIBER_QUEUE_LIMIT": os.environ.get("DANACO_TOO_SUBSCRIBER_QUEUE_LIMIT"),
        "DANACO_TOO_EVENT_BUFFER": os.environ.get("DANACO_TOO_EVENT_BUFFER"),
        "DANACO_TOO_REVOCATION_RETRY_INTERVAL_S": os.environ.get("DANACO_TOO_REVOCATION_RETRY_INTERVAL_S"),
        "DANACO_TOO_MODEL_MODE": os.environ.get("DANACO_TOO_MODEL_MODE"),
        "DANACO_TOO_MODEL_COMMAND": os.environ.get("DANACO_TOO_MODEL_COMMAND"),
        "DANACO_TOO_MODEL_PLACE": os.environ.get("DANACO_TOO_MODEL_PLACE"),
        "DANACO_TOO_MODEL_LABEL": os.environ.get("DANACO_TOO_MODEL_LABEL"),
        "DANACO_TOO_MODEL_TIMEOUT_S": os.environ.get("DANACO_TOO_MODEL_TIMEOUT_S"),
        "DANACO_TOO_MODEL_RESOLVE_TIMEOUT_S": os.environ.get("DANACO_TOO_MODEL_RESOLVE_TIMEOUT_S"),
        "DANACO_TOO_CODE_CLI_PROGRAM": os.environ.get("DANACO_TOO_CODE_CLI_PROGRAM"),
        "DANACO_TOO_GATE_FILE": os.environ.get("DANACO_TOO_GATE_FILE"),
        "DANACO_TOO_MODEL_ROTATION": os.environ.get("DANACO_TOO_MODEL_ROTATION"),
        "DANACO_TOO_MODEL_ROTATION_MAX_ATTEMPTS": os.environ.get("DANACO_TOO_MODEL_ROTATION_MAX_ATTEMPTS"),
        "DANACO_TOO_MODEL_ACCOUNTS_STATE_FILE": os.environ.get("DANACO_TOO_MODEL_ACCOUNTS_STATE_FILE"),
        "DANACO_TOO_MODEL_ACCOUNTS_RULES_FILE": os.environ.get("DANACO_TOO_MODEL_ACCOUNTS_RULES_FILE"),
        "DANACO_TOO_MODEL_ACCOUNTS_THRESHOLD": os.environ.get("DANACO_TOO_MODEL_ACCOUNTS_THRESHOLD"),
        "DANACO_TOO_MODEL_ACCOUNTS_MAX_STATE_AGE_S": os.environ.get("DANACO_TOO_MODEL_ACCOUNTS_MAX_STATE_AGE_S"),
        "DANACO_TOO_MEMORY_CAPTURE_TURNS": os.environ.get("DANACO_TOO_MEMORY_CAPTURE_TURNS"),
        "DANACO_TOO_SPEECH_MODE": os.environ.get("DANACO_TOO_SPEECH_MODE"),
        "DANACO_TOO_GOOGLE_SPEECH_KEY_FILE": os.environ.get("DANACO_TOO_GOOGLE_SPEECH_KEY_FILE"),
        "DANACO_TOO_SPEECH_STT_URL": os.environ.get("DANACO_TOO_SPEECH_STT_URL"),
        "DANACO_TOO_SPEECH_TTS_URL": os.environ.get("DANACO_TOO_SPEECH_TTS_URL"),
        "DANACO_TOO_STT_LANGUAGE": os.environ.get("DANACO_TOO_STT_LANGUAGE"),
        "DANACO_TOO_TTS_VOICE": os.environ.get("DANACO_TOO_TTS_VOICE"),
        "DANACO_TOO_SPEECH_TIMEOUT_S": os.environ.get("DANACO_TOO_SPEECH_TIMEOUT_S"),
        "DANACO_TOO_SPEECH_MAX_AUDIO_BYTES": os.environ.get("DANACO_TOO_SPEECH_MAX_AUDIO_BYTES"),
        "DANACO_TOO_CREDENTIALS_KEY_FILE": os.environ.get("DANACO_TOO_CREDENTIALS_KEY_FILE"),
        "DANACO_TOO_CREDENTIALS_KEY_OWNER": os.environ.get("DANACO_TOO_CREDENTIALS_KEY_OWNER"),
        "DANACO_TOO_CREDENTIALS_KEY_GROUP": os.environ.get("DANACO_TOO_CREDENTIALS_KEY_GROUP"),
        "DANACO_TOO_SSH_PROGRAM": os.environ.get("DANACO_TOO_SSH_PROGRAM"),
        "DANACO_TOO_CREDENTIAL_CHECK_TIMEOUT_S": os.environ.get("DANACO_TOO_CREDENTIAL_CHECK_TIMEOUT_S"),
        "DANACO_TOO_CREDENTIAL_CONFIRMATION_WINDOW_S": os.environ.get("DANACO_TOO_CREDENTIAL_CONFIRMATION_WINDOW_S"),
        "DANACO_TOO_BROKER_TIMEOUT_S": os.environ.get("DANACO_TOO_BROKER_TIMEOUT_S"),
        "DANACO_TOO_EXECUTOR_TIMEOUT_S": os.environ.get("DANACO_TOO_EXECUTOR_TIMEOUT_S"),
        "DANACO_TOO_EXECUTOR_UNLOCK_TIMEOUT_S": os.environ.get("DANACO_TOO_EXECUTOR_UNLOCK_TIMEOUT_S"),
        "DANACO_TOO_EXECUTOR_SSH_CONNECT_TIMEOUT_S": os.environ.get("DANACO_TOO_EXECUTOR_SSH_CONNECT_TIMEOUT_S"),
        "DANACO_TOO_EXECUTOR_ARGS_LIMIT": os.environ.get("DANACO_TOO_EXECUTOR_ARGS_LIMIT"),
        "DANACO_TOO_EXECUTOR_ARGUMENT_LIMIT": os.environ.get("DANACO_TOO_EXECUTOR_ARGUMENT_LIMIT"),
        "DANACO_TOO_TOOLS_TIMEOUT_S": os.environ.get("DANACO_TOO_TOOLS_TIMEOUT_S"),
        "DANACO_TOO_AGENTS_MODE": os.environ.get("DANACO_TOO_AGENTS_MODE"),
        "DANACO_TOO_AGENTS_MODULE_DIR": os.environ.get("DANACO_TOO_AGENTS_MODULE_DIR"),
        "DANACO_TOO_AGENTS_SESSION": os.environ.get("DANACO_TOO_AGENTS_SESSION"),
        "DANACO_TOO_AGENT_LIMIT_PER_SESSION": os.environ.get("DANACO_TOO_AGENT_LIMIT_PER_SESSION"),
        "DANACO_TOO_WORKER_POLL_S": os.environ.get("DANACO_TOO_WORKER_POLL_S"),
        "DANACO_TOO_WORKER_STOP_TIME_S": os.environ.get("DANACO_TOO_WORKER_STOP_TIME_S"),
        "DANACO_TOO_WORKER_POOL_CLOSE_TIMEOUT_S": os.environ.get("DANACO_TOO_WORKER_POOL_CLOSE_TIMEOUT_S"),
        "DANACO_TOO_QUEUE_RETRY_DELAY_S": os.environ.get("DANACO_TOO_QUEUE_RETRY_DELAY_S"),
        "DANACO_TOO_QUEUE_RECLAIM_TIMEOUT_S": os.environ.get("DANACO_TOO_QUEUE_RECLAIM_TIMEOUT_S"),
        "DANACO_TOO_QUEUE_MAX_ATTEMPTS": os.environ.get("DANACO_TOO_QUEUE_MAX_ATTEMPTS"),
        "DANACO_TOO_VERSION_GIT_TIMEOUT_S": os.environ.get("DANACO_TOO_VERSION_GIT_TIMEOUT_S"),
        "DANACO_TOO_RETENTION_ASSISTANT_CONVERSATION_DAYS": os.environ.get("DANACO_TOO_RETENTION_ASSISTANT_CONVERSATION_DAYS"),
        "DANACO_TOO_RETENTION_THIRD_PARTY_CONTENT_DAYS": os.environ.get("DANACO_TOO_RETENTION_THIRD_PARTY_CONTENT_DAYS"),
        "DANACO_TOO_RETENTION_TRANSCRIPT_DAYS": os.environ.get("DANACO_TOO_RETENTION_TRANSCRIPT_DAYS"),
        "DANACO_TOO_RETENTION_SHORT_TERM_MEMORY_DAYS": os.environ.get("DANACO_TOO_RETENTION_SHORT_TERM_MEMORY_DAYS"),
        "DANACO_TOO_RETENTION_MEMORY_DELETED_DAYS": os.environ.get("DANACO_TOO_RETENTION_MEMORY_DELETED_DAYS"),
        "DANACO_TOO_RETENTION_JOBS_DAYS": os.environ.get("DANACO_TOO_RETENTION_JOBS_DAYS"),
        "DANACO_TOO_RETENTION_LONG_TERM_REVIEW_DAYS": os.environ.get("DANACO_TOO_RETENTION_LONG_TERM_REVIEW_DAYS"),
        "DANACO_TOO_JMAP_URL": os.environ.get("DANACO_TOO_JMAP_URL"),
        "DANACO_TOO_MAIL_MAILBOXES": os.environ.get("DANACO_TOO_MAIL_MAILBOXES"),
        "DANACO_TOO_MAIL_PASSWORD": os.environ.get("DANACO_TOO_MAIL_PASSWORD"),
        "DANACO_TOO_MAIL_FETCH_LIMIT": os.environ.get("DANACO_TOO_MAIL_FETCH_LIMIT"),
        "DANACO_TOO_CALDAV_URL": os.environ.get("DANACO_TOO_CALDAV_URL"),
        "DANACO_TOO_CALDAV_USER": os.environ.get("DANACO_TOO_CALDAV_USER"),
        "DANACO_TOO_CALDAV_PASSWORD": os.environ.get("DANACO_TOO_CALDAV_PASSWORD"),
        "DANACO_TOO_MIN_CONFIDENCE": os.environ.get("DANACO_TOO_MIN_CONFIDENCE"),
        "DANACO_TOO_OWN_DOMAINS": os.environ.get("DANACO_TOO_OWN_DOMAINS"),
        "DANACO_TOO_KNOWN_SENDERS": os.environ.get("DANACO_TOO_KNOWN_SENDERS"),
        "DANACO_TOO_INTEGRATIONS_SYNC_INTERVAL_S": os.environ.get("DANACO_TOO_INTEGRATIONS_SYNC_INTERVAL_S"),
        "DANACO_TOO_WORKING_HOURS": os.environ.get("DANACO_TOO_WORKING_HOURS"),
        "DANACO_TOO_RELAY_INTERVAL_S": os.environ.get("DANACO_TOO_RELAY_INTERVAL_S"),
    }
    result = {name: value for name, value in found.items() if value is not None}
    result.update({name: value for name, value in os.environ.items() if MAILBOX_USER.match(name) or MAILBOX_PASSWORD.match(name)})
    return result


def _mailbox_key(name: str) -> str:
    return name.upper().replace("-", "_").replace(".", "_")


def load_config(env: Mapping[str, str] | None = None, *, component: str = "core") -> Config:
    """Buduje konfigurację z JSON, plików środowiska i zmiennych DANACO_TOO_*; `component` wskazuje opcje wymagane (core, worker)."""
    if component not in REQUIRED_OPTIONS:
        raise ConfigError(f"nieznany składnik {component}")
    environment = process_environment() if env is None else {k: v for k, v in env.items() if k.startswith(PREFIX)}
    values: dict[str, Any] = {}

    path = environment.get("DANACO_TOO_CONFIG")
    if path:
        try:
            document = json.loads(Path(path).read_text(encoding="utf-8"))
        except (OSError, ValueError) as error:
            raise ConfigError("DANACO_TOO_CONFIG: plik JSON nie istnieje albo jest niepoprawny") from error
        if not isinstance(document, dict):
            raise ConfigError("DANACO_TOO_CONFIG: oczekiwano obiektu JSON")
        for key, item in document.items():
            if key not in OPTIONS_BY_NAME:
                raise ConfigError(f"DANACO_TOO_CONFIG: nieznana opcja {key}")
            values[key] = item

    source: dict[str, str] = {}
    for variable in ("DANACO_TOO_ENV_FILE", "DANACO_TOO_MAIL_ENV_FILE"):
        file = environment.get(variable)
        if file:
            try:
                source.update(load_env_file(file))
            except OSError as error:
                raise ConfigError(f"{variable}: nie można odczytać pliku") from error
    source.update(environment)

    for option in OPTIONS:
        if option.variable in source:
            values[option.name] = source[option.variable]

    data: dict[str, Any] = {}
    for name, raw in values.items():
        kind = _KINDS[name]
        try:
            data[name] = _convert(kind, raw)
        except (ValueError, TypeError) as error:
            raise ConfigError(f"{OPTIONS_BY_NAME[name].variable}: oczekiwano: {_EXPECTED[kind]}") from error
    if "log_level" in data:
        data["log_level"] = str(data["log_level"]).upper()
    data["mailbox_users"] = {m.group(1): v for k, v in source.items() if (m := MAILBOX_USER.match(k))}
    data["mailbox_passwords"] = {m.group(1): v for k, v in source.items() if (m := MAILBOX_PASSWORD.match(k))}
    data["unknown_variables"] = tuple(sorted(
        k for k in source
        if k.startswith(PREFIX) and k not in OPTIONS_BY_VARIABLE and not MAILBOX_USER.match(k) and not MAILBOX_PASSWORD.match(k)
    ))  # fmt: skip
    configuration = Config(**data)
    _check(configuration, component)
    return configuration


def mailbox_user(configuration: Config, mailbox: str) -> str:
    """Funkcja zwraca konto skrzynki: DANACO_TOO_MAIL_USER_<NAZWA> albo samą nazwę skrzynki."""
    return configuration.mailbox_users.get(_mailbox_key(mailbox), mailbox)


def mailbox_password(configuration: Config, mailbox: str) -> str:
    """Funkcja zwraca hasło skrzynki: DANACO_TOO_MAIL_PASSWORD_<NAZWA>, a w razie braku wspólne DANACO_TOO_MAIL_PASSWORD."""
    return configuration.mailbox_passwords.get(_mailbox_key(mailbox), configuration.mail_password)


def _require(condition: bool, variable: str, message: str) -> None:
    if not condition:
        raise ConfigError(f"{variable}: {message}")


def _check(configuration: Config, component: str) -> None:
    for name, kind in _KINDS.items():
        value = getattr(configuration, name)
        if kind in ("int", "float"):
            _require(value >= 0, OPTIONS_BY_NAME[name].variable, "wartość nie może być ujemna")
    _require(1 <= configuration.port <= 65535, "DANACO_TOO_PORT", "port w zakresie 1–65535")
    _require(1 <= configuration.pg_port <= 65535, "DANACO_TOO_PG_PORT", "port w zakresie 1–65535")
    _require(configuration.log_level in LOG_LEVELS, "DANACO_TOO_LOG_LEVEL", "jedna z: " + ", ".join(LOG_LEVELS))
    _require(0 <= configuration.default_autonomy <= 3, "DANACO_TOO_DEFAULT_AUTONOMY", "zakres 0–3")
    _require(8 <= configuration.vector_dim <= 2000, "DANACO_TOO_VECTOR_DIM", "zakres 8–2000 (limit indeksu HNSW)")
    _require(configuration.embedder in {"none", "hash", "http"}, "DANACO_TOO_EMBEDDER", "none | hash | http")
    _require(configuration.model_mode in {"off", "cli"}, "DANACO_TOO_MODEL_MODE", "off | cli")
    _require(configuration.speech_mode in {"off", "google"}, "DANACO_TOO_SPEECH_MODE", "off | google")
    _require(configuration.agents_mode in {"off", "background"}, "DANACO_TOO_AGENTS_MODE", "off | background")
    _require(1 <= configuration.model_rotation_max_attempts <= 10, "DANACO_TOO_MODEL_ROTATION_MAX_ATTEMPTS", "zakres 1–10")
    _require(0 <= configuration.model_accounts_threshold <= 1, "DANACO_TOO_MODEL_ACCOUNTS_THRESHOLD", "zakres 0–1")
    _require(0 <= configuration.min_confidence <= 1, "DANACO_TOO_MIN_CONFIDENCE", "zakres 0–1")
    _require(configuration.nonce_ttl_s >= 2 * configuration.signature_window_s, "DANACO_TOO_NONCE_TTL_S",
             "co najmniej dwukrotność DANACO_TOO_SIGNATURE_WINDOW_S")  # fmt: skip
    _require(configuration.embedder != "http" or bool(configuration.embedding_url), "DANACO_TOO_EMBEDDING_URL",
             "wymagany przy DANACO_TOO_EMBEDDER=http")  # fmt: skip
    hours = configuration.working_hours
    _require(len(hours) == 2 and 0 <= hours[0] < hours[1] <= 24, "DANACO_TOO_WORKING_HOURS", "lista [początek, koniec], 0 ≤ początek < koniec ≤ 24")
    for alternatives in REQUIRED_OPTIONS[component]:
        if not any(getattr(configuration, name) for name in alternatives):
            variables = " albo ".join(OPTIONS_BY_NAME[name].variable for name in alternatives)
            raise ConfigError(f"{variables}: opcja wymagana przez składnik {component}")

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
