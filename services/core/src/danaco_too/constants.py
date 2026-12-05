# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/constants.py
# Responsibility:   Holds the fixed limits of the API contract and of the domain; values that depend on the environment live in config.py.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Stałe limity kontraktu API i domeny rdzenia.

Wartości tu zapisane nie zależą od środowiska: długości pól żądań, rozmiary stron list, długości skrótów tekstu, limity formatu danych.
Każda zmiana wymaga zmiany kontraktu (contracts/) albo schematu bazy. Wartości zależne od środowiska (ścieżki, adresy, czasy, liczby
równoległych operacji) są opcjami w config.py.
"""

# Rozmiary stron list.
PAGE_SIZE = 50
LONG_PAGE_SIZE = 100
SEARCH_RESULT_LIMIT = 10

# Sekcja obejmuje długości pól żądań (znaki; dla list liczba elementów): parowanie i urządzenia.
PAIRING_CODE_MIN = 6
PAIRING_CODE_MAX = 32
DEVICE_NAME_MAX = 80
PUBLIC_KEY_MIN = 40
PUBLIC_KEY_MAX = 64
ATTESTATION_MAX = 10
PROOF_MIN = 80
PROOF_MAX = 120

# Sekcja obejmuje rozmowy, pamięć i agentów.
CONVERSATION_TITLE_MAX = 120
CLIENT_ID_MAX = 100
SESSION_ID_MAX = 100
RETENTION_CLASS_MAX = 60
MEMORY_KIND_MAX = 80
MEMORY_TITLE_MAX = 200
MEMORY_TEXT_MAX = 5000
VOICE_NAME_MAX = 80
AGENT_TYPE_MAX = 40
AGENT_TASK_MAX = 20_000
AGENT_DESCRIPTION_MAX = 200
AGENT_MODEL_MAX = 60
AGENT_ROLE_MAX = 40
AGENT_EFFORT_MAX = 20
AGENT_WRITE_SCOPE_MAX = 20
AGENT_WORKTREE_MAX = 200
MESSAGE_TEXT_MAX = 20_000

# Dostępy.
ACCESS_KIND_MAX = 60
ACCESS_NAME_MAX = 120
PASSWORD_LIMIT = 512

# Sekcja obejmuje decyzje i zlecenia.
DECISION_ID_MAX = 100
SUMMARY_LIMIT = 300
TITLE_LIMIT = 200
MAX_ITEM_NUMBER = 2**31 - 1  # Kolumna point_nr to int4.

# Integracje.
INSTRUCTION_MAX = 300
MAIL_SUBJECT_MAX = 200
EXTERNAL_ID_MAX = 120
PHONE_PEER_MAX = 120
PHONE_PEER_NAME_MAX = 120
PHONE_TEXT_MAX = 5000
PHONE_EVENTS_MAX = 50
MODEL_TEXT_LIMIT = 4000
MAIL_FRAGMENT_LIMIT = 300
PHONE_FRAGMENT_LIMIT = 200

# Sekcja obejmuje pamięć, retencję tekstu i dzienniki.
CONTENT_LIMIT = 8000
TEXT_LIMIT = 120

# Sekcja obejmuje polecenia z podniesionymi uprawnieniami i kolejkę.
OUTPUT_LIMIT = 4000
MIN_SECRET_LENGTH_FOR_MASK = 4
BASE_LIMIT = 1000
CODE_TIMEOUT = 124  # Kod wyjścia polecenia `timeout` oznacza przekroczenie czasu.

# Sekcja obejmuje konta modelu i strumień modelu.
HISTORY_LIMIT = 50
LINE_LIMIT_B = 16 * 1024 * 1024  # Domyślne 64 KiB asyncio kończyłoby długą turę.

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
