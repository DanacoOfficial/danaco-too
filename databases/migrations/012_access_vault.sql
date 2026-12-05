-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- https://github.com/DanacoOfficial | support@danaco-group.pl
--
-- Module:           databases/migrations/012_access_vault.sql
-- Responsibility:   Implements 012_access_vault.
-- Dependencies:     none
-- Author:           Danaco Official
-- Version:          1.0.0, 2026-12-05
-- License:          see the LICENSE file or https://www.danaco-group.pl

-- Danaco Too — migracja 0012: moduł „Dostępy” (sejf poświadczeń Danaco Official). Idempotentna.
-- encrypted_payload = AES-256-GCM (bajt wersji 0x01 ‖ nonce 12 B ‖ szyfrogram z tagiem); klucz poza bazą
-- (/etc/danaco/secrets/danaco-too/credentials.key), dane dodatkowe uwierzytelnione (AAD) = id|kind|name.
-- kind bez ograniczenia CHECK: schemat jest rozszerzalny, rodzaje waliduje kod (danaco_too.dostepy).
-- scope: jawny opis zakresu (np. {"mailbox":"dnaharnowicz"}, {"host":"…","user":"…"}) — bez wartości sekretnych.
-- Odwołanie zeruje encrypted_payload (nieodwracalnie) i ustawia revoked_at.
CREATE TABLE IF NOT EXISTS credentials (
    id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    kind              text        NOT NULL CHECK (length(kind) BETWEEN 1 AND 60),
    name              text        NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
    scope             jsonb       NOT NULL DEFAULT '{}'::jsonb,
    encrypted_payload bytea       NOT NULL,
    created_at        timestamptz NOT NULL DEFAULT now(),
    created_by        text        NOT NULL DEFAULT 'system',
    revoked_at        timestamptz,
    last_used_at      timestamptz
);
-- Jeden aktywny dostęp danego rodzaju o danej nazwie.
CREATE UNIQUE INDEX IF NOT EXISTS credentials_active_name_idx
    ON credentials (kind, name) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS credentials_created_idx ON credentials (created_at DESC);

-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- Support: support@danaco-group.pl
